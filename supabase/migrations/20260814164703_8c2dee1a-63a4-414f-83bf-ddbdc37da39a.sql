
-- 1. Membership can be held directly against an organisation ---------------
ALTER TABLE public.entity_users ALTER COLUMN entity_id DROP NOT NULL;
ALTER TABLE public.entity_users ADD COLUMN IF NOT EXISTS org_id uuid REFERENCES public.organisations(id) ON DELETE CASCADE;

ALTER TABLE public.entity_users DROP CONSTRAINT IF EXISTS entity_users_target_chk;
ALTER TABLE public.entity_users ADD CONSTRAINT entity_users_target_chk
  CHECK (entity_id IS NOT NULL OR org_id IS NOT NULL);

CREATE UNIQUE INDEX IF NOT EXISTS entity_users_org_user_uidx
  ON public.entity_users (org_id, user_id) WHERE org_id IS NOT NULL;

-- 2. Reversible log of the org-role correction ------------------------------
CREATE TABLE IF NOT EXISTS public.org_role_backfill (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  membership_id uuid NOT NULL,
  user_id uuid,
  entity_id uuid,
  old_role text,
  new_role text,
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.org_role_backfill TO authenticated;
GRANT ALL ON public.org_role_backfill TO service_role;
ALTER TABLE public.org_role_backfill ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "admins read org role backfill" ON public.org_role_backfill;
CREATE POLICY "admins read org role backfill" ON public.org_role_backfill
  FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'));

-- 3. Demote entity-level 'owner' rows to 'member' ---------------------------
WITH demoted AS (
  UPDATE public.entity_users eu
     SET role = 'member', updated_at = now()
   WHERE eu.org_id IS NULL
     AND eu.entity_id IS NOT NULL
     AND eu.role = 'owner'
  RETURNING eu.id, eu.user_id, eu.entity_id
)
INSERT INTO public.org_role_backfill (membership_id, user_id, entity_id, old_role, new_role, note)
SELECT id, user_id, entity_id, 'owner', 'member',
       'step8: entity-level membership was resolving to organisation owner'
  FROM demoted;

-- 4. Explicit organisation-owner rows for platform admins -------------------
INSERT INTO public.entity_users (org_id, user_id, role, is_primary)
SELECT o.id, ur.user_id, 'owner', true
  FROM public.organisations o
  CROSS JOIN public.user_roles ur
 WHERE o.is_default AND ur.role = 'admin'
ON CONFLICT DO NOTHING;

-- 5. org_role_of: only a direct organisation membership confers owner/admin --
CREATE OR REPLACE FUNCTION public.org_role_of(_user uuid, _org uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH direct AS (
    SELECT eu.role
      FROM public.entity_users eu
     WHERE eu.user_id = _user AND eu.org_id = _org AND eu.role IS NOT NULL
     ORDER BY CASE eu.role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 WHEN 'manager' THEN 2
                           WHEN 'member' THEN 3 ELSE 4 END
     LIMIT 1
  ), derived AS (
    -- Membership of a clinic/lab/doctor record inside the organisation never
    -- confers organisation-level authority; it is capped at 'member'.
    SELECT CASE WHEN eu.role = 'viewer' THEN 'viewer' ELSE 'member' END AS role
      FROM public.entity_users eu
      JOIN public.settings_entities se ON se.id = eu.entity_id
     WHERE eu.user_id = _user AND se.org_id = _org AND eu.role IS NOT NULL
     ORDER BY CASE WHEN eu.role = 'viewer' THEN 1 ELSE 0 END
     LIMIT 1
  )
  SELECT role FROM direct
  UNION ALL
  SELECT role FROM derived WHERE NOT EXISTS (SELECT 1 FROM direct)
  LIMIT 1
$$;
REVOKE EXECUTE ON FUNCTION public.org_role_of(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.org_role_of(uuid, uuid) TO authenticated, service_role;

-- 6. user_org_ids must see direct organisation memberships ------------------
CREATE OR REPLACE FUNCTION public.user_org_ids(_user uuid)
RETURNS uuid[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(array_agg(DISTINCT o), '{}'::uuid[])
  FROM (
    SELECT eu.org_id AS o FROM public.entity_users eu WHERE eu.user_id = _user AND eu.org_id IS NOT NULL
    UNION
    SELECT eu.entity_id AS o
      FROM public.entity_users eu
      JOIN public.organisations org ON org.id = eu.entity_id
     WHERE eu.user_id = _user
    UNION
    SELECT se.org_id AS o
      FROM public.entity_users eu
      JOIN public.settings_entities se ON se.id = eu.entity_id
     WHERE eu.user_id = _user AND se.org_id IS NOT NULL
  ) s
  WHERE o IS NOT NULL
$$;
REVOKE EXECUTE ON FUNCTION public.user_org_ids(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.user_org_ids(uuid) TO authenticated, service_role;

-- 7. Create an organisation (platform admin only) ---------------------------
CREATE OR REPLACE FUNCTION public.create_organisation(
  _name text,
  _kind text,
  _owner_user_id uuid DEFAULT NULL,
  _slug text DEFAULT NULL
)
RETURNS public.organisations
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller uuid := auth.uid();
  v_org public.organisations;
  v_slug text;
BEGIN
  IF v_caller IS NULL OR public.has_role(v_caller, 'admin') IS NOT TRUE THEN
    RAISE EXCEPTION 'Only a platform administrator can create an organisation';
  END IF;

  IF _name IS NULL OR btrim(_name) = '' THEN
    RAISE EXCEPTION 'Organisation name is required';
  END IF;

  IF _kind NOT IN ('clinic','lab','clinic_lab','platform') THEN
    RAISE EXCEPTION 'Unknown organisation kind: %', _kind;
  END IF;

  v_slug := COALESCE(NULLIF(btrim(_slug), ''), public._slugify(_name));

  IF EXISTS (SELECT 1 FROM public.organisations WHERE lower(name) = lower(btrim(_name))) THEN
    RAISE EXCEPTION 'An organisation named "%" already exists', btrim(_name);
  END IF;

  INSERT INTO public.organisations (name, slug, kind, is_default)
  VALUES (btrim(_name), v_slug, _kind, false)
  RETURNING * INTO v_org;

  -- Explicit module rows. A new organisation never inherits the default
  -- organisation's set; a clinic_lab gets the union of clinic and lab.
  INSERT INTO public.org_modules (org_id, module, enabled)
  SELECT v_org.id, d.module, bool_or(d.enabled)
    FROM (
      SELECT * FROM public.org_default_modules(CASE WHEN _kind = 'clinic_lab' THEN 'clinic' ELSE _kind END)
      UNION ALL
      SELECT * FROM public.org_default_modules(CASE WHEN _kind = 'clinic_lab' THEN 'lab' ELSE _kind END)
    ) AS d(module, enabled)
   GROUP BY d.module
  ON CONFLICT (org_id, module) DO UPDATE SET enabled = EXCLUDED.enabled;

  IF _owner_user_id IS NOT NULL THEN
    INSERT INTO public.entity_users (org_id, user_id, role, is_primary)
    VALUES (v_org.id, _owner_user_id, 'owner', true)
    ON CONFLICT DO NOTHING;
  END IF;

  PERFORM public.emit_event('organisation.created', 'organisation', v_org.id, NULL,
    jsonb_build_object('name', v_org.name, 'kind', v_org.kind, 'owner_user_id', _owner_user_id), v_caller);

  RETURN v_org;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.create_organisation(text, text, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_organisation(text, text, uuid, text) TO authenticated, service_role;

-- 8. Reversal of the org-role correction ------------------------------------
CREATE OR REPLACE FUNCTION public.revert_org_role_backfill()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count integer := 0;
BEGIN
  IF public.has_role(auth.uid(), 'admin') IS NOT TRUE THEN
    RAISE EXCEPTION 'Only a platform administrator can revert this backfill';
  END IF;
  WITH reverted AS (
    UPDATE public.entity_users eu
       SET role = b.old_role, updated_at = now()
      FROM public.org_role_backfill b
     WHERE eu.id = b.membership_id AND eu.role = b.new_role
    RETURNING eu.id
  )
  SELECT count(*) INTO v_count FROM reverted;
  DELETE FROM public.org_role_backfill;
  RETURN v_count;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.revert_org_role_backfill() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.revert_org_role_backfill() TO authenticated, service_role;
