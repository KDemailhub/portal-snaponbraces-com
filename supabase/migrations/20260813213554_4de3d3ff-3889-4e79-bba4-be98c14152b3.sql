-- ─────────────────────────────────────────────────────────────
-- Step 6: atomic provisioning + reconciler
-- ─────────────────────────────────────────────────────────────

CREATE TABLE public.member_invites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  email text NOT NULL,
  display_name text,
  global_role text NOT NULL DEFAULT 'user',
  org_role text NOT NULL DEFAULT 'member',
  assignment_type text,
  assignment_value text,
  assignment_entity_id uuid,
  status text NOT NULL DEFAULT 'pending',
  auth_user_id uuid,
  last_error text,
  invited_by uuid,
  approved_by uuid,
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT member_invites_status_chk
    CHECK (status IN ('pending','awaiting_approval','completed','cancelled')),
  CONSTRAINT member_invites_org_role_chk
    CHECK (org_role IN ('owner','admin','member','viewer'))
);

-- Idempotency key: one live invite per email per organisation.
CREATE UNIQUE INDEX member_invites_live_email_uk
  ON public.member_invites (org_id, lower(email))
  WHERE status <> 'cancelled';

CREATE INDEX member_invites_status_idx ON public.member_invites (status, created_at DESC);

GRANT SELECT ON public.member_invites TO authenticated;
GRANT ALL ON public.member_invites TO service_role;

ALTER TABLE public.member_invites ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Platform admins read all invites"
  ON public.member_invites FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

CREATE POLICY "Members read their organisation's invites"
  ON public.member_invites FOR SELECT TO authenticated
  USING (org_id = ANY (public.user_org_ids(auth.uid())));

CREATE TRIGGER member_invites_touch
  BEFORE UPDATE ON public.member_invites
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- ── Authority helpers ────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.org_role_of(_user uuid, _org uuid)
RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
  SELECT eu.role
    FROM public.entity_users eu
    LEFT JOIN public.settings_entities se ON se.id = eu.entity_id
   WHERE eu.user_id = _user
     AND (eu.entity_id = _org OR se.org_id = _org)
     AND eu.role IS NOT NULL
   ORDER BY CASE eu.role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 WHEN 'member' THEN 2 ELSE 3 END
   LIMIT 1
$$;

