DROP FUNCTION IF EXISTS public._run_staged_import();
COMMENT ON TABLE public._import_staging IS 'DEPRECATED: one-time import staging, empty and unused';