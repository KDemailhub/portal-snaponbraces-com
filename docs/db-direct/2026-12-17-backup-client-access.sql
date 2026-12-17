-- One isolated access change. No application records or function bodies change.
-- All checks run atomically: any unexpected difference rolls back the revocation.
DO $check$
DECLARE
  before_definitions text;
  after_definitions text;
  before_other_functions text;
  after_other_functions text;
  before_policies text;
  after_policies text;
  before_manifest_outcome text;
  after_manifest_outcome text;
  result jsonb;
  function_id oid;
BEGIN
  SELECT md5(string_agg(pg_get_functiondef(p.oid), '|' ORDER BY p.oid))
    INTO before_definitions FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname IN ('restore_transactional', 'backup_manifest');
  SELECT md5(coalesce(string_agg(p.oid::text || ':' || coalesce(p.proacl::text, 'DEFAULT') || ':' || md5(pg_get_functiondef(p.oid)), '|' ORDER BY p.oid), ''))
    INTO before_other_functions FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.prokind = 'f' AND p.proname NOT IN ('restore_transactional', 'backup_manifest');
  SELECT md5(coalesce(string_agg(to_jsonb(p)::text, '|' ORDER BY schemaname, tablename, policyname), ''))
    INTO before_policies FROM pg_policies p;

  -- Capture existing behaviour first; never claim this access fix repairs an old defect.
  BEGIN
    result := public.backup_manifest(ARRAY['patients']::text[]);
    before_manifest_outcome := 'ok:' || (result - 'generated_at')::text;
  EXCEPTION WHEN OTHERS THEN
    before_manifest_outcome := SQLSTATE || ':' || SQLERRM;
  END;

  RAISE NOTICE 'Before: authenticated restore=%, manifest=%',
    has_function_privilege('authenticated', 'public.restore_transactional(jsonb,text,boolean,text)', 'EXECUTE'),
    has_function_privilege('authenticated', 'public.backup_manifest(text[])', 'EXECUTE');

  REVOKE EXECUTE ON FUNCTION public.restore_transactional(jsonb, text, boolean, text) FROM PUBLIC, anon, authenticated;
  REVOKE EXECUTE ON FUNCTION public.backup_manifest(text[]) FROM PUBLIC, anon, authenticated;

  FOREACH function_id IN ARRAY ARRAY[
    'public.restore_transactional(jsonb,text,boolean,text)'::regprocedure::oid,
    'public.backup_manifest(text[])'::regprocedure::oid
  ] LOOP
    IF has_function_privilege('anon', function_id, 'EXECUTE') IS NOT FALSE
       OR has_function_privilege('authenticated', function_id, 'EXECUTE') IS NOT FALSE
       OR has_function_privilege('service_role', function_id, 'EXECUTE') IS NOT TRUE THEN
      RAISE EXCEPTION 'Unexpected backup execution permissions';
    END IF;
  END LOOP;

  -- Exercise both blocked caller roles, not just the catalogue grants.
  SET LOCAL ROLE anon;
  BEGIN
    PERFORM public.backup_manifest(ARRAY[]::text[]);
    RAISE EXCEPTION 'Anonymous manifest unexpectedly succeeded';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM public.restore_transactional('{"patients":[]}'::jsonb, 'merge', true, NULL);
    RAISE EXCEPTION 'Anonymous restore unexpectedly succeeded';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  RESET ROLE;
  SET LOCAL ROLE authenticated;
  BEGIN
    PERFORM public.backup_manifest(ARRAY[]::text[]);
    RAISE EXCEPTION 'Signed-in manifest unexpectedly succeeded';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM public.restore_transactional('{"patients":[]}'::jsonb, 'merge', true, NULL);
    RAISE EXCEPTION 'Signed-in restore unexpectedly succeeded';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  RESET ROLE;

  -- Exercise the same database role used by the app's privileged server client.
  SET LOCAL ROLE service_role;
  result := public.backup_manifest(ARRAY[]::text[]);
  IF result->'tables' IS DISTINCT FROM '[]'::jsonb THEN
    RAISE EXCEPTION 'Server manifest probe returned unexpected content';
  END IF;
  result := public.restore_transactional('{"patients":[]}'::jsonb, 'merge', true, public.restore_schema_version());
  IF (result->>'ok')::boolean IS NOT TRUE OR (result->>'dry_run')::boolean IS NOT TRUE
     OR (result->>'atomic')::boolean IS NOT TRUE OR jsonb_array_length(result->'report') <> 1 THEN
    RAISE EXCEPTION 'Server dry-run restore failed';
  END IF;
  BEGIN
    result := public.backup_manifest(ARRAY['patients']::text[]);
    after_manifest_outcome := 'ok:' || (result - 'generated_at')::text;
  EXCEPTION WHEN OTHERS THEN
    after_manifest_outcome := SQLSTATE || ':' || SQLERRM;
  END;
  RESET ROLE;
  IF before_manifest_outcome IS DISTINCT FROM after_manifest_outcome THEN
    RAISE EXCEPTION 'Existing manifest behaviour changed: before %, after %', before_manifest_outcome, after_manifest_outcome;
  END IF;

  SELECT md5(string_agg(pg_get_functiondef(p.oid), '|' ORDER BY p.oid))
    INTO after_definitions FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname IN ('restore_transactional', 'backup_manifest');
  SELECT md5(coalesce(string_agg(p.oid::text || ':' || coalesce(p.proacl::text, 'DEFAULT') || ':' || md5(pg_get_functiondef(p.oid)), '|' ORDER BY p.oid), ''))
    INTO after_other_functions FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.prokind = 'f' AND p.proname NOT IN ('restore_transactional', 'backup_manifest');
  SELECT md5(coalesce(string_agg(to_jsonb(p)::text, '|' ORDER BY schemaname, tablename, policyname), ''))
    INTO after_policies FROM pg_policies p;
  IF before_definitions IS DISTINCT FROM after_definitions
     OR before_other_functions IS DISTINCT FROM after_other_functions
     OR before_policies IS DISTINCT FROM after_policies THEN
    RAISE EXCEPTION 'Unrelated function access, function bodies or row policies changed';
  END IF;
  RAISE NOTICE 'Verified: four client calls denied, server manifest and dry-run allowed, bodies and unrelated access unchanged';
  RAISE NOTICE 'Existing patient manifest outcome (unchanged): %', after_manifest_outcome;
END;
$check$;