CREATE OR REPLACE FUNCTION public.can_invite_to_org(_user uuid, _org uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
  SELECT public.has_role(_user, 'admin')
      OR public.org_role_of(_user, _org) IN ('owner','admin')
$$;

-- ── Effective access preview (the zero-access rule) ───────────
-- Mirrors can_access_patient's matching rules for an assignment that does
-- not exist yet. Platform admins reach every project through their own
-- policies, so they are counted as universal.

CREATE OR REPLACE FUNCTION public.provision_preview_access(
  _global_role text,
  _assignment_type text,
  _assignment_value text,
  _assignment_entity_id uuid
)
RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
  SELECT CASE
    WHEN _global_role = 'admin'
      THEN (SELECT count(*)::int FROM public.patients WHERE archived_at IS NULL)
    ELSE (
      SELECT count(*)::int FROM public.patients p
       WHERE p.archived_at IS NULL
         AND _assignment_type IS NOT NULL
         AND (
           (_assignment_entity_id IS NOT NULL AND (
                (_assignment_type = 'clinic'  AND _assignment_entity_id = p.clinic_id)
             OR (_assignment_type = 'lab'     AND _assignment_entity_id = p.lab_id)
             OR (_assignment_type = 'company' AND _assignment_entity_id = p.company_id)
             OR (_assignment_type = 'doctor'  AND _assignment_entity_id = p.doctor_id)
           ))
           OR (_assignment_type = 'patient' AND _assignment_value = p.id::text)
           OR (public.identity_name_fallback_enabled() AND (
                (_assignment_type = 'clinic'  AND _assignment_value = p.clinic_name)
             OR (_assignment_type = 'lab'     AND _assignment_value = p.lab_name)
             OR (_assignment_type = 'company' AND _assignment_value = p.company_name)
             OR (_assignment_type = 'doctor'  AND _assignment_value = p.doctor_name)
           ))
         )
    )
  END
$$;

-- Post-write truth: what the person can ACTUALLY see.
CREATE OR REPLACE FUNCTION public.effective_project_count(_user uuid)
RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
  SELECT CASE
    WHEN public.has_role(_user, 'admin')
      THEN (SELECT count(*)::int FROM public.patients WHERE archived_at IS NULL)
    ELSE (SELECT count(*)::int FROM public.patients p
            WHERE p.archived_at IS NULL
              AND public.can_access_patient(_user, p.id))
  END
$$;

-- ── (a) invite: create or resolve, own transaction ────────────

CREATE OR REPLACE FUNCTION public.provision_invite(
  _org uuid,
  _email text,
  _display_name text DEFAULT NULL,
  _global_role text DEFAULT 'user',
  _org_role text DEFAULT 'member',
  _assignment_type text DEFAULT NULL,
  _assignment_value text DEFAULT NULL,
  _assignment_entity_id uuid DEFAULT NULL
)
RETURNS public.member_invites
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE
  v_caller uuid := auth.uid();
  v_existing public.member_invites;
  v_status text := 'pending';
  v_preview int;
BEGIN
  IF NOT public.can_invite_to_org(v_caller, _org) THEN
    RAISE EXCEPTION 'Not permitted to invite people into this organisation';
  END IF;

  IF _org_role NOT IN ('owner','admin','member','viewer') THEN
    RAISE EXCEPTION 'Unknown organisation role: %', _org_role;
  END IF;

  -- Elevated invitations need platform-admin approval.
  IF _org_role IN ('owner','admin') OR _global_role = 'admin' THEN
    IF NOT public.has_role(v_caller, 'admin') THEN
      v_status := 'awaiting_approval';
    END IF;
  END IF;

  -- Fail early, before any login is created, when the person would see nothing.
  IF v_status = 'pending' THEN
    v_preview := public.provision_preview_access(_global_role, _assignment_type, _assignment_value, _assignment_entity_id);
    IF COALESCE(v_preview, 0) = 0 THEN
      RAISE EXCEPTION
        'Refusing to provision %: this would grant access to 0 projects. Missing: %',
        _email,
        CASE
          WHEN _assignment_type IS NULL THEN 'no record assignment was given (pick a clinic, lab, company or doctor)'
          WHEN _assignment_entity_id IS NULL THEN format('assignment "%s" = "%s" does not point at a record', _assignment_type, _assignment_value)
          ELSE format('the assigned %s currently has no projects linked to it', _assignment_type)
        END;
    END IF;
  END IF;

  SELECT * INTO v_existing
    FROM public.member_invites
   WHERE org_id = _org AND lower(email) = lower(_email) AND status <> 'cancelled'
   FOR UPDATE;

  IF v_existing.id IS NOT NULL THEN
    IF v_existing.status = 'completed' THEN
      RETURN v_existing;                    -- idempotent: person already exists
    END IF;
    UPDATE public.member_invites
       SET display_name = COALESCE(_display_name, display_name),
           global_role = _global_role,
           org_role = _org_role,
           assignment_type = _assignment_type,
           assignment_value = _assignment_value,
           assignment_entity_id = _assignment_entity_id,
           status = v_status,
           last_error = NULL
     WHERE id = v_existing.id
     RETURNING * INTO v_existing;
    RETURN v_existing;
  END IF;

  INSERT INTO public.member_invites (
    org_id, email, display_name, global_role, org_role,
    assignment_type, assignment_value, assignment_entity_id, status, invited_by
  ) VALUES (
    _org, _email, _display_name, _global_role, _org_role,
    _assignment_type, _assignment_value, _assignment_entity_id, v_status, v_caller
  ) RETURNING * INTO v_existing;

  RETURN v_existing;
END;
$$;

-- record the login id without committing anything else
CREATE OR REPLACE FUNCTION public.provision_attach_auth_user(_invite uuid, _auth_user uuid)
RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE v_org uuid;
BEGIN
  SELECT org_id INTO v_org FROM public.member_invites WHERE id = _invite;
  IF v_org IS NULL THEN RAISE EXCEPTION 'Invite not found'; END IF;
  IF NOT public.can_invite_to_org(auth.uid(), v_org) THEN
    RAISE EXCEPTION 'Not permitted';
  END IF;
  UPDATE public.member_invites SET auth_user_id = _auth_user WHERE id = _invite;
END;
$$;

CREATE OR REPLACE FUNCTION public.provision_record_error(_invite uuid, _error text)
RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE v_org uuid;
BEGIN
  SELECT org_id INTO v_org FROM public.member_invites WHERE id = _invite;
  IF v_org IS NULL THEN RAISE EXCEPTION 'Invite not found'; END IF;
  IF NOT public.can_invite_to_org(auth.uid(), v_org) THEN
    RAISE EXCEPTION 'Not permitted';
  END IF;
  UPDATE public.member_invites SET last_error = left(COALESCE(_error,''), 500) WHERE id = _invite;
END;
$$;

-- ── (c) commit: one transaction, all or nothing ───────────────

CREATE OR REPLACE FUNCTION public.provision_commit(_invite uuid, _auth_user uuid)
RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE
  v_caller uuid := auth.uid();
  v_inv public.member_invites;
  v_effective int;
BEGIN
  SELECT * INTO v_inv FROM public.member_invites WHERE id = _invite FOR UPDATE;
  IF v_inv.id IS NULL THEN RAISE EXCEPTION 'Invite not found'; END IF;

  IF NOT public.can_invite_to_org(v_caller, v_inv.org_id) THEN
    RAISE EXCEPTION 'Not permitted to provision into this organisation';
  END IF;

  IF v_inv.status = 'completed' THEN
    RETURN jsonb_build_object('ok', true, 'idempotent', true,
      'user_id', v_inv.auth_user_id,
      'projects_visible', public.effective_project_count(v_inv.auth_user_id));
  END IF;

  IF v_inv.status = 'awaiting_approval' THEN
    RAISE EXCEPTION 'This invitation grants elevated rights and needs platform-admin approval first';
  END IF;

  IF v_inv.status = 'cancelled' THEN
    RAISE EXCEPTION 'This invitation was cancelled';
  END IF;

  -- profile
  INSERT INTO public.profiles (user_id, display_name, email)
  VALUES (_auth_user, COALESCE(v_inv.display_name, v_inv.email), v_inv.email)
  ON CONFLICT (user_id) DO UPDATE
    SET display_name = COALESCE(EXCLUDED.display_name, public.profiles.display_name),
        email = COALESCE(EXCLUDED.email, public.profiles.email);

  -- global role (exactly one row per person)
  DELETE FROM public.user_roles WHERE user_id = _auth_user;
  INSERT INTO public.user_roles (user_id, role) VALUES (_auth_user, v_inv.global_role);

  -- record assignment
  IF v_inv.assignment_type IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.user_assignments
       WHERE user_id = _auth_user
         AND assignment_type = v_inv.assignment_type
         AND COALESCE(assignment_value,'') = COALESCE(v_inv.assignment_value,'')
         AND COALESCE(assignment_entity_id,'00000000-0000-0000-0000-000000000000')
             = COALESCE(v_inv.assignment_entity_id,'00000000-0000-0000-0000-000000000000')
    ) THEN
      INSERT INTO public.user_assignments (
        user_id, assignment_type, assignment_value, assignment_entity_id, assigned_by, is_primary
      ) VALUES (
        _auth_user, v_inv.assignment_type, COALESCE(v_inv.assignment_value,''),
        v_inv.assignment_entity_id, v_caller, true
      );
    END IF;
  END IF;

  -- organisation membership
  IF NOT EXISTS (
    SELECT 1 FROM public.entity_users
     WHERE user_id = _auth_user AND entity_id = v_inv.org_id
  ) THEN
    INSERT INTO public.entity_users (entity_id, user_id, role, is_primary)
    VALUES (v_inv.org_id, _auth_user, v_inv.org_role, false);
  END IF;

  -- THE RULE: never leave someone in an empty app.
  v_effective := public.effective_project_count(_auth_user);
  IF v_effective = 0 THEN
    RAISE EXCEPTION
      'Refusing to complete provisioning for %: effective project access is 0 after linking. Nothing was saved.',
      v_inv.email;
  END IF;

  UPDATE public.member_invites
     SET status = 'completed', auth_user_id = _auth_user,
         completed_at = now(), last_error = NULL
   WHERE id = _invite;

  RETURN jsonb_build_object('ok', true, 'idempotent', false,
    'user_id', _auth_user, 'invite_id', _invite, 'projects_visible', v_effective);
