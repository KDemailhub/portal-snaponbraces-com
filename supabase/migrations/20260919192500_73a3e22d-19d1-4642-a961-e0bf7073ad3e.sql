REVOKE ALL ON FUNCTION public.delegations_enforce_access() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.delegations_enforce_access() FROM anon;
REVOKE ALL ON FUNCTION public.delegations_enforce_access() FROM authenticated;
GRANT EXECUTE ON FUNCTION public.delegations_enforce_access() TO service_role;