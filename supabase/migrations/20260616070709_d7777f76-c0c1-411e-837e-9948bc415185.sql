
REVOKE EXECUTE ON FUNCTION public.purge_expired_voice_notes() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.purge_old_ai_cache() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.purge_expired_voice_notes() TO service_role;
GRANT EXECUTE ON FUNCTION public.purge_old_ai_cache() TO service_role;
