-- 1. Reversible membership removal
ALTER TABLE public.entity_users
  ADD COLUMN IF NOT EXISTS removed_at timestamptz,
  ADD COLUMN IF NOT EXISTS removed_by uuid;

CREATE OR REPLACE FUNCTION public.org_role_of(_user uuid, _org uuid)
RETURNS text
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  WITH direct AS (
    SELECT eu.role
      FROM public.entity_users eu
     WHERE eu.user_id = _user AND eu.org_id = _org
       AND eu.role IS NOT NULL AND eu.removed_at IS NULL
     ORDER BY CASE eu.role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 WHEN 'manager' THEN 2
                           WHEN 'member' THEN 3 ELSE 4 END
     LIMIT 1
  ), derived AS (
    SELECT CASE WHEN eu.role = 'viewer' THEN 'viewer' ELSE 'member' END AS role
      FROM public.entity_users eu
      JOIN public.settings_entities se ON se.id = eu.entity_id
     WHERE eu.user_id = _user AND se.org_id = _org
       AND eu.role IS NOT NULL AND eu.removed_at IS NULL
     ORDER BY CASE WHEN eu.role = 'viewer' THEN 1 ELSE 0 END
     LIMIT 1
  )
  SELECT role FROM direct
  UNION ALL
  SELECT role FROM derived WHERE NOT EXISTS (SELECT 1 FROM direct)
  LIMIT 1
$$;

CREATE OR REPLACE FUNCTION public.user_org_ids(_user uuid)
RETURNS uuid[]
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT COALESCE(array_agg(DISTINCT o), '{}'::uuid[])
  FROM (
    SELECT eu.org_id AS o FROM public.entity_users eu
     WHERE eu.user_id = _user AND eu.org_id IS NOT NULL AND eu.removed_at IS NULL
    UNION
    SELECT eu.entity_id AS o
      FROM public.entity_users eu
      JOIN public.organisations org ON org.id = eu.entity_id
     WHERE eu.user_id = _user AND eu.removed_at IS NULL
    UNION
    SELECT se.org_id AS o
      FROM public.entity_users eu
      JOIN public.settings_entities se ON se.id = eu.entity_id
     WHERE eu.user_id = _user AND se.org_id IS NOT NULL AND eu.removed_at IS NULL
  ) s
  WHERE o IS NOT NULL
$$;

CREATE OR REPLACE FUNCTION public.my_entity_ids()
RETURNS SETOF uuid
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT eu.entity_id FROM public.entity_users eu
   WHERE eu.user_id = auth.uid() AND eu.removed_at IS NULL AND eu.entity_id IS NOT NULL
$$;

-- 2. Org owner/admin/manager can read assignments inside their own organisation
DROP POLICY IF EXISTS "Org leads read org assignments" ON public.user_assignments;
CREATE POLICY "Org leads read org assignments"
ON public.user_assignments
FOR SELECT
TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.settings_entities se
     WHERE se.id = public.user_assignments.assignment_entity_id
       AND COALESCE(public.org_role_of(auth.uid(), se.org_id), '') IN ('owner','admin','manager')
  )
);

