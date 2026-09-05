-- Parity: before
SELECT public.access_parity_take('turnB-before');

-- 1. Deliberate "created with no access yet" is its own recorded state.
ALTER TABLE public.member_invites
  ADD COLUMN IF NOT EXISTS intentional_no_access boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS no_access_reason text;

-- Park a person on purpose: nothing is provisioned, no login is created, and the
-- zero-access guard in provision_invite/provision_commit is NOT relaxed.
CREATE OR REPLACE FUNCTION public.provision_park_no_access(
  _org uuid,
  _email text,
  _display_name text DEFAULT NULL,
  _global_role text DEFAULT 'user',
  _org_role text DEFAULT 'member',
  _assignment_type text DEFAULT NULL,
  _assignment_value text DEFAULT NULL,
  _assignment_entity_id uuid DEFAULT NULL,
  _reason text DEFAULT NULL
) RETURNS public.member_invites
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_caller uuid := auth.uid();
  v_row public.member_invites;
BEGIN
  IF v_caller IS NULL OR public.can_invite_to_org(v_caller, _org) IS NOT TRUE THEN
    RAISE EXCEPTION 'Not permitted to invite people into this organisation';
  END IF;
  IF _org_role NOT IN ('owner','admin','member','viewer') THEN
    RAISE EXCEPTION 'Unknown organisation role: %', _org_role;
  END IF;
  -- Parking may never be used as a back door to elevated rights.
  IF (_org_role IN ('owner','admin') OR _global_role = 'admin')
     AND public.has_role(v_caller, 'admin') IS NOT TRUE THEN
    RAISE EXCEPTION 'Elevated invitations cannot be parked: they need platform-admin approval first';
  END IF;

  SELECT * INTO v_row
    FROM public.member_invites
   WHERE org_id = _org AND lower(email) = lower(_email) AND status <> 'cancelled'
   FOR UPDATE;

  IF v_row.id IS NOT NULL THEN
    IF v_row.status = 'completed' THEN
      RAISE EXCEPTION '% is already provisioned in this organisation', _email;
    END IF;
    UPDATE public.member_invites
       SET display_name = COALESCE(_display_name, display_name),
           global_role = _global_role,
           org_role = _org_role,
           assignment_type = _assignment_type,
           assignment_value = _assignment_value,
           assignment_entity_id = _assignment_entity_id,
           status = 'pending',
           intentional_no_access = true,
           no_access_reason = COALESCE(_reason, 'Created with no access yet'),
           last_error = NULL
     WHERE id = v_row.id
     RETURNING * INTO v_row;
  ELSE
    INSERT INTO public.member_invites (
      org_id, email, display_name, global_role, org_role,
      assignment_type, assignment_value, assignment_entity_id,
      status, invited_by, intentional_no_access, no_access_reason
    ) VALUES (
      _org, _email, _display_name, _global_role, _org_role,
      _assignment_type, _assignment_value, _assignment_entity_id,
      'pending', v_caller, true, COALESCE(_reason, 'Created with no access yet')
    ) RETURNING * INTO v_row;
  END IF;

  RETURN v_row;
END;
$$;

REVOKE ALL ON FUNCTION public.provision_park_no_access(uuid, text, text, text, text, text, text, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.provision_park_no_access(uuid, text, text, text, text, text, text, uuid, text) TO authenticated, service_role;

-- 2. Parked entries always show on reconciliation, whatever their age.
CREATE OR REPLACE FUNCTION public.provision_reconcile_overview(_org uuid, _stale_minutes integer DEFAULT 15)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE v_out jsonb;
BEGIN
  IF NOT public.org_lead_of(auth.uid(), _org) THEN
    RAISE EXCEPTION 'not permitted: organisation owner, admin or platform admin only';
  END IF;

  SELECT jsonb_build_object(
    'stale_invites', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'invite_id', i.id, 'email', i.email, 'display_name', i.display_name,
        'status', i.status, 'org_role', i.org_role, 'global_role', i.global_role,
        'auth_user_id', i.auth_user_id, 'created_at', i.created_at,
        'last_error', i.last_error,
        'intentional_no_access', i.intentional_no_access,
        'no_access_reason', i.no_access_reason,
        'has_membership', EXISTS (SELECT 1 FROM public.entity_users eu
                                   WHERE eu.user_id = i.auth_user_id AND eu.entity_id = i.org_id),
        'remedy', CASE
          WHEN i.status = 'awaiting_approval' THEN 'approve'
          WHEN i.intentional_no_access THEN 'parked'
          WHEN i.auth_user_id IS NOT NULL THEN 'finish'
          ELSE 'cancel' END
      ) ORDER BY i.created_at)
      FROM public.member_invites i
      WHERE i.org_id = _org
        AND i.status IN ('pending','awaiting_approval')
        AND (i.intentional_no_access
             OR i.created_at < now() - make_interval(mins => _stale_minutes))
    ), '[]'::jsonb),
    'roleless_accounts', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'user_id', u.id, 'email', u.email, 'created_at', u.created_at,
        'last_sign_in_at', u.last_sign_in_at,
        'reason', 'Signed-in account with no global role — denied everywhere since step 3a'
      ) ORDER BY u.created_at)
      FROM auth.users u
      WHERE NOT EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = u.id)
    ), '[]'::jsonb),
    'dead_assignments', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'assignment_id', a.assignment_id, 'user_id', a.user_id,
        'display_name', a.display_name, 'email', a.email,
        'assignment_type', a.assignment_type, 'assignment_value', a.assignment_value,
        'resolves_to_entity', a.resolves_to_entity,
        'reason', CASE WHEN NOT a.resolves_to_entity
                       THEN 'Assignment points at a name, not a record — nothing matches it'
                       ELSE 'Assignment resolves to a record that has no projects' END
      ) ORDER BY a.assignment_type)
      FROM public.org_assignment_overview(_org) a
      WHERE a.projects_granted = 0
    ), '[]'::jsonb)
  ) INTO v_out;

  RETURN v_out;
