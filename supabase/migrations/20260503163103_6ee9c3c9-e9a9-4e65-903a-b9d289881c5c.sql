DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT p.oid::regprocedure::text AS sig
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.prosecdef = true
  LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM anon, PUBLIC', r.sig);
  END LOOP;
END $$;

GRANT EXECUTE ON FUNCTION public.verify_signed_consent(uuid) TO anon;
GRANT EXECUTE ON FUNCTION public.get_patient_portal(uuid) TO anon;
GRANT EXECUTE ON FUNCTION public.submit_patient_portal_action(uuid, text, jsonb) TO anon;