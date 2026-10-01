REVOKE ALL ON FUNCTION public.can_approve_purchase(uuid) FROM anon, public;
REVOKE ALL ON FUNCTION public.receive_purchase_request(uuid, text) FROM anon, public;
REVOKE ALL ON FUNCTION public.purchase_request_guard() FROM anon, authenticated, public;
GRANT EXECUTE ON FUNCTION public.can_approve_purchase(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.receive_purchase_request(uuid, text) TO authenticated;