END;
$$;

-- 3. Delete previews — read-only, name the money records explicitly.
CREATE OR REPLACE FUNCTION public.entity_delete_preview(_entity uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_e public.settings_entities;
  v_out jsonb;
BEGIN
  SELECT * INTO v_e FROM public.settings_entities WHERE id = _entity;
  IF v_e.id IS NULL THEN RAISE EXCEPTION 'Record not found'; END IF;
  IF public.can_read_entity(auth.uid(), _entity) IS NOT TRUE THEN
    RAISE EXCEPTION 'Not permitted to inspect this record';
  END IF;

  SELECT jsonb_build_object(
    'entity_id', v_e.id,
    'entity_name', v_e.entity_name,
    'entity_type', v_e.entity_type,
    'projects', (SELECT count(*) FROM public.patients p
                  WHERE p.clinic_id = _entity OR p.lab_id = _entity
                     OR p.doctor_id = _entity OR p.company_id = _entity),
    'invoices', (SELECT count(*) FROM public.invoices i WHERE i.client_entity_id = _entity),
    'cases', (SELECT count(*) FROM public.case_requests c
               WHERE c.clinic_id = _entity OR c.lab_id = _entity OR c.doctor_id = _entity),
    'appointments', (SELECT count(*) FROM public.appointments a WHERE a.doctor_entity_id = _entity),
    'vendor_orders', (SELECT count(*) FROM public.vendor_orders v WHERE v.vendor_entity_id = _entity),
    'rate_cards', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', f.id, 'name', f.name, 'layer', f.layer,
                                          'claim_type', f.claim_type, 'is_active', f.is_active)
             ORDER BY f.name)
      FROM public.fee_schedules f WHERE f.party_entity_id = _entity), '[]'::jsonb),
    'settlement_terms', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', t.id, 'share_model', t.share_model,
                                          'flat_percent', t.flat_percent,
                                          'payout_cycle', t.payout_cycle, 'is_active', t.is_active))
      FROM public.party_finance_terms t
      WHERE t.party_entity_id = _entity OR t.approver_entity_id = _entity), '[]'::jsonb),
    'contribution_claims', (SELECT count(*) FROM public.contribution_claims cc WHERE cc.party_entity_id = _entity),
    'credit_lots', (SELECT count(*) FROM public.credit_lots cl WHERE cl.party_entity_id = _entity),
    'circles', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name))
      FROM public.circles c WHERE c.source_entity_id = _entity AND c.is_deleted IS NOT TRUE), '[]'::jsonb),
    'people_losing_access', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
               'user_id', ua.user_id,
               'label', COALESCE(pr.display_name, pr.email, left(ua.user_id::text, 8)),
               'projects_now', public.user_visible_project_count(ua.user_id)) )
      FROM public.user_assignments ua
      LEFT JOIN public.profiles pr ON pr.user_id = ua.user_id
      WHERE ua.assignment_entity_id = _entity), '[]'::jsonb),
    'memberships', (SELECT count(*) FROM public.entity_users eu WHERE eu.entity_id = _entity)
  ) INTO v_out;

  RETURN v_out;
END;
$$;

REVOKE ALL ON FUNCTION public.entity_delete_preview(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.entity_delete_preview(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.circle_delete_preview(_circle uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_c public.circles;
  v_out jsonb;
BEGIN
  SELECT * INTO v_c FROM public.circles WHERE id = _circle;
  IF v_c.id IS NULL THEN RAISE EXCEPTION 'Circle not found'; END IF;
  IF NOT (public.has_role(auth.uid(), 'admin') OR public.org_lead_of(auth.uid(), v_c.org_id)) THEN
    RAISE EXCEPTION 'Not permitted to inspect this circle';
  END IF;

  SELECT jsonb_build_object(
    'circle_id', v_c.id,
    'circle_name', v_c.name,
    'members', (SELECT count(*) FROM public.circle_members m WHERE m.circle_id = _circle),
    'resources', (SELECT count(*) FROM public.circle_resources r WHERE r.circle_id = _circle),
    'people_losing_access', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
               'user_id', eu.user_id,
               'label', COALESCE(pr.display_name, pr.email, left(eu.user_id::text, 8)),
               'projects_now', public.user_visible_project_count(eu.user_id)))
      FROM public.circle_members m
      JOIN public.entity_users eu ON eu.entity_id = m.member_id AND eu.removed_at IS NULL
      LEFT JOIN public.profiles pr ON pr.user_id = eu.user_id
      WHERE m.circle_id = _circle AND m.member_type = 'entity'), '[]'::jsonb)
  ) INTO v_out;

  RETURN v_out;
END;
$$;

REVOKE ALL ON FUNCTION public.circle_delete_preview(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.circle_delete_preview(uuid) TO authenticated, service_role;

-- Parity: after
SELECT public.access_parity_take('turnB-after');