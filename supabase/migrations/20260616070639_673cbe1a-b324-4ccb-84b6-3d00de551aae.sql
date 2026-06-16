
-- 1. Voice-note retention (null = keep forever)
ALTER TABLE public.patient_notes
  ADD COLUMN IF NOT EXISTS retention_days integer;

COMMENT ON COLUMN public.patient_notes.retention_days IS
  'If set, note + any linked audio asset is auto-deleted after this many days. NULL = keep forever (default).';

-- 2. Purge function: voice notes past retention + their audio assets
CREATE OR REPLACE FUNCTION public.purge_expired_voice_notes()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_deleted integer := 0;
  r record;
BEGIN
  FOR r IN
    SELECT id, (tags->>'audio_asset_id')::uuid AS audio_asset_id
    FROM public.patient_notes
    WHERE retention_days IS NOT NULL
      AND created_at + (retention_days || ' days')::interval < now()
  LOOP
    IF r.audio_asset_id IS NOT NULL THEN
      DELETE FROM public.assets WHERE id = r.audio_asset_id;
    END IF;
    DELETE FROM public.patient_notes WHERE id = r.id;
    v_deleted := v_deleted + 1;
  END LOOP;
  RETURN v_deleted;
END;
$$;

-- 3. Purge function: AI cache entries older than 30 days
CREATE OR REPLACE FUNCTION public.purge_old_ai_cache()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_deleted integer;
BEGIN
  DELETE FROM public.ai_cache
   WHERE created_at < now() - interval '30 days';
  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  RETURN v_deleted;
END;
$$;

-- 4. Schedule nightly (pg_cron). Safe re-run.
CREATE EXTENSION IF NOT EXISTS pg_cron;

DO $$
BEGIN
  PERFORM cron.unschedule('purge-expired-voice-notes');
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

DO $$
BEGIN
  PERFORM cron.unschedule('purge-old-ai-cache');
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

SELECT cron.schedule(
  'purge-expired-voice-notes',
  '0 3 * * *',
  $$ SELECT public.purge_expired_voice_notes(); $$
);

SELECT cron.schedule(
  'purge-old-ai-cache',
  '15 3 * * *',
  $$ SELECT public.purge_old_ai_cache(); $$
);

-- 5. Lower default global AI cap 50k -> 20k (only if still at default)
UPDATE public.ai_usage_caps
   SET daily_token_cap = 20000
 WHERE user_id IS NULL
   AND daily_token_cap = 50000;
