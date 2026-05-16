-- Fix function search_path and revoke anon EXECUTE on trigger-only SECURITY DEFINER funcs
ALTER FUNCTION public.touch_updated_at() SET search_path = public;

-- Revoke anon EXECUTE from trigger-only / internal SECURITY DEFINER functions
REVOKE EXECUTE ON FUNCTION public._portal_care_team(uuid) FROM anon;
REVOKE EXECUTE ON FUNCTION public.emit_acr_event() FROM anon;
REVOKE EXECUTE ON FUNCTION public.emit_booking_link_event() FROM anon;
REVOKE EXECUTE ON FUNCTION public.emit_booking_request_event() FROM anon;
REVOKE EXECUTE ON FUNCTION public.notify_appointment_change_request() FROM anon;
REVOKE EXECUTE ON FUNCTION public.notify_booking_request_received() FROM anon;
REVOKE EXECUTE ON FUNCTION public.supersede_sibling_change_requests() FROM anon;
REVOKE EXECUTE ON FUNCTION public.tg_user_roles_emit_event() FROM anon;
