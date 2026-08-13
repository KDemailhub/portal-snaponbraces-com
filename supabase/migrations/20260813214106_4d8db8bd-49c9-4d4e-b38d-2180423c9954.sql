CREATE OR REPLACE FUNCTION public.can_invite_to_org(_user uuid, _org uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
  SELECT COALESCE(
    public.has_role(_user, 'admin')
      OR COALESCE(public.org_role_of(_user, _org), '') IN ('owner','admin'),
    false)
$$;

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
  IF v_caller IS NULL OR public.can_invite_to_org(v_caller, _org) IS NOT TRUE THEN
    RAISE EXCEPTION 'Not permitted to invite people into this organisation';
  END IF;

  IF _org_role NOT IN ('owner','admin','member','viewer') THEN
    RAISE EXCEPTION 'Unknown organisation role: %', _org_role;
  END IF;

  IF _org_role IN ('owner','admin') OR _global_role = 'admin' THEN
    IF public.has_role(v_caller, 'admin') IS NOT TRUE THEN
      v_status := 'awaiting_approval';
    END IF;
  END IF;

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
      RETURN v_existing;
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

  IF v_caller IS NULL OR public.can_invite_to_org(v_caller, v_inv.org_id) IS NOT TRUE THEN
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

  INSERT INTO public.profiles (user_id, display_name, email)
  VALUES (_auth_user, COALESCE(v_inv.display_name, v_inv.email), v_inv.email)
  ON CONFLICT (user_id) DO UPDATE
    SET display_name = COALESCE(EXCLUDED.display_name, public.profiles.display_name),
        email = COALESCE(EXCLUDED.email, public.profiles.email);

  DELETE FROM public.user_roles WHERE user_id = _auth_user;
  INSERT INTO public.user_roles (user_id, role) VALUES (_auth_user, v_inv.global_role);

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

  IF NOT EXISTS (
    SELECT 1 FROM public.entity_users
     WHERE user_id = _auth_user AND entity_id = v_inv.org_id
  ) THEN
    INSERT INTO public.entity_users (entity_id, user_id, role, is_primary)
    VALUES (v_inv.org_id, _auth_user, v_inv.org_role, false);
  END IF;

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