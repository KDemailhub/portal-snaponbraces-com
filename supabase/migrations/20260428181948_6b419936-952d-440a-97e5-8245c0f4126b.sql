
REVOKE EXECUTE ON FUNCTION public.get_my_inbox(integer) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.can_access_entity(uuid, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_inbox(integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_access_entity(uuid, text, uuid) TO authenticated;
