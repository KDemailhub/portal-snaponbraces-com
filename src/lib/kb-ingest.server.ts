/**
 * kb-ingest.server — indexing (the Knowledge Engine's mechanical work).
 *
 * Indexing NEVER publishes. A document becomes answerable only when someone
 * with approval rights publishes it (see kb-admin.server). Every call proves
 * the caller holds a knowledge write right before privileged access is used.
 */
import { supabaseAdmin } from '@/integrations/supabase/client.server';
import { preCheckCapOrThrow, recordUsage, pickModel } from '@/lib/ai-gateway.server';
import { embedTexts } from '@/lib/kb-embeddings.server';
import { KB_SOURCE_BUCKET } from '@/lib/kb-governance';
import type { SupabaseClient } from '@supabase/supabase-js';

type Sb = SupabaseClient<any, any, any>;

export interface KbIngestInput {
  doc_id: string;
  raw_text?: string;
}

export function validateKbIngest(data: unknown): KbIngestInput {
  const d = (data ?? {}) as Partial<KbIngestInput>;
  if (!d.doc_id) throw new Error('Save the content first, then index it.');
  return { doc_id: d.doc_id, raw_text: d.raw_text ?? undefined };
}

function chunkText(text: string, size = 800): string[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const out: string[] = [];
  for (let i = 0; i < clean.length; i += size) out.push(clean.slice(i, i + size));
  return out;
}

const KB_MODEL = pickModel('kb_ingest');

async function callLovableAI(
  messages: Array<{ role: string; content: string }>,
  userId: string,
): Promise<{ extracted_text?: string; summary?: string; tags?: string[] }> {
  const LOVABLE_API_KEY = process.env['LOVABLE_API_KEY'];
  if (!LOVABLE_API_KEY) throw new Error('LOVABLE_API_KEY not configured');
  const res = await fetch('https://ai.gateway.lovable.dev/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${LOVABLE_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: KB_MODEL, messages, response_format: { type: 'json_object' } }),
  });
  if (!res.ok) {
    const t = await res.text();
    throw new Error(`AI gateway ${res.status}: ${t.slice(0, 300)}`);
  }
  const data = await res.json();
  await recordUsage(supabaseAdmin, { userId, functionName: 'kb-ingest', model: KB_MODEL, responseJson: data });
  const content = data.choices?.[0]?.message?.content ?? '{}';
  try {
    return JSON.parse(content);
  } catch {
    return { summary: content, tags: [], extracted_text: '' };
  }
}

/** Read a private source object without ever exposing a public URL. */
async function readSource(doc: {
  storage_bucket: string | null;
  storage_path: string | null;
  mime_type: string | null;
  file_url: string | null;
}): Promise<{ text?: string; signedUrl?: string }> {
  // Never ingest through a persisted signed URL or raw private path.
  if (!doc.storage_path) return {};
  const bucket = doc.storage_bucket || KB_SOURCE_BUCKET;
  const isTextish = !doc.mime_type
    || doc.mime_type.startsWith('text/')
    || doc.mime_type.includes('markdown')
    || doc.mime_type.includes('json');
  if (isTextish) {
    const { data, error } = await supabaseAdmin.storage.from(bucket).download(doc.storage_path);
    if (!error && data) return { text: await data.text() };
  }
  // Long-lived enough for one read, short enough not to become a shared link.
  const { data: signed } = await supabaseAdmin.storage.from(bucket).createSignedUrl(doc.storage_path, 600);
  return signed?.signedUrl ? { signedUrl: signed.signedUrl } : {};
}

export async function handleKbIngest(body: KbIngestInput, userId: string, supabase: Sb) {
  // The caller's own client decides whether they may touch this document.
  const { data: doc, error: readErr } = await supabase
    .from('kb_documents')
    .select('id, org_id, title, publication_state, storage_bucket, storage_path, mime_type, file_url, purposes')
    .eq('id', body.doc_id)
    .maybeSingle();
  if (readErr || !doc) throw new Error('That document is no longer available to you.');

  const rights = await Promise.all(
    (['create', 'edit', 'administer'] as const).map(async (action) => {
      const { data } = await supabase.rpc('has_permission', {
        _user: userId, _module: 'knowledge', _action: action, _resource: null, _org: doc.org_id,
      } as never);
      return data === true;
    }),
  );
  if (!rights.some(Boolean)) throw new Error('You do not have permission to index knowledge content here.');

  await preCheckCapOrThrow(supabaseAdmin, userId);

  await supabaseAdmin.from('kb_documents').update({ status: 'processing' }).eq('id', doc.id);

  let rawText = body.raw_text ?? '';
  if (!rawText) {
    const src = await readSource(doc);
    if (src.text) rawText = src.text;
    else if (src.signedUrl) {
      const aiOut = await callLovableAI([
        { role: 'system', content: 'You are a careful document reader. Output JSON: {"extracted_text": string, "summary": string, "tags": string[]}. Tags must be lowercase, max 8.' },
        { role: 'user', content: `Read this document and extract its text faithfully. URL: ${src.signedUrl}` },
      ], userId);
      rawText = aiOut.extracted_text || '';
      await supabaseAdmin.from('kb_documents').update({ summary: aiOut.summary ?? null }).eq('id', doc.id);
      if (Array.isArray(aiOut.tags)) await saveTags(doc.id, aiOut.tags);
    }
  }

  if (rawText) {
    const aiOut = await callLovableAI([
      { role: 'system', content: 'Output JSON: {"summary": string, "tags": string[]}. Tags lowercase, max 8.' },
      { role: 'user', content: rawText.slice(0, 12000) },
    ], userId).catch(() => ({ summary: undefined, tags: [] as string[] }));
    if (aiOut.summary) await supabaseAdmin.from('kb_documents').update({ summary: aiOut.summary }).eq('id', doc.id);
    if (Array.isArray(aiOut.tags)) await saveTags(doc.id, aiOut.tags);
  }

  const chunks = chunkText(rawText);
  if (chunks.length) {
    // Replace previous chunks so re-indexing never duplicates context.
    await supabaseAdmin.from('kb_chunks').delete().eq('doc_id', doc.id);
    // Semantic vectors power meaning-based retrieval; keyword scoring still
    // works if embedding fails, so this never blocks indexing.
    const vectors = await embedTexts(chunks).catch(() => chunks.map(() => null));
    const rows = chunks.map((content, idx) => ({
      doc_id: doc.id, content, chunk_index: idx, embedding: vectors[idx] ?? null,
    }));
    for (let i = 0; i < rows.length; i += 100) {
      await supabaseAdmin.from('kb_chunks').insert(rows.slice(i, i + 100));
    }
  }

  await supabaseAdmin
    .from('kb_documents')
    .update({ status: chunks.length ? 'ready' : 'empty', processed_at: new Date().toISOString() })
    .eq('id', doc.id);

  await supabaseAdmin.from('kb_history').insert({
    doc_id: doc.id, action: 'indexed', actor_id: userId,
    detail: { chunks: chunks.length, vectors: chunks.length ? 'attempted' : 'none' },
  });

  return { ok: true, doc_id: doc.id, chunks: chunks.length };
}

async function saveTags(docId: string, tags: string[]) {
  const rows = tags.slice(0, 10).map((t) => ({
    doc_id: docId, tag: String(t).toLowerCase().slice(0, 40), confidence: 0.7,
  }));
  if (!rows.length) return;
  await supabaseAdmin.from('kb_tags').delete().eq('doc_id', docId);
  await supabaseAdmin.from('kb_tags').insert(rows);
}
