DO $$
DECLARE r record;
  keep text[] := ARRAY[
    'can_access_patient','can_access_storage_path','can_use_tool','check_quick_capture_rate','circle_has_member',
    'has_role','org_role_of','user_has_any_role','has_permission','can_access_plan','can_access_plan_by_id',
    'create_public_booking','get_public_booking_slots','get_available_slots','get_effective_tz',
    'get_patient_portal','get_patient_portal_extras','patient_portal_summary','submit_patient_portal_action',
    'resolve_capture_token','verify_signed_consent','get_asset_access_policy','emit_event','resolve_profile_names'];
BEGIN
  FOR r IN
    SELECT p.oid::regprocedure AS sig, p.proname
      FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public' AND p.prosecdef
       AND has_function_privilege('anon', p.oid, 'execute')
       AND NOT (p.proname = ANY(keep))
  LOOP
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', r.sig);
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon', r.sig);
  END LOOP;
END $$;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM anon;