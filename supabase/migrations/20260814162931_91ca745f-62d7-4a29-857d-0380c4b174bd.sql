
ALTER FUNCTION public._slugify(text) SET search_path = public;
ALTER FUNCTION public.presets_search_tsv_refresh() SET search_path = public;
ALTER FUNCTION public.restore_blocked_for_replace() SET search_path = public;
ALTER FUNCTION public.restore_table_order() SET search_path = public;

DO $$
DECLARE
  r record;
  public_fns text[] := ARRAY[
    'resolve_capture_token',
    'verify_signed_consent',
    'create_public_booking',
    'get_public_booking_slots',
    'get_patient_portal',
    'get_patient_portal_extras',
    'submit_patient_portal_action'
  ];
BEGIN
  FOR r IN
    SELECT p.oid::regprocedure AS sig
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.prosecdef
      AND NOT (p.proname = ANY(public_fns))
      AND has_function_privilege('anon', p.oid, 'execute')
  LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon', r.sig);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', r.sig);
  END LOOP;
END $$;

GRANT EXECUTE ON FUNCTION public.resolve_capture_token(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.verify_signed_consent(uuid) TO anon, authenticated;

CREATE POLICY "Admins can read ai cache"
  ON public.ai_cache
  FOR SELECT
  TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));
