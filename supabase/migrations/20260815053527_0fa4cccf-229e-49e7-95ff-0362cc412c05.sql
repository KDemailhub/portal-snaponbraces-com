-- 1. The organisation itself, mirroring public.create_organisation()
INSERT INTO public.organisations (name, slug, kind, is_default)
VALUES ('Pan Dental Surgery', 'pan-dental-surgery', 'lab', false)
ON CONFLICT DO NOTHING;

INSERT INTO public.org_modules (org_id, module, enabled)
SELECT o.id, d.module, d.enabled
  FROM public.organisations o,
       public.org_default_modules('lab') AS d(module, enabled)
 WHERE o.slug = 'pan-dental-surgery'
ON CONFLICT (org_id, module) DO UPDATE SET enabled = EXCLUDED.enabled;

-- 2. Direct organisation membership: owner. Their entity-level 'member' row stays.
INSERT INTO public.entity_users (org_id, user_id, role, is_primary)
SELECT o.id, 'a0d15143-ef70-476e-984b-c7292c3b5b50'::uuid, 'owner', true
  FROM public.organisations o
 WHERE o.slug = 'pan-dental-surgery'
ON CONFLICT DO NOTHING;

-- 3. File the lab record under its own organisation.
UPDATE public.settings_entities se
   SET org_id = (SELECT id FROM public.organisations WHERE slug = 'pan-dental-surgery'),
       updated_at = now()
 WHERE se.id = '5a459679-8da4-4a66-8176-2f616b148486';

-- 4. Removal authority: membership only. Never delete assignments or history.
CREATE OR REPLACE FUNCTION public.org_remove_member(_org uuid, _user uuid, _reason text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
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

  -- Recorded for the audit trail only; assignments are deliberately PRESERVED.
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

  INSERT INTO public.audit_logs (user_id, action, table_name, record_id, new_values)
  VALUES (v_caller, 'org_member_removed', 'entity_users', _user,
          jsonb_build_object('org_id', _org, 'target_role', v_target_role,
                             'reason', _reason,
                             'memberships', v_memberships,
                             'assignments_preserved', v_assignments));

  RETURN jsonb_build_object('ok', true, 'idempotent', false,
    'target_role', v_target_role,
    'memberships_removed', jsonb_array_length(v_memberships),
    'assignments_removed', 0,
    'assignments_preserved', jsonb_array_length(v_assignments),
    'projects_visible', public.effective_project_count(_user));
END;
$$;