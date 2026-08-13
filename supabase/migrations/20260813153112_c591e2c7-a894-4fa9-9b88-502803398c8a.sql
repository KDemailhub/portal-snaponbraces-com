-- 1) merge duplicates by lower(term): keep oldest, union variants
WITH ranked AS (
  SELECT id, lower(term) AS k, spoken_variants,
         row_number() OVER (PARTITION BY lower(term) ORDER BY created_at NULLS LAST, id) AS rn
  FROM public.kb_lexicon
), merged AS (
  SELECT k, array_agg(DISTINCT v) FILTER (WHERE v IS NOT NULL) AS vars
  FROM ranked, unnest(coalesce(spoken_variants, '{}'::text[])) AS v
  GROUP BY k
)
UPDATE public.kb_lexicon l
SET spoken_variants = m.vars
FROM ranked r JOIN merged m ON m.k = r.k
WHERE l.id = r.id AND r.rn = 1;

DELETE FROM public.kb_lexicon l
USING (
  SELECT id, row_number() OVER (PARTITION BY lower(term) ORDER BY created_at NULLS LAST, id) AS rn
  FROM public.kb_lexicon
) d
WHERE d.id = l.id AND d.rn > 1;

CREATE UNIQUE INDEX IF NOT EXISTS kb_lexicon_term_lower_uniq ON public.kb_lexicon (lower(term));

-- 2) multi-category support
ALTER TABLE public.kb_lexicon ADD COLUMN IF NOT EXISTS categories text[] NOT NULL DEFAULT '{}'::text[];
UPDATE public.kb_lexicon
SET categories = ARRAY[coalesce(nullif(trim(category), ''), 'general')]
WHERE categories = '{}'::text[];