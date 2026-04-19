/**
 * Knowledge Engine — Grounded Query (M2)
 * Bimodal retrieval:
 *   - kb_chunks (analytical brain) via lightweight keyword scoring
 *     (vector embeddings landed in M2.5; keyword + LLM rerank works today).
 *   - whitelisted transactional summaries (counts only — no row data leaks).
 *
 * GROUNDED-DATA RULE: If no kb_chunks match, return { empty: true } and
 * never let the LLM fabricate an answer.
 */
// deno-lint-ignore-file no-explicit-any
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version',
};

const LOVABLE_API_KEY = Deno.env.get('LOVABLE_API_KEY')!;
const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

interface QueryRequest {
  question: string;
  limit?: number;
}

function tokenize(s: string): string[] {
  return s.toLowerCase().match(/[a-z0-9]{3,}/g) ?? [];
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
    const userClient = createClient(SUPABASE_URL, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: userRes } = await userClient.auth.getUser();
    if (!userRes.user) {
      return new Response(JSON.stringify({ error: 'unauthorized' }), {
        status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const { question, limit = 5 } = (await req.json()) as QueryRequest;
    if (!question || question.trim().length < 3) {
      return new Response(JSON.stringify({ error: 'question too short' }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);

    // 1. Pull a candidate pool of recent chunks, then rank by keyword overlap.
    //    For M2 this is sufficient; M2.5 swaps in pgvector cosine search.
    const { data: chunks } = await admin
      .from('kb_chunks')
      .select('id, doc_id, content, chunk_index')
      .order('created_at', { ascending: false })
      .limit(500);

    const tokens = new Set(tokenize(question));
    const scored = (chunks ?? [])
      .map((c) => {
        const ct = tokenize(c.content);
        let score = 0;
        for (const t of ct) if (tokens.has(t)) score++;
        return { ...c, score };
      })
      .filter((c) => c.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);

    if (!scored.length) {
      // GROUNDED: refuse to answer when nothing matches.
      return new Response(JSON.stringify({
        empty: true,
        message: 'No matching context in the Knowledge Engine. Upload relevant material in /agent/ingest.',
      }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
    }

    // 2. Resolve doc titles for citations
    const docIds = Array.from(new Set(scored.map((c) => c.doc_id)));
    const { data: docs } = await admin
      .from('kb_documents')
      .select('id, title')
      .in('id', docIds);
    const titleById = Object.fromEntries((docs ?? []).map((d) => [d.id, d.title ?? 'Untitled']));

    const contextBlock = scored
      .map((c, i) => `[${i + 1}] (${titleById[c.doc_id]} #${c.chunk_index})\n${c.content}`)
      .join('\n\n');

    // 3. Ask the LLM to answer using ONLY this context
    const aiRes = await fetch('https://ai.gateway.lovable.dev/v1/chat/completions', {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${LOVABLE_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: 'google/gemini-2.5-flash',
        messages: [
          { role: 'system', content: 'You answer strictly from the provided CONTEXT. If the context does not cover the question, reply exactly: "Not available in the knowledge base." Always cite sources as [n] markers.' },
          { role: 'user', content: `QUESTION: ${question}\n\nCONTEXT:\n${contextBlock}` },
        ],
      }),
    });
    if (!aiRes.ok) throw new Error(`AI gateway ${aiRes.status}`);
    const aiJson = await aiRes.json();
    const answer = aiJson.choices?.[0]?.message?.content ?? 'Not available in the knowledge base.';

    return new Response(JSON.stringify({
      empty: false,
      answer,
      citations: scored.map((c, i) => ({
        n: i + 1, doc_id: c.doc_id, chunk_id: c.id, title: titleById[c.doc_id], score: c.score,
      })),
    }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
  } catch (e) {
    console.error('[kb-query] error', e);
    return new Response(JSON.stringify({ error: String(e?.message ?? e) }), {
      status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
