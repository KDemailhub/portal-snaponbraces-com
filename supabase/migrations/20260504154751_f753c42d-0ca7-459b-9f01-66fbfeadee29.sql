-- 1. Drop the duplicate trigger (keep tg_procedure_to_note as canonical)
DROP TRIGGER IF EXISTS trg_procedure_to_note ON public.procedure_records;

-- 2. Soft-delete existing duplicate auto-generated ledger rows
WITH dups AS (
  SELECT id,
         ROW_NUMBER() OVER (
           PARTITION BY patient_id, source, source_ref_id, body
           ORDER BY created_at ASC, id ASC
         ) AS rn
    FROM public.patient_notes
   WHERE is_deleted = false
     AND source <> 'manual'
     AND source_ref_id IS NOT NULL
)
UPDATE public.patient_notes pn
   SET is_deleted = true
  FROM dups
 WHERE pn.id = dups.id
   AND dups.rn > 1;

-- 3. Unique partial index to prevent future duplicates
CREATE UNIQUE INDEX IF NOT EXISTS patient_notes_auto_unique_idx
  ON public.patient_notes (patient_id, source, source_ref_id, md5(body))
  WHERE is_deleted = false
    AND source <> 'manual'
    AND source_ref_id IS NOT NULL;