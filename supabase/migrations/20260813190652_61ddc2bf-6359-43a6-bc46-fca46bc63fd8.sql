-- Multi-org scoping helpers for the contribution ledger
CREATE OR REPLACE FUNCTION public.my_entity_ids()
RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
  SELECT eu.entity_id FROM public.entity_users eu WHERE eu.user_id = auth.uid()
$$;

CREATE OR REPLACE FUNCTION public.my_org_ids()
RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
  SELECT DISTINCT se.org_id
  FROM public.settings_entities se
  WHERE se.org_id IS NOT NULL
    AND se.id IN (SELECT public.my_entity_ids())
$$;

-- Primary contact of any entity belonging to this org may set rates for it
CREATE OR REPLACE FUNCTION public.is_org_primary(_org uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
  SELECT _org IS NOT NULL AND EXISTS (
    SELECT 1
    FROM public.entity_users eu
    JOIN public.settings_entities se ON se.id = eu.entity_id
    WHERE eu.user_id = auth.uid()
      AND eu.is_primary
      AND se.org_id = _org
  )
$$;

-- Internal finance staff see everything; external parties see their own scope
CREATE OR REPLACE FUNCTION public.ledger_is_internal()
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
  SELECT public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'accounts');
$$;

CREATE OR REPLACE FUNCTION public.ledger_can_see(_org uuid, _party uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
  SELECT public.ledger_is_internal()
      OR (_org IS NOT NULL AND _org IN (SELECT public.my_org_ids()))
      OR (_party IS NOT NULL AND _party IN (SELECT public.my_entity_ids()));
$$;

CREATE OR REPLACE FUNCTION public.ledger_can_manage(_org uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
  SELECT public.has_role(auth.uid(), 'admin') OR public.is_org_primary(_org);
$$;

REVOKE EXECUTE ON FUNCTION public.my_entity_ids() FROM anon, public;
REVOKE EXECUTE ON FUNCTION public.my_org_ids() FROM anon, public;
REVOKE EXECUTE ON FUNCTION public.is_org_primary(uuid) FROM anon, public;
REVOKE EXECUTE ON FUNCTION public.ledger_is_internal() FROM anon, public;
REVOKE EXECUTE ON FUNCTION public.ledger_can_see(uuid, uuid) FROM anon, public;
REVOKE EXECUTE ON FUNCTION public.ledger_can_manage(uuid) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.my_entity_ids() TO authenticated;
GRANT EXECUTE ON FUNCTION public.my_org_ids() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_org_primary(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ledger_is_internal() TO authenticated;
GRANT EXECUTE ON FUNCTION public.ledger_can_see(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ledger_can_manage(uuid) TO authenticated;

-- ===== fee_schedules =====
DROP POLICY IF EXISTS fee_schedules_read ON public.fee_schedules;
DROP POLICY IF EXISTS fee_schedules_write ON public.fee_schedules;
CREATE POLICY fee_schedules_read ON public.fee_schedules FOR SELECT TO authenticated
  USING (public.ledger_can_see(org_id, party_entity_id));
CREATE POLICY fee_schedules_insert ON public.fee_schedules FOR INSERT TO authenticated
  WITH CHECK (public.ledger_can_manage(org_id));
CREATE POLICY fee_schedules_update ON public.fee_schedules FOR UPDATE TO authenticated
  USING (public.ledger_can_manage(org_id)) WITH CHECK (public.ledger_can_manage(org_id));
CREATE POLICY fee_schedules_delete ON public.fee_schedules FOR DELETE TO authenticated
  USING (public.ledger_can_manage(org_id));

-- ===== fee_schedule_lines (inherit parent scope) =====
DROP POLICY IF EXISTS fee_lines_read ON public.fee_schedule_lines;
DROP POLICY IF EXISTS fee_lines_write ON public.fee_schedule_lines;
CREATE POLICY fee_lines_read ON public.fee_schedule_lines FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.fee_schedules s
    WHERE s.id = schedule_id AND public.ledger_can_see(s.org_id, s.party_entity_id)));
CREATE POLICY fee_lines_write ON public.fee_schedule_lines FOR ALL TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.fee_schedules s
    WHERE s.id = schedule_id AND public.ledger_can_manage(s.org_id)))
  WITH CHECK (EXISTS (
    SELECT 1 FROM public.fee_schedules s
    WHERE s.id = schedule_id AND public.ledger_can_manage(s.org_id)));