END;
$$;

-- ── approval / cancellation ──────────────────────────────────

CREATE OR REPLACE FUNCTION public.provision_approve_invite(_invite uuid)
RETURNS public.member_invites
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE v_inv public.member_invites;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Only a platform admin can approve elevated invitations';
  END IF;
  UPDATE public.member_invites
     SET status = 'pending', approved_by = auth.uid()
   WHERE id = _invite AND status = 'awaiting_approval'
   RETURNING * INTO v_inv;
  IF v_inv.id IS NULL THEN RAISE EXCEPTION 'No invitation awaiting approval with that id'; END IF;
  RETURN v_inv;
END;
$$;

CREATE OR REPLACE FUNCTION public.provision_cancel_invite(_invite uuid)
RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE v_inv public.member_invites;
BEGIN
  SELECT * INTO v_inv FROM public.member_invites WHERE id = _invite FOR UPDATE;
  IF v_inv.id IS NULL THEN RAISE EXCEPTION 'Invite not found'; END IF;
  IF NOT public.can_invite_to_org(auth.uid(), v_inv.org_id) THEN
    RAISE EXCEPTION 'Not permitted';
  END IF;
  IF v_inv.status = 'completed' THEN
    RAISE EXCEPTION 'Cannot cancel a completed invitation';
  END IF;
  IF v_inv.auth_user_id IS NOT NULL THEN
    RAISE EXCEPTION 'This invitation already has a login attached — finish provisioning instead of cancelling';
  END IF;
  UPDATE public.member_invites SET status = 'cancelled' WHERE id = _invite;
