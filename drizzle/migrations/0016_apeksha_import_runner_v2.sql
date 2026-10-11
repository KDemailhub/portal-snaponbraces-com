CREATE OR REPLACE FUNCTION public._run_staged_import()
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE r record; t text; cols text; n int; out text := '';
BEGIN
  FOR t IN SELECT DISTINCT tbl FROM public._import_staging LOOP
    EXECUTE format('ALTER TABLE public.%I DISABLE TRIGGER USER', t);
  END LOOP;
  FOR r IN SELECT * FROM public._import_staging ORDER BY seq LOOP
    SELECT string_agg(format('%I',k),',') INTO cols FROM jsonb_object_keys(r.payload->0) k;
    EXECUTE format('INSERT INTO public.%I(%s) SELECT %s FROM jsonb_populate_recordset(null::public.%I, $1) ON CONFLICT DO NOTHING', r.tbl, cols, cols, r.tbl) USING r.payload;
    GET DIAGNOSTICS n = ROW_COUNT;
    out := out || r.tbl || '=' || n || ' ';
  END LOOP;
  FOR t IN SELECT DISTINCT tbl FROM public._import_staging LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE TRIGGER USER', t);
  END LOOP;
  RETURN out;
END $$;
REVOKE ALL ON FUNCTION public._run_staged_import() FROM PUBLIC, anon, authenticated;