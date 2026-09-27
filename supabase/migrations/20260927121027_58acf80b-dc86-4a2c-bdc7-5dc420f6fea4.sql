REVOKE ALL ON FUNCTION public.can_admin_internal_ai(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.can_manage_knowledge(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.kb_doc_is_live(public.kb_documents) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.kb_documents_guard() FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.can_admin_internal_ai(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.can_manage_knowledge(uuid, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.kb_doc_is_live(public.kb_documents) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.kb_documents_guard() TO service_role;
