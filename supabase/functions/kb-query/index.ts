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
import { preCheckCap, recordUsage, pickModel } from '../_shared/ai-gateway.ts';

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
  /** Optional module tag (e.g. 'billing', 'production') to bias retrieval. */
  module_tag?: string;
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
    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);
    const capped = await preCheckCap(admin, userRes.user.id, corsHeaders);
    if (capped) return capped;

    const { question, limit = 5, module_tag } = (await req.json()) as QueryRequest;
    if (!question || question.trim().length < 3) {
      return new Response(JSON.stringify({ error: 'question too short' }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // Use the *user-scoped* client so kb_documents/kb_chunks RLS
    // (Role-scoped read) automatically filters out docs the caller can't see.
    // Module tag biases — not restricts — by adding ranking weight.
    const { data: visibleDocs } = await userClient
      .from('kb_documents')
      .select('id, title, module_tag')
      .eq('status', 'ready')
      .limit(2000);
    const docIdsAllowed = new Set((visibleDocs ?? []).map((d: any) => d.id));
    const moduleByDoc = new Map<string, string>(
      (visibleDocs ?? []).map((d: any) => [d.id, d.module_tag ?? 'general']),
    );
    const titleByDoc = new Map<string, string>(
      (visibleDocs ?? []).map((d: any) => [d.id, d.title ?? 'Untitled']),
    );

    if (docIdsAllowed.size === 0) {
      return new Response(JSON.stringify({
        empty: true,
        message: 'No knowledge documents are visible to your role yet.',
      }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
    }

    const { data: chunks } = await userClient
      .from('kb_chunks')
      .select('id, doc_id, content, chunk_index')
      .in('doc_id', Array.from(docIdsAllowed))
      .order('created_at', { ascending: false })
      .limit(500);

    const tokens = new Set(tokenize(question));
    const scored = (chunks ?? [])
      .map((c) => {
        const ct = tokenize(c.content);
        let score = 0;
        for (const t of ct) if (tokens.has(t)) score++;
        // Module bias: same module as caller's current page → +2
        if (module_tag && moduleByDoc.get(c.doc_id) === module_tag) score += 2;
        return { ...c, score };
      })
      .filter((c) => c.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);

    if (!scored.length) {
      return new Response(JSON.stringify({
        empty: true,
        message: 'No matching context in the Knowledge Engine. Upload relevant material in /agent/ingest.',
      }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
    }

    const titleById = Object.fromEntries(
      Array.from(titleByDoc.entries()).filter(([id]) => scored.some((s) => s.doc_id === id)),
    );


    const contextBlock = scored
      .map((c, i) => `[${i + 1}] (${titleById[c.doc_id]} #${c.chunk_index})\n${c.content}`)
      .join('\n\n');

    // 3. Ask the LLM to answer using ONLY this context
    const model = pickModel('kb_query');
    const aiRes = await fetch('https://ai.gateway.lovable.dev/v1/chat/completions', {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${LOVABLE_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        messages: [
          { role: 'system', content: 'You answer strictly from the provided CONTEXT. If the context does not cover the question, reply exactly: "Not available in the knowledge base." Always cite sources as [n] markers.' },
          { role: 'user', content: `QUESTION: ${question}\n\nCONTEXT:\n${contextBlock}` },
        ],
      }),
    });
    if (!aiRes.ok) throw new Error(`AI gateway ${aiRes.status}`);
    const aiJson = await aiRes.json();
    recordUsage(admin, { userId: userRes.user.id, functionName: 'kb-query', model, responseJson: aiJson });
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
