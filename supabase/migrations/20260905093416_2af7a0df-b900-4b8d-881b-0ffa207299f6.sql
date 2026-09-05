-- 1. Archived state -----------------------------------------------------------
ALTER TABLE public.organisations
  ADD COLUMN IF NOT EXISTS archived_at timestamptz,
  ADD COLUMN IF NOT EXISTS archived_by uuid,
  ADD COLUMN IF NOT EXISTS archive_reason text;

CREATE INDEX IF NOT EXISTS organisations_archived_idx ON public.organisations (archived_at);

-- An archived organisation accepts no NEW people or records. Existing rows are
-- untouched so history and reports keep resolving.
CREATE OR REPLACE FUNCTION public.block_writes_under_archived_org()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _org uuid := NEW.org_id;
  _archived timestamptz;
  _name text;
BEGIN
  IF _org IS NULL THEN RETURN NEW; END IF;
  SELECT o.archived_at, o.name INTO _archived, _name FROM public.organisations o WHERE o.id = _org;
  IF _archived IS NOT NULL THEN
    RAISE EXCEPTION '% is archived — nothing new can be created under it. Restore it first.', coalesce(_name, 'That organisation')
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_archived_org_guard_entities ON public.settings_entities;
CREATE TRIGGER trg_archived_org_guard_entities
  BEFORE INSERT ON public.settings_entities
  FOR EACH ROW EXECUTE FUNCTION public.block_writes_under_archived_org();

DROP TRIGGER IF EXISTS trg_archived_org_guard_entity_users ON public.entity_users;
CREATE TRIGGER trg_archived_org_guard_entity_users
  BEFORE INSERT ON public.entity_users
  FOR EACH ROW EXECUTE FUNCTION public.block_writes_under_archived_org();

DROP TRIGGER IF EXISTS trg_archived_org_guard_invites ON public.member_invites;
CREATE TRIGGER trg_archived_org_guard_invites
  BEFORE INSERT ON public.member_invites
  FOR EACH ROW EXECUTE FUNCTION public.block_writes_under_archived_org();

