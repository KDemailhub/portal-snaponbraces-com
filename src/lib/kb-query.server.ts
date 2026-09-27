/**
 * kb-query.server — grounded answers from the governed Knowledge Base.
 *
 * Two hard rules:
 *  1. Every caller must name the USE it needs ('reference_answer' for general
 *     questions, 'clinical_reference' for plan/clinical suggestions). Content
 *     approved for one use is never searched for another.
 *  2. Only live documents answer: published, indexed, effective, not archived,
 *     not superseded. Visibility itself is decided by the caller's own client,
 *     so role, organisation and Circle rules are enforced by the database.
 *
 * Internal AI guidance is read separately and can never become a citation.
 */
import { supabaseAdmin } from '@/integrations/supabase/client.server';
import { preCheckCapOrThrow, recordUsage, pickModel } from '@/lib/ai-gateway.server';
import { getInternalGuidance } from '@/lib/ai-brain.server';
import { embedQuery, cosine, asVector } from '@/lib/kb-embeddings.server';
import { kbReviewWarning, type KbCitation, type KbUse } from '@/lib/kb-governance';
import type { SupabaseClient } from '@supabase/supabase-js';

export interface KbQueryInput {
  question: string;
  limit?: number;
  module_tag?: string;
  use: KbUse;
}

export function validateKbQuery(data: unknown): KbQueryInput {
  const d = data as { question?: unknown; limit?: unknown; module_tag?: unknown; use?: unknown } | null;
  if (!d || typeof d.question !== 'string' || d.question.trim().length < 3) throw new Error('question too short');
  const use = d.use === 'clinical_reference' ? 'clinical_reference' : 'reference_answer';
  return {
    question: d.question,
    limit: typeof d.limit === 'number' ? Math.min(Math.max(d.limit, 1), 8) : 5,
    module_tag: typeof d.module_tag === 'string' ? d.module_tag : undefined,
    use,
  };
}

function tokenize(s: string): string[] {
  return s.toLowerCase().match(/[a-z0-9]{3,}/g) ?? [];
}

interface DocRow {
  id: string;
  title: string | null;
  module_tag: string | null;
  version: string | null;
  content_type: string | null;
  effective_from: string | null;
  review_due: string | null;
  owner_user_id: string | null;
}

export async function handleKbQuery(data: KbQueryInput, userId: string, userSupabase: SupabaseClient) {
  await preCheckCapOrThrow(supabaseAdmin, userId);

  const { question, limit = 5, module_tag, use } = data;
  const today = new Date().toISOString().slice(0, 10);

  // RLS already hides anything this person may not read; these filters add the
  // governance conditions that make a document answerable at all.
  const { data: visibleDocs } = await userSupabase
    .from('kb_documents')
    .select('id, title, module_tag, version, content_type, effective_from, review_due, owner_user_id')
    .eq('status', 'ready')
    .eq('publication_state', 'published')
    .is('archived_at', null)
    .is('superseded_by', null)
    .contains('uses', [use])
    .or(`effective_from.is.null,effective_from.lte.${today}`)
    .limit(2000);

  const docs = (visibleDocs ?? []) as DocRow[];
  const byId = new Map<string, DocRow>(docs.map((d) => [d.id, d]));

  const hiddenContext = await getInternalGuidance(module_tag).catch(() => '');

  if (docs.length === 0) {
    if (!hiddenContext) {
      return {
        empty: true,
        message: use === 'clinical_reference'
          ? 'No approved clinical references are published for you yet.'
          : 'No published knowledge is available to you yet.',
      };
    }
  }

  const { data: chunks } = docs.length
    ? await userSupabase
        .from('kb_chunks')
        .select('id, doc_id, content, chunk_index, embedding')
        .in('doc_id', Array.from(byId.keys()))
        .order('created_at', { ascending: false })
        .limit(500)
    : { data: [] as Array<{ id: string; doc_id: string; content: string; chunk_index: number; embedding: unknown }> };

  // Hybrid retrieval: semantic similarity catches paraphrases, keyword overlap
  // catches exact codes and product names.
  const qVec = await embedQuery(question).catch(() => null);
  const tokens = new Set(tokenize(question));
  const scored = (chunks ?? [])
    .map((c) => {
      const ct = tokenize(c.content);
      let keyword = 0;
      for (const t of ct) if (tokens.has(t)) keyword++;
      const vec = qVec ? asVector(c.embedding) : null;
      const semantic = vec ? cosine(qVec!, vec) : 0;
      const moduleBoost = module_tag && byId.get(c.doc_id)?.module_tag === module_tag ? 0.15 : 0;
      const score = Math.min(keyword / 8, 1) * 0.5 + semantic * 0.5 + moduleBoost;
      return { ...c, score, keyword, semantic };
    })
    .filter((c) => c.keyword > 0 || c.semantic >= 0.3)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);

  if (!scored.length && !hiddenContext) {
    return { empty: true, message: 'No matching approved content. Ask your workspace administrator to add it.' };
  }

  const citedBlock = scored
    .map((c, i) => {
      const d = byId.get(c.doc_id);
      return `[${i + 1}] ${d?.title ?? 'Untitled'} v${d?.version ?? '1.0'} · section ${c.chunk_index + 1}\n${c.content}`;
    })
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
        {
          role: 'system',
          content:
            'You answer strictly from the provided CONTEXT. If the context does not cover the question, reply exactly: "Not available in the knowledge base." Cite numbered sources as [n] markers; never cite or quote the uncited internal guidance. Never describe what other roles can see or do, and never suggest working around access restrictions.',
        },
        { role: 'user', content: `QUESTION: ${question}\n\nCONTEXT:\n${contextBlock}` },
      ],
    }),
  });
  if (!aiRes.ok) throw new Error(`AI gateway ${aiRes.status}`);
  const aiJson = await aiRes.json();
  await recordUsage(supabaseAdmin, { userId, functionName: 'kb-query', model, responseJson: aiJson });
  const answer = aiJson.choices?.[0]?.message?.content ?? 'Not available in the knowledge base.';

  const citations: KbCitation[] = scored.map((c, i) => {
    const d = byId.get(c.doc_id);
    return {
      n: i + 1,
      doc_id: c.doc_id,
      chunk_id: c.id,
      title: d?.title ?? 'Untitled',
      version: d?.version ?? '1.0',
      section: c.chunk_index + 1,
      content_type: d?.content_type ?? 'reference',
      effective_from: d?.effective_from ?? null,
      review_due: d?.review_due ?? null,
      review_warning: kbReviewWarning(d?.review_due),
      owner_user_id: d?.owner_user_id ?? null,
      score: Number(c.score.toFixed(3)),
      match: c.semantic >= 0.3 ? 'semantic' : 'keyword',
    };
  });

  return { empty: false, answer, use, citations };
}
