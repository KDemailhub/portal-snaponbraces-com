REVOKE EXECUTE ON FUNCTION public.access_parity_probe() FROM anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.user_visible_project_count(uuid) FROM anon;
REVOKE EXECUTE ON FUNCTION public.circle_members_validate() FROM anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.circle_resources_validate() FROM anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.entity_users_sync_circle() FROM anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.settings_entities_default_org() FROM anon, authenticated;