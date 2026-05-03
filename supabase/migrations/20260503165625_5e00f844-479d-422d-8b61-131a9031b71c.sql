-- Realtime publication audit: add missing tables that useRealtimePatient and other hooks subscribe to
DO $$
DECLARE t text;
BEGIN
  FOR t IN SELECT unnest(ARRAY['clinical_findings','clinical_notes','procedure_records','tasks'])
  LOOP
    EXECUTE format('ALTER TABLE public.%I REPLICA IDENTITY FULL', t);
    BEGIN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', t);
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
  END LOOP;
END $$;