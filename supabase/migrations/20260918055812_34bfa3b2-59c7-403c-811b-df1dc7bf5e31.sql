REVOKE ALL ON FUNCTION public.delegations_enforce_access() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.delegations_enforce_access() FROM anon;
REVOKE ALL ON FUNCTION public.delegations_enforce_access() FROM authenticated;
REVOKE ALL ON FUNCTION public.delegations_write_history() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.delegations_write_history() FROM anon;
REVOKE ALL ON FUNCTION public.delegations_write_history() FROM authenticated;