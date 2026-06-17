-- 1. Realtime publication: add missing catalogue tables
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname='supabase_realtime' AND schemaname='public' AND tablename='presets') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.presets;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname='supabase_realtime' AND schemaname='public' AND tablename='consent_templates') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.consent_templates;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname='supabase_realtime' AND schemaname='public' AND tablename='inventory_items') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.inventory_items;
  END IF;
END $$;

ALTER TABLE public.presets REPLICA IDENTITY FULL;
ALTER TABLE public.consent_templates REPLICA IDENTITY FULL;
ALTER TABLE public.inventory_items REPLICA IDENTITY FULL;

-- 2. Advisory-lock helper for case → project conversion
CREATE OR REPLACE FUNCTION public.convert_case_advisory_lock(_case_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Serialize concurrent conversions of the same case_request within the
  -- current transaction. Lock is released automatically on COMMIT/ROLLBACK.
  PERFORM pg_advisory_xact_lock(hashtextextended(_case_id::text, 0));
END;
$$;

GRANT EXECUTE ON FUNCTION public.convert_case_advisory_lock(uuid) TO authenticated;