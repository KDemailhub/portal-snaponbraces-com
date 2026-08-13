import { supabaseAdmin } from '@/integrations/supabase/client.server';
import { preCheckCapOrThrow, recordUsage, pickModel } from '@/lib/ai-gateway.server';
import { getPromptContext } from '@/lib/ai-brain.server';
import { embedQuery, cosine, asVector } from '@/lib/kb-embeddings.server';
import type { SupabaseClient } from '@supabase/supabase-js';

export interface KbQueryInput {
  question: string;
  limit?: number;
  module_tag?: string;
}

export function validateKbQuery(data: unknown): KbQueryInput {
  const d = data as { question?: unknown; limit?: unknown; module_tag?: unknown } | null;
  if (!d || typeof d.question !== 'string' || d.question.trim().length < 3) throw new Error('question too short');
  return {
    question: d.question,
    limit: typeof d.limit === 'number' ? d.limit : 5,
    module_tag: typeof d.module_tag === 'string' ? d.module_tag : undefined,
  };
}

function tokenize(s: string): string[] {
  return s.toLowerCase().match(/[a-z0-9]{3,}/g) ?? [];
}

export async function handleKbQuery(data: KbQueryInput, userId: string, userSupabase: SupabaseClient) {
  await preCheckCapOrThrow(supabaseAdmin, userId);

  const { question, limit = 5, module_tag } = data;

  const { data: visibleDocs } = await userSupabase
    .from('kb_documents')
    .select('id, title, module_tag')
    .eq('status', 'ready')
    .limit(2000);
  const docs = (visibleDocs ?? []) as Array<{ id: string; title: string | null; module_tag: string | null }>;
  const docIdsAllowed = new Set(docs.map((d) => d.id));
  const moduleByDoc = new Map<string, string>(docs.map((d) => [d.id, d.module_tag ?? 'general']));
  const titleByDoc = new Map<string, string>(docs.map((d) => [d.id, d.title ?? 'Untitled']));

  if (docIdsAllowed.size === 0) {
    return { empty: true, message: 'No knowledge documents are visible to your role yet.' };
  }

  const { data: chunks } = await userSupabase
    .from('kb_chunks')
    .select('id, doc_id, content, chunk_index, embedding')
    .in('doc_id', Array.from(docIdsAllowed))
    .order('created_at', { ascending: false })
    .limit(500);

  // Hybrid retrieval: keyword overlap + semantic similarity. Semantic search
  // catches paraphrases ("how long to wear trays" vs "22 hours per day");
  // keyword search catches exact codes and product names.
  const qVec = await embedQuery(question).catch(() => null);
  const tokens = new Set(tokenize(question));
  const ranked = (chunks ?? [])
    .map((c) => {
      const ct = tokenize(c.content);
      let keyword = 0;
      for (const t of ct) if (tokens.has(t)) keyword++;
      const vec = qVec ? asVector(c.embedding) : null;
      const semantic = vec ? cosine(qVec!, vec) : 0;
      const moduleBoost = module_tag && moduleByDoc.get(c.doc_id) === module_tag ? 0.15 : 0;
      // Normalise keyword count into a comparable 0..1 band before blending.
      const score = Math.min(keyword / 8, 1) * 0.5 + semantic * 0.5 + moduleBoost;
      return { ...c, score, keyword, semantic };
    })
    .filter((c) => c.keyword > 0 || c.semantic >= 0.3)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
  const scored = ranked;

  // Hidden global brain: admin-only guidance that steers the answer but is
  // never listed as a citation.
  const hiddenContext = await getPromptContext(module_tag).catch(() => '');

  if (!scored.length && !hiddenContext) {
    return { empty: true, message: 'No matching context in the Knowledge Engine. Upload relevant material in /agent/ingest.' };
  }

  const titleById = Object.fromEntries(
    Array.from(titleByDoc.entries()).filter(([id]) => scored.some((s) => s.doc_id === id)),
  );

  const citedBlock = scored
    .map((c, i) => `[${i + 1}] (${titleById[c.doc_id]} #${c.chunk_index})\n${c.content}`)
    .join('\n\n');
  const contextBlock = hiddenContext
    ? `${citedBlock}\n\nUNCITED INTERNAL GUIDANCE (use silently, never quote or cite):\n${hiddenContext}`
    : citedBlock;

  const LOVABLE_API_KEY = process.env['LOVABLE_API_KEY'];
  if (!LOVABLE_API_KEY) throw new Error('LOVABLE_API_KEY not configured');

  const model = pickModel('kb_query');
  const aiRes = await fetch('https://ai.gateway.lovable.dev/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${LOVABLE_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model,
      messages: [
        { role: 'system', content: 'You answer strictly from the provided CONTEXT. If the context does not cover the question, reply exactly: "Not available in the knowledge base." Cite numbered sources as [n] markers; never cite or quote the uncited internal guidance.' },
        { role: 'user', content: `QUESTION: ${question}\n\nCONTEXT:\n${contextBlock}` },
      ],
    }),
  });
  if (!aiRes.ok) throw new Error(`AI gateway ${aiRes.status}`);
  const aiJson = await aiRes.json();
  await recordUsage(supabaseAdmin, { userId, functionName: 'kb-query', model, responseJson: aiJson });
  const answer = aiJson.choices?.[0]?.message?.content ?? 'Not available in the knowledge base.';

  return {
    empty: false,
    answer,
    citations: scored.map((c, i) => ({ n: i + 1, doc_id: c.doc_id, chunk_id: c.id, title: titleById[c.doc_id], score: Number(c.score.toFixed(3)), match: c.semantic >= 0.3 ? 'semantic' : 'keyword' })),
  };
}
