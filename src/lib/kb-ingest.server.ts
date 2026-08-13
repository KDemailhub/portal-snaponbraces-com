import { supabaseAdmin } from '@/integrations/supabase/client.server';
import { preCheckCapOrThrow, recordUsage, pickModel } from '@/lib/ai-gateway.server';
import { embedTexts } from '@/lib/kb-embeddings.server';

export interface KbIngestInput {
  doc_id?: string;
  file_url?: string;
  title?: string;
  source_type?: 'upload' | 'manual' | 'note';
  raw_text?: string;
  mime_type?: string;
  scope?: 'global' | 'role' | 'org' | 'public';
  purposes?: string[];
  visible_roles?: string[];
}

export function validateKbIngest(data: unknown): KbIngestInput {
  const d = (data ?? {}) as KbIngestInput;
  return {
    doc_id: d.doc_id,
    file_url: d.file_url,
    title: d.title,
    source_type: d.source_type,
    raw_text: d.raw_text,
    mime_type: d.mime_type,
    scope: d.scope,
    purposes: Array.isArray(d.purposes) ? d.purposes : undefined,
    visible_roles: Array.isArray(d.visible_roles) ? d.visible_roles : undefined,
  };
}

function chunkText(text: string, size = 800): string[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const out: string[] = [];
  for (let i = 0; i < clean.length; i += size) out.push(clean.slice(i, i + size));
  return out;
}

const KB_MODEL = pickModel('kb_ingest');

async function callLovableAI(messages: Array<{ role: string; content: string }>, userId: string): Promise<{ extracted_text?: string; summary?: string; tags?: string[] }> {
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

export async function handleKbIngest(body: KbIngestInput, userId: string) {
  await preCheckCapOrThrow(supabaseAdmin, userId);

  let docId = body.doc_id;
  if (!docId) {
    const { data: doc, error } = await supabaseAdmin
      .from('kb_documents')
      .insert({
        title: body.title ?? 'Untitled',
        source_type: body.source_type ?? 'upload',
        file_url: body.file_url ?? null,
        mime_type: body.mime_type ?? null,
        status: 'processing',
        uploaded_by: userId,
        scope: body.scope ?? 'role',
        purposes: body.purposes ?? ['kb_answer'],
        ...(body.visible_roles ? { visible_roles: body.visible_roles } : {}),
      })
      .select('id')
      .single();
    if (error) throw error;
    docId = doc!.id;
  } else {
    await supabaseAdmin
      .from('kb_documents')
      .update({
        status: 'processing',
        ...(body.scope ? { scope: body.scope } : {}),
        ...(body.purposes ? { purposes: body.purposes } : {}),
        ...(body.visible_roles ? { visible_roles: body.visible_roles } : {}),
      })
      .eq('id', docId);
  }

  let rawText = body.raw_text ?? '';
  if (!rawText && body.file_url) {
    const aiOut = await callLovableAI([
      { role: 'system', content: 'You are a careful document reader. Output JSON: {"extracted_text": string, "summary": string, "tags": string[]}. Tags must be lowercase, max 8.' },
      { role: 'user', content: `Read this asset and extract its text faithfully. URL: ${body.file_url}` },
    ], userId);
    rawText = aiOut.extracted_text || '';
    await supabaseAdmin.from('kb_documents').update({ summary: aiOut.summary ?? null }).eq('id', docId);
    if (Array.isArray(aiOut.tags)) {
      const rows = aiOut.tags.slice(0, 10).map((t: string) => ({ doc_id: docId, tag: String(t).toLowerCase().slice(0, 40), confidence: 0.7 }));
      if (rows.length) await supabaseAdmin.from('kb_tags').insert(rows);
    }
  } else if (rawText) {
    const aiOut = await callLovableAI([
      { role: 'system', content: 'Output JSON: {"summary": string, "tags": string[]}. Tags lowercase, max 8.' },
      { role: 'user', content: rawText.slice(0, 12000) },
    ], userId);
    await supabaseAdmin.from('kb_documents').update({ summary: aiOut.summary ?? null }).eq('id', docId);
    if (Array.isArray(aiOut.tags)) {
      const rows = aiOut.tags.slice(0, 10).map((t: string) => ({ doc_id: docId, tag: String(t).toLowerCase().slice(0, 40), confidence: 0.7 }));
      if (rows.length) await supabaseAdmin.from('kb_tags').insert(rows);
    }
  }

  const chunks = chunkText(rawText);
  if (chunks.length) {
    // Replace any previous chunks so a re-index never duplicates context.
    await supabaseAdmin.from('kb_chunks').delete().eq('doc_id', docId);
    // Semantic vectors power meaning-based retrieval; keyword scoring still
    // works if embedding fails, so this never blocks ingestion.
    const vectors = await embedTexts(chunks).catch(() => chunks.map(() => null));
    const rows = chunks.map((content, idx) => ({
      doc_id: docId,
      content,
      chunk_index: idx,
      embedding: vectors[idx] ?? null,
    }));
    for (let i = 0; i < rows.length; i += 100) {
      await supabaseAdmin.from('kb_chunks').insert(rows.slice(i, i + 100));
    }
  }

  await supabaseAdmin
    .from('kb_documents')
    .update({ status: chunks.length ? 'ready' : 'empty', processed_at: new Date().toISOString() })
    .eq('id', docId);

  return { ok: true, doc_id: docId, chunks: chunks.length };
}