END;
$$;

-- ── reconciler / backfill surface (read-only) ─────────────────

CREATE OR REPLACE FUNCTION public.provision_reconcile_overview(_org uuid, _stale_minutes integer DEFAULT 15)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE v_out jsonb;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'admin only';
  END IF;

  SELECT jsonb_build_object(
    'stale_invites', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'invite_id', i.id, 'email', i.email, 'display_name', i.display_name,
        'status', i.status, 'org_role', i.org_role, 'global_role', i.global_role,
        'auth_user_id', i.auth_user_id, 'created_at', i.created_at,
        'last_error', i.last_error,
        'has_membership', EXISTS (SELECT 1 FROM public.entity_users eu
                                   WHERE eu.user_id = i.auth_user_id AND eu.entity_id = i.org_id),
        'remedy', CASE
          WHEN i.status = 'awaiting_approval' THEN 'approve'
          WHEN i.auth_user_id IS NOT NULL THEN 'finish'
          ELSE 'cancel' END
      ) ORDER BY i.created_at)
      FROM public.member_invites i
      WHERE i.org_id = _org
        AND i.status IN ('pending','awaiting_approval')
        AND i.created_at < now() - make_interval(mins => _stale_minutes)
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

REVOKE ALL ON FUNCTION public.provision_invite(uuid,text,text,text,text,text,text,uuid) FROM anon;
REVOKE ALL ON FUNCTION public.provision_commit(uuid,uuid) FROM anon;
REVOKE ALL ON FUNCTION public.provision_reconcile_overview(uuid,integer) FROM anon;
REVOKE ALL ON FUNCTION public.provision_cancel_invite(uuid) FROM anon;
REVOKE ALL ON FUNCTION public.provision_approve_invite(uuid) FROM anon;
REVOKE ALL ON FUNCTION public.provision_attach_auth_user(uuid,uuid) FROM anon;
REVOKE ALL ON FUNCTION public.provision_record_error(uuid,text) FROM anon;
REVOKE ALL ON FUNCTION public.provision_preview_access(text,text,text,uuid) FROM anon;
REVOKE ALL ON FUNCTION public.effective_project_count(uuid) FROM anon;
REVOKE ALL ON FUNCTION public.org_role_of(uuid,uuid) FROM anon;
REVOKE ALL ON FUNCTION public.can_invite_to_org(uuid,uuid) FROM anon;