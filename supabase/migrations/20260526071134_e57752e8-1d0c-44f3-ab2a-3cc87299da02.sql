-- Phase 5: realtime publication
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'treatment_plans','plan_sections','phases','journeys','journey_steps',
    'notifications','invoices','receipts','communications','plan_remarks',
    'appointments','production_jobs','agent_alerts','tasks',
    'booking_requests','appointment_change_requests','patients'
  ] LOOP
    BEGIN
      EXECUTE format('ALTER TABLE public.%I REPLICA IDENTITY FULL', t);
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', t);
    EXCEPTION
      WHEN duplicate_object THEN NULL;
      WHEN others THEN NULL;
    END;
  END LOOP;
END$$;

-- Phase 6: archive fields for journeys
ALTER TABLE public.journeys
  ADD COLUMN IF NOT EXISTS is_deleted boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz,
  ADD COLUMN IF NOT EXISTS deleted_by uuid;

CREATE INDEX IF NOT EXISTS idx_journeys_is_deleted ON public.journeys(is_deleted) WHERE is_deleted = true;