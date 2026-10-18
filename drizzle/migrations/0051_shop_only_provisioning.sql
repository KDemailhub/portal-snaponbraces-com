CREATE OR REPLACE FUNCTION public.org_has_non_project_access(_org uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT EXISTS (SELECT 1 FROM public.org_modules m WHERE m.org_id = _org AND m.module = 'storefront' AND m.enabled IS TRUE)
$$;
REVOKE ALL ON FUNCTION public.org_has_non_project_access(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.org_has_non_project_access(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.provision_invite(_org uuid, _email text, _display_name text DEFAULT NULL::text, _global_role text DEFAULT 'user'::text, _org_role text DEFAULT 'member'::text, _assignment_type text DEFAULT NULL::text, _assignment_value text DEFAULT NULL::text, _assignment_entity_id uuid DEFAULT NULL::uuid)
 RETURNS member_invites LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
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
  IF v_status = 'pending' AND public.org_has_non_project_access(_org) IS NOT TRUE THEN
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
  SELECT * INTO v_existing FROM public.member_invites
   WHERE org_id = _org AND lower(email) = lower(_email) AND status <> 'cancelled' FOR UPDATE;
  IF v_existing.id IS NOT NULL THEN
    IF v_existing.status = 'completed' THEN RETURN v_existing; END IF;
    UPDATE public.member_invites
       SET display_name = COALESCE(_display_name, display_name), global_role = _global_role, org_role = _org_role,
           assignment_type = _assignment_type, assignment_value = _assignment_value,
           assignment_entity_id = _assignment_entity_id, status = v_status, last_error = NULL
     WHERE id = v_existing.id RETURNING * INTO v_existing;
    RETURN v_existing;
  END IF;
  INSERT INTO public.member_invites (org_id, email, display_name, global_role, org_role,
    assignment_type, assignment_value, assignment_entity_id, status, invited_by)
  VALUES (_org, _email, _display_name, _global_role, _org_role,
    _assignment_type, _assignment_value, _assignment_entity_id, v_status, v_caller)
  RETURNING * INTO v_existing;
  RETURN v_existing;
END;
$function$;

CREATE OR REPLACE FUNCTION public.provision_commit(_invite uuid, _auth_user uuid)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE
  v_caller uuid := auth.uid();
  v_inv public.member_invites;
  v_effective int;
  v_membership_entity uuid;
BEGIN
  SELECT * INTO v_inv FROM public.member_invites WHERE id = _invite FOR UPDATE;
  IF v_inv.id IS NULL THEN RAISE EXCEPTION 'Invite not found'; END IF;
  IF v_caller IS NULL OR public.can_invite_to_org(v_caller, v_inv.org_id) IS NOT TRUE THEN
    RAISE EXCEPTION 'Not permitted to provision into this organisation';
  END IF;
  IF v_inv.status = 'completed' THEN
    RETURN jsonb_build_object('ok', true, 'idempotent', true, 'user_id', v_inv.auth_user_id,
      'projects_visible', public.effective_project_count(v_inv.auth_user_id));
  END IF;
  IF v_inv.status = 'awaiting_approval' THEN
    RAISE EXCEPTION 'This invitation grants elevated rights and needs platform-admin approval first';
  END IF;
  IF v_inv.status = 'cancelled' THEN RAISE EXCEPTION 'This invitation was cancelled'; END IF;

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
       WHERE user_id = _auth_user AND assignment_type = v_inv.assignment_type
         AND COALESCE(assignment_value,'') = COALESCE(v_inv.assignment_value,'')
         AND COALESCE(assignment_entity_id,'00000000-0000-0000-0000-000000000000')
             = COALESCE(v_inv.assignment_entity_id,'00000000-0000-0000-0000-000000000000')
    ) THEN
      INSERT INTO public.user_assignments (user_id, assignment_type, assignment_value, assignment_entity_id, assigned_by, is_primary)
      VALUES (_auth_user, v_inv.assignment_type, COALESCE(v_inv.assignment_value,''), v_inv.assignment_entity_id, v_caller, true);
    END IF;
  END IF;

  v_membership_entity := NULL;
  IF v_inv.assignment_entity_id IS NOT NULL THEN
    SELECT se.id INTO v_membership_entity FROM public.settings_entities se
     WHERE se.id = v_inv.assignment_entity_id AND se.org_id = v_inv.org_id AND se.is_deleted = false;
  END IF;
  IF v_membership_entity IS NULL AND COALESCE(v_inv.assignment_value,'') <> '' THEN
    SELECT se.id INTO v_membership_entity FROM public.settings_entities se
     WHERE se.org_id = v_inv.org_id AND se.is_deleted = false
       AND public._normalise_entity_name(se.entity_name) = public._normalise_entity_name(v_inv.assignment_value)
     ORDER BY se.id LIMIT 1;
  END IF;
  IF v_membership_entity IS NULL THEN
    SELECT se.id INTO v_membership_entity FROM public.settings_entities se
     WHERE se.org_id = v_inv.org_id AND se.is_deleted = false AND se.is_tenant = true
     ORDER BY se.id LIMIT 1;
  END IF;
  IF v_membership_entity IS NULL THEN
    RAISE EXCEPTION 'Cannot record organisation membership: this organisation has no directory entity to attach the person to';
  END IF;

  INSERT INTO public.entity_users (entity_id, user_id, role, is_primary)
  VALUES (v_membership_entity, _auth_user, v_inv.org_role, false)
  ON CONFLICT (entity_id, user_id) DO UPDATE
    SET role = COALESCE(EXCLUDED.role, public.entity_users.role), removed_at = NULL, removed_by = NULL, updated_at = now();

  IF NOT EXISTS (SELECT 1 FROM public.entity_users
                  WHERE org_id = v_inv.org_id AND user_id = _auth_user AND removed_at IS NULL) THEN
    UPDATE public.entity_users SET removed_at = NULL, removed_by = NULL, role = v_inv.org_role, updated_at = now()
     WHERE org_id = v_inv.org_id AND user_id = _auth_user;
    IF NOT FOUND THEN
      INSERT INTO public.entity_users (org_id, user_id, role, is_primary)
      VALUES (v_inv.org_id, _auth_user, v_inv.org_role, v_inv.org_role = 'owner');
    END IF;
  END IF;

  v_effective := public.effective_project_count(_auth_user);
  IF v_effective = 0 AND public.org_has_non_project_access(v_inv.org_id) IS NOT TRUE THEN
    RAISE EXCEPTION 'Refusing to complete provisioning for %: it would grant access to 0 projects', v_inv.email;
  END IF;

  UPDATE public.member_invites
     SET status = 'completed', auth_user_id = _auth_user, completed_at = now(), last_error = NULL
   WHERE id = _invite;

  RETURN jsonb_build_object('ok', true, 'idempotent', false, 'user_id', _auth_user,
    'membership_entity_id', v_membership_entity, 'projects_visible', v_effective);
END;
$function$;