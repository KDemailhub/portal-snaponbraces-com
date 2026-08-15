-- Make the access-parity harness callable from the sandbox inspection role.
-- These two functions only READ access decisions and WRITE snapshot rows to
-- public.access_parity_snapshots; they grant no application access themselves.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sandbox_exec') THEN
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.access_parity_take(text) TO sandbox_exec';
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.access_parity_probe() TO sandbox_exec';
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.access_snapshot() TO sandbox_exec';
    EXECUTE 'GRANT SELECT ON public.access_parity_snapshots TO sandbox_exec';
  END IF;
END $$;