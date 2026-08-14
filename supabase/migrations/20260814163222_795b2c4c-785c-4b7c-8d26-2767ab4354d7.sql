
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT oid::regprocedure AS sig FROM pg_proc
    WHERE oid::regprocedure::text IN (
      'analytics_summary(integer)',
      'dashboard_counts()',
      'hash_portal_pin(uuid,text)',
      'hub_search(text,integer)',
      'norm_entity_name(text)',
      'org_default_modules(text)',
      'restore_schema_version()',
      '_slugify(text)',
      'is_share_token_valid(timestamp with time zone,timestamp with time zone)'
    )
  LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon', r.sig);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', r.sig);
  END LOOP;
END $$;