-- 3. Membership removal, scoped by TARGET role
CREATE OR REPLACE FUNCTION public.org_remove_member(_org uuid, _user uuid, _reason text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_caller uuid := auth.uid();
  v_is_platform boolean := public.has_role(auth.uid(), 'admin');
  v_caller_role text := COALESCE(public.org_role_of(auth.uid(), _org), '');
  v_target_role text := COALESCE(public.org_role_of(_user, _org), '');
  v_owners int;
  v_memberships jsonb;
  v_assignments jsonb;
BEGIN
  IF v_caller IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;
  IF NOT v_is_platform AND v_caller_role NOT IN ('owner','admin') THEN
    RAISE EXCEPTION 'Only an organisation owner or admin can remove people';
  END IF;
  IF v_target_role = '' THEN
    RETURN jsonb_build_object('ok', true, 'idempotent', true, 'removed', 0);
  END IF;
  IF NOT v_is_platform AND v_target_role IN ('owner','admin') THEN
    RAISE EXCEPTION 'Removing an owner or admin requires a platform administrator';
  END IF;
  IF v_target_role = 'owner' THEN
    SELECT count(*) INTO v_owners
      FROM public.entity_users eu
     WHERE eu.org_id = _org AND eu.role = 'owner' AND eu.removed_at IS NULL;
    IF v_owners <= 1 THEN
      RAISE EXCEPTION 'This is the only owner of the organisation; appoint another owner first';
    END IF;
  END IF;

  SELECT COALESCE(jsonb_agg(to_jsonb(eu)), '[]'::jsonb) INTO v_memberships
    FROM public.entity_users eu
   WHERE eu.user_id = _user AND eu.removed_at IS NULL
     AND (eu.org_id = _org
          OR eu.entity_id = _org
          OR EXISTS (SELECT 1 FROM public.settings_entities se
                      WHERE se.id = eu.entity_id AND se.org_id = _org));

  SELECT COALESCE(jsonb_agg(to_jsonb(ua)), '[]'::jsonb) INTO v_assignments
    FROM public.user_assignments ua
   WHERE ua.user_id = _user
     AND EXISTS (SELECT 1 FROM public.settings_entities se
                  WHERE se.id = ua.assignment_entity_id AND se.org_id = _org);

  UPDATE public.entity_users eu
     SET removed_at = now(), removed_by = v_caller, updated_at = now()
   WHERE eu.user_id = _user AND eu.removed_at IS NULL
     AND (eu.org_id = _org
          OR eu.entity_id = _org
          OR EXISTS (SELECT 1 FROM public.settings_entities se
                      WHERE se.id = eu.entity_id AND se.org_id = _org));

  DELETE FROM public.user_assignments ua
   WHERE ua.user_id = _user
     AND EXISTS (SELECT 1 FROM public.settings_entities se
                  WHERE se.id = ua.assignment_entity_id AND se.org_id = _org);

  INSERT INTO public.audit_logs (user_id, action, table_name, record_id, new_values)
  VALUES (v_caller, 'org_member_removed', 'entity_users', _user,
          jsonb_build_object('org_id', _org, 'target_role', v_target_role,
                             'reason', _reason,
                             'memberships', v_memberships,
                             'assignments', v_assignments));

  RETURN jsonb_build_object('ok', true, 'idempotent', false,
    'target_role', v_target_role,
    'memberships_removed', jsonb_array_length(v_memberships),
    'assignments_removed', jsonb_array_length(v_assignments),
    'projects_visible', public.effective_project_count(_user));
END;
$$;

-- 4. Single-assignment revocation with the Zero-Access guard
CREATE OR REPLACE FUNCTION public.org_revoke_assignment(_assignment uuid, _reason text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_caller uuid := auth.uid();
  v_is_platform boolean := public.has_role(auth.uid(), 'admin');
  v_a public.user_assignments;
  v_org uuid;
  v_remaining int;
BEGIN
  IF v_caller IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;
  SELECT * INTO v_a FROM public.user_assignments WHERE id = _assignment;
  IF v_a.id IS NULL THEN
    RETURN jsonb_build_object('ok', true, 'idempotent', true);
  END IF;

  SELECT se.org_id INTO v_org FROM public.settings_entities se WHERE se.id = v_a.assignment_entity_id;
  IF NOT v_is_platform AND COALESCE(public.org_role_of(v_caller, v_org), '') NOT IN ('owner','admin') THEN
    RAISE EXCEPTION 'Only an organisation owner or admin can revoke assignments in this organisation';
  END IF;

  SELECT count(*) INTO v_remaining
    FROM public.user_assignments ua
   WHERE ua.user_id = v_a.user_id AND ua.id <> _assignment;
  IF v_remaining = 0 THEN
    RAISE EXCEPTION 'Refusing to revoke the last assignment: it would leave this person able to see 0 projects. Remove them from the organisation instead.';
  END IF;

  INSERT INTO public.audit_logs (user_id, action, table_name, record_id, new_values)
  VALUES (v_caller, 'org_assignment_revoked', 'user_assignments', v_a.user_id,
          jsonb_build_object('org_id', v_org, 'reason', _reason, 'assignment', to_jsonb(v_a)));

  DELETE FROM public.user_assignments WHERE id = _assignment;

  RETURN jsonb_build_object('ok', true, 'idempotent', false,
    'projects_visible', public.effective_project_count(v_a.user_id));
END;
$$;

REVOKE ALL ON FUNCTION public.org_remove_member(uuid, uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.org_revoke_assignment(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.org_remove_member(uuid, uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.org_revoke_assignment(uuid, text) TO authenticated;

-- 5. Re-inviting a removed person reactivates the membership
CREATE OR REPLACE FUNCTION public.provision_commit(_invite uuid, _auth_user uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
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

  v_membership_entity := NULL;

  IF v_inv.assignment_entity_id IS NOT NULL THEN
    SELECT se.id INTO v_membership_entity
      FROM public.settings_entities se
     WHERE se.id = v_inv.assignment_entity_id
       AND se.org_id = v_inv.org_id
       AND se.is_deleted = false;
  END IF;

  IF v_membership_entity IS NULL AND COALESCE(v_inv.assignment_value,'') <> '' THEN
    SELECT se.id INTO v_membership_entity
      FROM public.settings_entities se
     WHERE se.org_id = v_inv.org_id
       AND se.is_deleted = false
       AND public._normalise_entity_name(se.entity_name) = public._normalise_entity_name(v_inv.assignment_value)
     ORDER BY se.id
     LIMIT 1;
  END IF;

  IF v_membership_entity IS NULL THEN
    SELECT se.id INTO v_membership_entity
      FROM public.settings_entities se
     WHERE se.org_id = v_inv.org_id
       AND se.is_deleted = false
       AND se.is_tenant = true
     ORDER BY se.id
     LIMIT 1;
  END IF;

  IF v_membership_entity IS NULL THEN
    RAISE EXCEPTION 'Cannot record organisation membership: this organisation has no directory entity to attach the person to';
  END IF;

  INSERT INTO public.entity_users (entity_id, user_id, role, is_primary)
  VALUES (v_membership_entity, _auth_user, v_inv.org_role, false)
  ON CONFLICT (entity_id, user_id) DO UPDATE
    SET role = COALESCE(EXCLUDED.role, public.entity_users.role),
        removed_at = NULL,
        removed_by = NULL,
        updated_at = now();

  v_effective := public.effective_project_count(_auth_user);
  IF v_effective = 0 THEN
    RAISE EXCEPTION 'Refusing to complete provisioning for %: it would grant access to 0 projects', v_inv.email;
  END IF;

  UPDATE public.member_invites
     SET status = 'completed',
         auth_user_id = _auth_user,
         completed_at = now(),
         last_error = NULL
   WHERE id = _invite;

  RETURN jsonb_build_object('ok', true, 'idempotent', false,
    'user_id', _auth_user,
    'membership_entity_id', v_membership_entity,
    'projects_visible', v_effective);
END;
$function$;