-- P1: Revoke EXECUTE from anon/PUBLIC on all SECURITY DEFINER functions in public schema,
-- then explicitly grant to authenticated. Re-grant anon only for public token-based flows.
DO $$
DECLARE
  r record;
  public_anon_funcs text[] := ARRAY[
    'create_public_booking',
    'get_public_booking_slots',
    'get_patient_portal',
    'set_patient_portal_pin',
    'submit_patient_portal_action',
    'resolve_capture_token',
    'verify_signed_consent'
  ];
BEGIN
  FOR r IN
    SELECT p.oid, p.proname, pg_get_function_identity_arguments(p.oid) AS args
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE p.prosecdef = true AND n.nspname = 'public'
  LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION public.%I(%s) FROM PUBLIC, anon', r.proname, r.args);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%I(%s) TO authenticated', r.proname, r.args);
    IF r.proname = ANY(public_anon_funcs) THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION public.%I(%s) TO anon', r.proname, r.args);
    END IF;
  END LOOP;
END $$;