REVOKE EXECUTE ON FUNCTION public.patient_portal_summary(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.patient_portal_summary(uuid) TO service_role;
COMMENT ON FUNCTION public.patient_portal_summary(uuid) IS 'Restricted: no caller check; service_role only. Unused by app.';