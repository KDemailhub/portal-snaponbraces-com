-- ============================================================
-- 1) Tighten can_access_entity invoice branch
-- ============================================================
CREATE OR REPLACE FUNCTION public.can_access_entity(_user_id uuid, _kind text, _id uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF _user_id IS NULL OR _id IS NULL OR _kind IS NULL THEN RETURN false; END IF;
  IF public.has_role(_user_id, 'admin') THEN RETURN true; END IF;

  IF _kind = 'patient' THEN
    RETURN public.can_access_patient(_user_id, _id);
  ELSIF _kind = 'production_job' THEN
    RETURN public.can_access_job(_user_id, _id);
  ELSIF _kind = 'treatment_plan' THEN
    RETURN public.can_access_plan_by_id(_user_id, _id);
  ELSIF _kind = 'invoice' THEN
    -- Tightened: orphan invoices require ownership (user_id OR primary_user_id)
    RETURN EXISTS (
      SELECT 1 FROM public.invoices i
      WHERE i.id = _id
        AND (
          (i.patient_id IS NOT NULL AND public.can_access_patient(_user_id, i.patient_id))
          OR (i.patient_id IS NULL AND (i.user_id = _user_id OR i.primary_user_id = _user_id))
        )
    );
  ELSIF _kind = 'aligner_treatment' THEN
    RETURN EXISTS (
      SELECT 1 FROM public.aligner_treatments t
      WHERE t.id = _id AND public.can_access_patient(_user_id, t.patient_id)
    );
  ELSIF _kind = 'case_request' THEN
    RETURN EXISTS (
      SELECT 1 FROM public.case_requests cr
      WHERE cr.id = _id
        AND (cr.user_id = _user_id
             OR (cr.patient_id IS NOT NULL AND public.can_access_patient(_user_id, cr.patient_id)))
    );
  ELSIF _kind = 'lead' THEN
    RETURN public.has_role(_user_id, 'sales')
        OR public.has_role(_user_id, 'coordinator')
        OR public.has_role(_user_id, 'customer_agent');
  END IF;

  RETURN false;
END;
$function$;

-- ============================================================
-- 2) Realtime channel authorization
-- ============================================================
-- Helper: resolve patient_id from a published row payload by table.
CREATE OR REPLACE FUNCTION public.realtime_can_read_topic(_topic text)
RETURNS boolean
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_tbl text;
  v_id  uuid;
  v_pid uuid;
BEGIN
  IF v_uid IS NULL THEN RETURN false; END IF;
  IF public.has_role(v_uid, 'admin') THEN RETURN true; END IF;

  -- Topics arrive as "<table>:<id>" or "<table>" for table-wide listeners.
  -- Lovable's client uses `postgres_changes` filters that are evaluated by the
  -- realtime broker against this RLS policy on realtime.messages.
  -- For simplicity we authorize by table name; per-row enforcement happens
  -- in the underlying table RLS when the client refetches.
  v_tbl := split_part(_topic, ':', 1);

  -- Allow common app channels
  IF v_tbl IN (
    'patients','device_lots','vendor_orders','journeys','journey_steps',
    'quick_captures','quick_capture_attachments','case_requests',
    'case_requests_items','aligner_lots','aligner_treatments',
    'production_jobs','shipments','invoices','expenses','notifications',
    'treatment_plans','phases','appointments','messages','entity_links'
  ) THEN
    -- Staff roles get broad subscribe rights; per-row data access is still
    -- gated by table RLS when the client refetches affected rows.
    RETURN public.has_role(v_uid,'coordinator')
        OR public.has_role(v_uid,'production')
        OR public.has_role(v_uid,'designer')
        OR public.has_role(v_uid,'dispatch')
        OR public.has_role(v_uid,'customer_agent')
        OR public.has_role(v_uid,'accounts')
        OR public.has_role(v_uid,'sales')
        OR public.has_role(v_uid,'doctor')
        OR public.has_role(v_uid,'lab')
        OR public.has_role(v_uid,'clinic')
        OR public.has_role(v_uid,'user')
        OR public.has_role(v_uid,'admin');
  END IF;

  RETURN false;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.realtime_can_read_topic(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.realtime_can_read_topic(text) TO authenticated;

-- Drop and recreate the realtime.messages policy
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='realtime' AND tablename='messages' AND policyname='lovable_realtime_topic_auth') THEN
    EXECUTE 'DROP POLICY lovable_realtime_topic_auth ON realtime.messages';
  END IF;
END $$;

CREATE POLICY lovable_realtime_topic_auth
ON realtime.messages
FOR SELECT
TO authenticated
USING (public.realtime_can_read_topic(realtime.topic()));

-- Also restrict broadcast/presence write paths to authenticated users only.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='realtime' AND tablename='messages' AND policyname='lovable_realtime_topic_write') THEN
    EXECUTE 'DROP POLICY lovable_realtime_topic_write ON realtime.messages';
  END IF;
END $$;

CREATE POLICY lovable_realtime_topic_write
ON realtime.messages
FOR INSERT
TO authenticated
WITH CHECK (public.realtime_can_read_topic(realtime.topic()));