-- 2. One predicate set, read by BOTH the preview and the commit ---------------
CREATE OR REPLACE FUNCTION public.organisation_delete_preview(_org uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_o public.organisations;
  v jsonb;
  v_real bigint;
  v_refusal text;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Only a platform admin may inspect an organisation for removal';
  END IF;
  SELECT * INTO v_o FROM public.organisations WHERE id = _org;
  IF v_o.id IS NULL THEN RAISE EXCEPTION 'Organisation not found'; END IF;

  WITH ent AS (SELECT id FROM public.settings_entities WHERE org_id = _org),
       circ AS (SELECT id FROM public.circles WHERE org_id = _org),
       proj AS (
         SELECT p.id FROM public.patients p
          WHERE p.clinic_id IN (SELECT id FROM ent) OR p.lab_id IN (SELECT id FROM ent)
             OR p.doctor_id IN (SELECT id FROM ent) OR p.company_id IN (SELECT id FROM ent)
       )
  SELECT jsonb_build_object(
    'org_id', v_o.id,
    'org_name', v_o.name,
    'kind', v_o.kind,
    'is_default', v_o.is_default,
    'archived_at', v_o.archived_at,
    'people', (SELECT count(*) FROM public.entity_users eu WHERE eu.org_id = _org AND eu.removed_at IS NULL),
    'entities', (SELECT count(*) FROM ent),
    'entity_names', COALESCE((SELECT jsonb_agg(e.entity_name ORDER BY e.entity_name)
                                FROM public.settings_entities e WHERE e.org_id = _org), '[]'::jsonb),
    'circles', (SELECT count(*) FROM circ),
    'circle_members', (SELECT count(*) FROM public.circle_members m WHERE m.circle_id IN (SELECT id FROM circ)),
    'circle_resources', (SELECT count(*) FROM public.circle_resources r WHERE r.circle_id IN (SELECT id FROM circ)),
    'rate_cards', (SELECT count(*) FROM public.fee_schedules f WHERE f.org_id = _org),
    'settlement_terms', (SELECT count(*) FROM public.party_finance_terms t WHERE t.org_id = _org),
    'invites', (SELECT count(*) FROM public.member_invites i WHERE i.org_id = _org),
    'modules', (SELECT count(*) FROM public.org_modules m WHERE m.org_id = _org),
    'claim_types', (SELECT count(*) FROM public.org_claim_types c WHERE c.org_id = _org),
    'tools', (SELECT count(*) FROM public.tools t WHERE t.org_id = _org),
    'knowledge_documents', (SELECT count(*) FROM public.kb_documents k WHERE k.org_id = _org),
    'projects', (SELECT count(*) FROM proj),
    'clinical_notes', (SELECT count(*) FROM public.clinical_notes n WHERE n.patient_id IN (SELECT id FROM proj)),
    'invoices', (SELECT count(*) FROM public.invoices i
                  WHERE coalesce(i.is_deleted,false) = false
                    AND (i.patient_id IN (SELECT id FROM proj) OR i.client_entity_id IN (SELECT id FROM ent))),
    'receipts', (SELECT count(*) FROM public.receipts r
                  JOIN public.invoices i ON i.id = r.invoice_id
                  WHERE coalesce(r.is_deleted,false) = false
                    AND (i.patient_id IN (SELECT id FROM proj) OR i.client_entity_id IN (SELECT id FROM ent)))
  ) INTO v;

  -- "Real" dependants: anything beyond the module/claim-type rows the system
  -- seeds for every new organisation.
  v_real := (v->>'people')::bigint + (v->>'entities')::bigint + (v->>'circles')::bigint
          + (v->>'rate_cards')::bigint + (v->>'settlement_terms')::bigint + (v->>'invites')::bigint
          + (v->>'tools')::bigint + (v->>'knowledge_documents')::bigint + (v->>'projects')::bigint
          + (v->>'clinical_notes')::bigint + (v->>'invoices')::bigint + (v->>'receipts')::bigint;

  IF v_o.is_default THEN
    v_refusal := 'This is the platform organisation. It can never be archived or removed.';
  ELSIF v_real > 0 THEN
    v_refusal := format('%s has %s dependent record(s) — people, records, Circles, rate cards, projects or money. Permanent removal is refused; archive it instead.',
                        v_o.name, v_real);
  END IF;

  RETURN v || jsonb_build_object(
    'real_dependants', v_real,
    'can_hard_delete', (v_refusal IS NULL),
    'can_archive', (NOT v_o.is_default),
    'refusal_reason', v_refusal
  );
END;
$$;

REVOKE ALL ON FUNCTION public.organisation_delete_preview(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.organisation_delete_preview(uuid) TO authenticated, service_role;

-- 3. The commit — same predicates, re-checked inside the same function --------
CREATE OR REPLACE FUNCTION public.retire_organisation(_org uuid, _mode text, _reason text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v jsonb;
  v_name text;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Only a platform admin may retire an organisation';
  END IF;
  IF _mode NOT IN ('archive', 'restore', 'delete') THEN
    RAISE EXCEPTION 'Unknown mode "%"', _mode;
  END IF;

  -- The warning the user read and the action taken now share ONE evaluation.
  v := public.organisation_delete_preview(_org);
  v_name := v->>'org_name';

  IF (v->>'is_default')::boolean THEN
    RAISE EXCEPTION 'The platform organisation cannot be archived or removed';
  END IF;

  IF _mode = 'delete' THEN
    IF (v->>'can_hard_delete')::boolean IS NOT TRUE THEN
      RAISE EXCEPTION '%', coalesce(v->>'refusal_reason', 'Permanent removal refused');
    END IF;
    DELETE FROM public.org_claim_types WHERE org_id = _org;
    DELETE FROM public.org_modules WHERE org_id = _org;
    DELETE FROM public.organisations WHERE id = _org;
  ELSIF _mode = 'archive' THEN
    UPDATE public.organisations
       SET archived_at = now(), archived_by = auth.uid(), archive_reason = _reason, updated_at = now()
     WHERE id = _org;
  ELSE
    UPDATE public.organisations
       SET archived_at = NULL, archived_by = NULL, archive_reason = NULL, updated_at = now()
     WHERE id = _org;
  END IF;

  INSERT INTO public.audit_logs (action, target_type, target_id, target_name, user_id, details, old_value, severity)
  VALUES (
    CASE _mode WHEN 'delete' THEN 'organisation_deleted'
               WHEN 'archive' THEN 'organisation_archived'
               ELSE 'organisation_restored' END,
    'organisation', _org, v_name, auth.uid(),
    coalesce(_reason, ''), v,
    CASE _mode WHEN 'delete' THEN 'critical' ELSE 'warning' END
  );

  RETURN v || jsonb_build_object('mode', _mode, 'done', true);
END;
$$;

REVOKE ALL ON FUNCTION public.retire_organisation(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.retire_organisation(uuid, text, text) TO authenticated, service_role;

-- 4. One atomic retirement for a linked invoice + credit note + receipt -------
CREATE OR REPLACE FUNCTION public.retire_money_document_set(
  _invoice uuid, _credit_note uuid, _receipt uuid, _reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_inv public.invoices;
  v_cn  public.invoices;
  v_rec public.receipts;
  v_dep bigint;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Only a platform admin may retire money documents';
  END IF;
  IF coalesce(btrim(_reason), '') = '' THEN
    RAISE EXCEPTION 'A reason is required';
  END IF;

  SELECT * INTO v_inv FROM public.invoices WHERE id = _invoice AND coalesce(is_deleted,false) = false;
  SELECT * INTO v_cn  FROM public.invoices WHERE id = _credit_note AND coalesce(is_deleted,false) = false;
  SELECT * INTO v_rec FROM public.receipts WHERE id = _receipt AND coalesce(is_deleted,false) = false;
  IF v_inv.id IS NULL OR v_cn.id IS NULL OR v_rec.id IS NULL THEN
    RAISE EXCEPTION 'One or more of the three documents no longer exists as an active row — nothing was changed';
  END IF;
  IF v_rec.invoice_id <> v_inv.id OR coalesce(v_cn.parent_invoice_id, v_cn.id) <> v_inv.id THEN
    RAISE EXCEPTION 'These three documents are not one linked set — refusing';
  END IF;

  -- Abort on ANY money dependant discovered now, not when the preview was read.
  v_dep :=
      (SELECT count(*) FROM public.credit_applications ca WHERE ca.invoice_id IN (_invoice, _credit_note))
    + (SELECT count(*) FROM public.credit_lots cl WHERE cl.source_invoice_id IN (_invoice, _credit_note))
    + (SELECT count(*) FROM public.contribution_claims cc WHERE cc.invoice_id IN (_invoice, _credit_note))
    + (SELECT count(*) FROM public.contribution_postings cp WHERE cp.receipt_id = _receipt)
    + (SELECT count(*) FROM public.invoices ch
        WHERE ch.parent_invoice_id = _invoice AND ch.id <> _credit_note
          AND coalesce(ch.is_deleted,false) = false)
    + (SELECT count(*) FROM public.receipts r
        WHERE r.invoice_id IN (_invoice, _credit_note) AND r.id <> _receipt
          AND coalesce(r.is_deleted,false) = false);
  IF v_dep > 0 THEN
    RAISE EXCEPTION 'Refusing: % money row(s) still depend on this set', v_dep;
  END IF;

  -- The documented escape hatch, used ONLY inside this audited operation.
  PERFORM set_config('app.invoice_override', 'on', true);

  UPDATE public.receipts
     SET is_deleted = true, deleted_at = now(), deleted_by = auth.uid()
   WHERE id = _receipt;
  UPDATE public.invoices
     SET is_deleted = true, deleted_at = now(), deleted_by = auth.uid()
   WHERE id IN (_credit_note, _invoice);

  PERFORM set_config('app.invoice_override', 'off', true);

  INSERT INTO public.audit_logs (action, target_type, target_id, target_name, user_id, details, old_value, severity)
  VALUES ('money_document_set_retired', 'invoice', _invoice,
          coalesce(v_inv.invoice_number, v_inv.display_id, v_inv.id::text),
          auth.uid(), _reason,
          jsonb_build_object(
            'invoice_id', _invoice, 'invoice_ref', coalesce(v_inv.invoice_number, v_inv.display_id),
            'invoice_amount', v_inv.amount_usd,
            'credit_note_id', _credit_note, 'credit_note_ref', coalesce(v_cn.invoice_number, v_cn.display_id),
            'credit_note_amount', v_cn.amount_usd,
            'receipt_id', _receipt, 'receipt_ref', v_rec.reference_number, 'receipt_amount', v_rec.amount),
          'critical');

  RETURN jsonb_build_object('retired', jsonb_build_array(_invoice, _credit_note, _receipt), 'dependants', v_dep);
END;
$$;

REVOKE ALL ON FUNCTION public.retire_money_document_set(uuid, uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.retire_money_document_set(uuid, uuid, uuid, text) TO authenticated, service_role;