-- ===== party_finance_terms =====
DROP POLICY IF EXISTS party_terms_read ON public.party_finance_terms;
DROP POLICY IF EXISTS party_terms_write ON public.party_finance_terms;
CREATE POLICY party_terms_read ON public.party_finance_terms FOR SELECT TO authenticated
  USING (public.ledger_can_see(org_id, party_entity_id));
CREATE POLICY party_terms_insert ON public.party_finance_terms FOR INSERT TO authenticated
  WITH CHECK (public.ledger_can_manage(org_id));
CREATE POLICY party_terms_update ON public.party_finance_terms FOR UPDATE TO authenticated
  USING (public.ledger_can_manage(org_id)) WITH CHECK (public.ledger_can_manage(org_id));
CREATE POLICY party_terms_delete ON public.party_finance_terms FOR DELETE TO authenticated
  USING (public.ledger_can_manage(org_id));

-- ===== org_claim_types =====
DROP POLICY IF EXISTS org_claim_types_read ON public.org_claim_types;
DROP POLICY IF EXISTS org_claim_types_write ON public.org_claim_types;
CREATE POLICY org_claim_types_read ON public.org_claim_types FOR SELECT TO authenticated
  USING (public.ledger_can_see(org_id, NULL));
CREATE POLICY org_claim_types_write ON public.org_claim_types FOR ALL TO authenticated
  USING (public.ledger_can_manage(org_id)) WITH CHECK (public.ledger_can_manage(org_id));

-- ===== contribution_claims =====
DROP POLICY IF EXISTS claims_read ON public.contribution_claims;
DROP POLICY IF EXISTS claims_write ON public.contribution_claims;
CREATE POLICY claims_read ON public.contribution_claims FOR SELECT TO authenticated
  USING (public.ledger_can_see(org_id, party_entity_id));
CREATE POLICY claims_write ON public.contribution_claims FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin')) WITH CHECK (public.has_role(auth.uid(), 'admin'));

-- ===== contribution_postings (append-only; scope through claim) =====
DROP POLICY IF EXISTS postings_read ON public.contribution_postings;
DROP POLICY IF EXISTS postings_insert ON public.contribution_postings;
CREATE POLICY postings_read ON public.contribution_postings FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.contribution_claims c
    WHERE c.id = claim_id AND public.ledger_can_see(c.org_id, c.party_entity_id)));
CREATE POLICY postings_insert ON public.contribution_postings FOR INSERT TO authenticated
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

-- ===== credit_lots / credit_applications =====
DROP POLICY IF EXISTS credit_lots_read ON public.credit_lots;
DROP POLICY IF EXISTS credit_lots_write ON public.credit_lots;
CREATE POLICY credit_lots_read ON public.credit_lots FOR SELECT TO authenticated
  USING (public.ledger_can_see(org_id, party_entity_id));
CREATE POLICY credit_lots_write ON public.credit_lots FOR ALL TO authenticated
  USING (public.ledger_is_internal()) WITH CHECK (public.ledger_is_internal());

DROP POLICY IF EXISTS credit_apps_read ON public.credit_applications;
DROP POLICY IF EXISTS credit_apps_insert ON public.credit_applications;
CREATE POLICY credit_apps_read ON public.credit_applications FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.credit_lots l
    WHERE l.id = lot_id AND public.ledger_can_see(l.org_id, l.party_entity_id)));
CREATE POLICY credit_apps_insert ON public.credit_applications FOR INSERT TO authenticated
  WITH CHECK (public.ledger_is_internal());