CREATE TABLE public.communication_inbox_state (
 org_id uuid NOT NULL REFERENCES public.organisations(id),
 communication_id uuid NOT NULL REFERENCES public.communications(id),
 archived_at timestamptz,
 tag text NOT NULL DEFAULT '' CHECK (tag IN ('','Clinical','Logistics','Billing','Urgent')),
 updated_by uuid NOT NULL,
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY (org_id, communication_id)
);
GRANT SELECT ON public.communication_inbox_state TO authenticated;
GRANT ALL ON public.communication_inbox_state TO service_role;
ALTER TABLE public.communication_inbox_state ENABLE ROW LEVEL SECURITY;
CREATE FUNCTION public.communication_belongs_to_org(_message uuid, _org uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $fn$
 SELECT EXISTS (SELECT 1 FROM public.communications c WHERE c.id=_message AND (
  (c.case_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.patients p JOIN public.settings_entities e ON e.id IN (p.clinic_id,p.lab_id,p.company_id,p.doctor_id) WHERE p.id=c.case_id AND e.org_id=_org AND e.is_deleted IS NOT TRUE))
  OR (c.case_id IS NULL AND EXISTS (SELECT 1 FROM public.entity_users eu WHERE eu.org_id=_org AND eu.removed_at IS NULL AND (eu.user_id=c.sender_id OR c.recipient_ids ? eu.user_id::text)))
  OR (c.case_id IS NULL AND EXISTS (SELECT 1 FROM public.settings_entities e WHERE e.org_id=_org AND e.is_deleted IS NOT TRUE AND EXISTS (SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(c.recipient_ids)='array' THEN c.recipient_ids ELSE '[]'::jsonb END) r WHERE r->>'id'=e.id::text AND r->>'kind'='entity')))
 ));
$fn$;
REVOKE ALL ON FUNCTION public.communication_belongs_to_org(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.communication_belongs_to_org(uuid,uuid) TO service_role;
CREATE FUNCTION public.message_inbox_orgs() RETURNS TABLE(id uuid,name text,can_manage boolean) LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $fn$
 SELECT o.id,o.name,(public.has_role(auth.uid(),'admin') OR (EXISTS (SELECT 1 FROM public.entity_users eu WHERE eu.org_id=o.id AND eu.user_id=auth.uid() AND eu.removed_at IS NULL AND eu.role IN ('owner','admin')) AND public.has_permission(auth.uid(),'communications','edit',NULL,o.id)))
 FROM public.organisations o WHERE o.archived_at IS NULL AND auth.uid() IS NOT NULL AND (public.has_role(auth.uid(),'admin') OR EXISTS (SELECT 1 FROM public.entity_users eu WHERE eu.org_id=o.id AND eu.user_id=auth.uid() AND eu.removed_at IS NULL)) ORDER BY o.name;
$fn$;
REVOKE ALL ON FUNCTION public.message_inbox_orgs() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.message_inbox_orgs() TO authenticated,service_role;
CREATE FUNCTION public.message_inbox_list(_org uuid,_ids uuid[]) RETURNS TABLE(communication_id uuid,archived_at timestamptz,tag text) LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=public AS $fn$
BEGIN
 IF auth.uid() IS NULL OR NOT EXISTS (SELECT 1 FROM public.message_inbox_orgs() o WHERE o.id=_org) THEN RAISE EXCEPTION 'Organisation inbox is not accessible'; END IF;
 IF coalesce(cardinality(_ids),0)>500 THEN RAISE EXCEPTION 'Select at most 500 messages'; END IF;
 RETURN QUERY SELECT c.id,s.archived_at,coalesce(s.tag,'') FROM public.communications c LEFT JOIN public.communication_inbox_state s ON s.org_id=_org AND s.communication_id=c.id WHERE c.id=ANY(_ids) AND public.communication_belongs_to_org(c.id,_org);
END;
$fn$;
GRANT EXECUTE ON FUNCTION public.communication_belongs_to_org(uuid,uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.message_inbox_list(uuid,uuid[]) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.message_inbox_list(uuid,uuid[]) TO authenticated,service_role;
CREATE POLICY "Visible organisation message state" ON public.communication_inbox_state FOR SELECT TO authenticated USING (
 EXISTS (SELECT 1 FROM public.message_inbox_orgs() o WHERE o.id=org_id) AND EXISTS (SELECT 1 FROM public.communications c WHERE c.id=communication_id)
);
CREATE FUNCTION public.manage_message_inbox(_org uuid,_ids uuid[],_action text,_tag text DEFAULT '') RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $fn$
DECLARE _uid uuid:=auth.uid(); _id uuid; _count integer:=0;
BEGIN
 IF _uid IS NULL OR NOT EXISTS (SELECT 1 FROM public.message_inbox_orgs() o WHERE o.id=_org AND o.can_manage IS TRUE) THEN RAISE EXCEPTION 'Inbox management is not permitted'; END IF;
 IF _action NOT IN ('archive','restore','tag') OR _action IS NULL OR _tag IS NULL OR _tag NOT IN ('','Clinical','Logistics','Billing','Urgent') THEN RAISE EXCEPTION 'Invalid inbox action'; END IF;
 IF coalesce(cardinality(_ids),0) NOT BETWEEN 1 AND 500 THEN RAISE EXCEPTION 'Select between 1 and 500 messages'; END IF;
 FOREACH _id IN ARRAY _ids LOOP
  IF NOT EXISTS (SELECT 1 FROM public.communications c WHERE c.id=_id AND c.is_deleted IS NOT TRUE AND (public.has_role(_uid,'admin') OR c.sender_id=_uid OR (c.case_id IS NOT NULL AND public.can_access_patient(_uid,c.case_id)) OR (c.case_id IS NULL AND c.recipient_ids ? _uid::text))) OR public.communication_belongs_to_org(_id,_org) IS NOT TRUE THEN RAISE EXCEPTION 'A selected message is outside this inbox'; END IF;
  INSERT INTO public.communication_inbox_state AS s(org_id,communication_id,archived_at,tag,updated_by) VALUES (_org,_id,CASE WHEN _action='archive' THEN now() ELSE NULL END,CASE WHEN _action='tag' THEN _tag ELSE '' END,_uid)
  ON CONFLICT (org_id,communication_id) DO UPDATE SET archived_at=CASE WHEN _action='archive' THEN now() WHEN _action='restore' THEN NULL ELSE s.archived_at END,tag=CASE WHEN _action='tag' THEN _tag ELSE s.tag END,updated_by=_uid,updated_at=now();
  _count:=_count+1;
 END LOOP;
 RETURN _count;
END;
$fn$;
REVOKE ALL ON FUNCTION public.manage_message_inbox(uuid,uuid[],text,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.manage_message_inbox(uuid,uuid[],text,text) TO authenticated,service_role;
COMMENT ON TABLE public.communication_inbox_state IS 'Reversible organisation inbox overlay. Never deletes clinical communications or changes message read access.';