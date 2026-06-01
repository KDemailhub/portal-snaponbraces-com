/**
 * Knowledge Engine — Ingestion Agent (M2)
 * Accepts an uploaded asset (PDF/image/markdown) and:
 *   1. Extracts text + summary + tags via Lovable AI Gateway (gemini-2.5-flash).
 *   2. Splits text into ~800-char chunks.
 *   3. Writes kb_documents / kb_chunks / kb_tags rows.
 *
 * STRICT ISOLATION: This function never reads or writes patient/clinical
 * tables. It only touches `kb_*` tables.
 */
// deno-lint-ignore-file no-explicit-any
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';
import { preCheckCap, recordUsage, pickModel } from '../_shared/ai-gateway.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version',
};

const LOVABLE_API_KEY = Deno.env.get('LOVABLE_API_KEY')!;
const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

interface IngestRequest {
  doc_id?: string;            // resume an existing pending doc
  file_url?: string;          // public/signed URL to the asset
  title?: string;
  source_type?: 'upload' | 'manual' | 'note';
  raw_text?: string;          // optional: skip OCR if caller already has text
  mime_type?: string;
}

function chunkText(text: string, size = 800): string[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const out: string[] = [];
  for (let i = 0; i < clean.length; i += size) out.push(clean.slice(i, i + size));
  return out;
}

const KB_MODEL = pickModel('kb_ingest');
async function callLovableAI(messages: any[], adminClient: any, userId: string | null): Promise<any> {
  const res = await fetch('https://ai.gateway.lovable.dev/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${LOVABLE_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: KB_MODEL,
      messages,
      response_format: { type: 'json_object' },
    }),
  });
  if (!res.ok) {
    const t = await res.text();
    throw new Error(`AI gateway ${res.status}: ${t.slice(0, 300)}`);
  }
  const data = await res.json();
  recordUsage(adminClient, { userId, functionName: 'kb-ingest', model: KB_MODEL, responseJson: data });
  const content = data.choices?.[0]?.message?.content ?? '{}';
  try { return JSON.parse(content); } catch { return { summary: content, tags: [], extracted_text: '' }; }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return new Response(JSON.stringify({ error: 'unauthorized' }), {
        status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // Verify caller (must be authenticated). We use the service role for writes
    // but enforce identity check via the user's JWT first.
    const userClient = createClient(SUPABASE_URL, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: userRes } = await userClient.auth.getUser();
    if (!userRes.user) {
      return new Response(JSON.stringify({ error: 'unauthorized' }), {
        status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);
    const capped = await preCheckCap(admin, userRes.user.id, corsHeaders);
    if (capped) return capped;
    const body = (await req.json()) as IngestRequest;

    // 1. Create or fetch the kb_documents row
    let docId = body.doc_id;
    if (!docId) {
      const { data: doc, error } = await admin
        .from('kb_documents')
        .insert({
          title: body.title ?? 'Untitled',
          source_type: body.source_type ?? 'upload',
          file_url: body.file_url ?? null,
          mime_type: body.mime_type ?? null,
          status: 'processing',
          uploaded_by: userRes.user.id,
        })
        .select('id')
        .single();
      if (error) throw error;
      docId = doc!.id;
    } else {
      await admin.from('kb_documents').update({ status: 'processing' }).eq('id', docId);
    }

    // 2. Resolve the raw text we will embed
    let rawText = body.raw_text ?? '';
    if (!rawText && body.file_url) {
      // Ask Gemini to OCR / read the URL directly
      const aiOut = await callLovableAI([
        { role: 'system', content: 'You are a careful document reader. Output JSON: {"extracted_text": string, "summary": string, "tags": string[]}. Tags must be lowercase, max 8.' },
        { role: 'user', content: `Read this asset and extract its text faithfully. URL: ${body.file_url}` },
      ], admin, userRes.user.id);
      rawText = aiOut.extracted_text || '';
      await admin.from('kb_documents').update({ summary: aiOut.summary ?? null }).eq('id', docId);
      if (Array.isArray(aiOut.tags)) {
        const rows = aiOut.tags.slice(0, 10).map((t: string) => ({
          doc_id: docId, tag: String(t).toLowerCase().slice(0, 40), confidence: 0.7,
        }));
        if (rows.length) await admin.from('kb_tags').insert(rows);
      }
    } else if (rawText) {
      // Summarize + tag from supplied text
      const aiOut = await callLovableAI([
        { role: 'system', content: 'Output JSON: {"summary": string, "tags": string[]}. Tags lowercase, max 8.' },
        { role: 'user', content: rawText.slice(0, 12000) },
      ], admin, userRes.user.id);
      await admin.from('kb_documents').update({ summary: aiOut.summary ?? null }).eq('id', docId);
      if (Array.isArray(aiOut.tags)) {
        const rows = aiOut.tags.slice(0, 10).map((t: string) => ({
          doc_id: docId, tag: String(t).toLowerCase().slice(0, 40), confidence: 0.7,
        }));
        if (rows.length) await admin.from('kb_tags').insert(rows);
      }
    }

    // 3. Chunk and persist
    const chunks = chunkText(rawText);
    if (chunks.length) {
      const rows = chunks.map((content, idx) => ({
        doc_id: docId, content, chunk_index: idx, embedding: null,
      }));
      // Insert in batches of 100
      for (let i = 0; i < rows.length; i += 100) {
        await admin.from('kb_chunks').insert(rows.slice(i, i + 100));
      }
    }

    await admin.from('kb_documents')
      .update({ status: chunks.length ? 'ready' : 'empty', processed_at: new Date().toISOString() })
      .eq('id', docId);

    return new Response(JSON.stringify({ ok: true, doc_id: docId, chunks: chunks.length }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (e) {
    console.error('[kb-ingest] error', e);
    return new Response(JSON.stringify({ error: String(e?.message ?? e) }), {
      status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
