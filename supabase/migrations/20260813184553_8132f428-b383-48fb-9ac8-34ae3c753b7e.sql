-- Lock down the helper functions added with the contribution ledger:
-- none of them should be callable by unauthenticated visitors.
REVOKE EXECUTE ON FUNCTION public.ledger_can_read() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.ledger_can_write() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.ledger_touch_updated_at() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.ledger_block_mutation() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.claims_protect_frozen_rate() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.credit_application_guard() FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.ledger_can_read() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.ledger_can_write() TO authenticated, service_role;