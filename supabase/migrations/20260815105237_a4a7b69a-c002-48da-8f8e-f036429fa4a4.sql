-- ============ 1. SCHEMA ============
ALTER TABLE public.circles
  ADD COLUMN IF NOT EXISTS source_entity_id uuid REFERENCES public.settings_entities(id) ON DELETE SET NULL;

CREATE UNIQUE INDEX IF NOT EXISTS circles_source_entity_live_uq
  ON public.circles(source_entity_id)
  WHERE source_entity_id IS NOT NULL AND is_deleted = false;

CREATE TABLE IF NOT EXISTS public.entity_circle_optout (
  entity_id  uuid PRIMARY KEY REFERENCES public.settings_entities(id) ON DELETE CASCADE,
  reason     text,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT ON public.entity_circle_optout TO authenticated;
GRANT ALL ON public.entity_circle_optout TO service_role;
ALTER TABLE public.entity_circle_optout ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS entity_circle_optout_read ON public.entity_circle_optout;
CREATE POLICY entity_circle_optout_read ON public.entity_circle_optout
  FOR SELECT TO authenticated
  USING (
    COALESCE(public.has_role(auth.uid(), 'admin'), false)
    OR EXISTS (
      SELECT 1 FROM public.settings_entities se
      WHERE se.id = entity_circle_optout.entity_id
        AND COALESCE(public.org_lead_of(auth.uid(), se.org_id), false)
    )
  );

-- ============ 2. NEW RECORDS INHERIT AN ORGANISATION ============
-- Without an org_id a record can never own a Circle, and the create paths in
-- Settings / InlineEntityCreate never set one. Default it here so every path
-- benefits, rather than patching each screen.
CREATE OR REPLACE FUNCTION public.settings_entities_default_org()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_org uuid; v_count int;
BEGIN
  IF NEW.org_id IS NULL THEN
    SELECT eu.org_id INTO v_org
      FROM public.entity_users eu
     WHERE eu.user_id = auth.uid() AND eu.org_id IS NOT NULL AND eu.removed_at IS NULL
     ORDER BY eu.is_primary DESC, eu.created_at
     LIMIT 1;

    IF v_org IS NULL THEN
      SELECT count(*) INTO v_count FROM public.organisations;
      IF v_count = 1 THEN SELECT id INTO v_org FROM public.organisations LIMIT 1; END IF;
    END IF;

    NEW.org_id := v_org;   -- may stay NULL; the Circle helper then refuses plainly
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_settings_entities_default_org ON public.settings_entities;
CREATE TRIGGER trg_settings_entities_default_org
  BEFORE INSERT ON public.settings_entities
  FOR EACH ROW EXECUTE FUNCTION public.settings_entities_default_org();

-- ============ 3. AUTHORITY HELPER ============
CREATE OR REPLACE FUNCTION public.entity_circle_authorised(_entity uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE(public.has_role(auth.uid(), 'admin'), false)
      OR EXISTS (
        SELECT 1 FROM public.settings_entities se
         WHERE se.id = _entity
           AND COALESCE(public.org_lead_of(auth.uid(), se.org_id), false)
      );
$$;

-- ============ 4. ensure_entity_circle — idempotent, opt-out aware ============
CREATE OR REPLACE FUNCTION public.ensure_entity_circle(p_entity_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_e record; v_circle uuid; v_name text;
BEGIN
  IF NOT public.entity_circle_authorised(p_entity_id) THEN
    RAISE EXCEPTION 'Only a platform admin or the organisation owner/admin may do this.';
  END IF;

  SELECT * INTO v_e FROM public.settings_entities WHERE id = p_entity_id AND is_deleted = false;
  IF NOT FOUND THEN RAISE EXCEPTION 'That record does not exist.'; END IF;

  -- Deliberate refusal wins, always. This is the anti-resurrection guarantee.
  IF EXISTS (SELECT 1 FROM public.entity_circle_optout WHERE entity_id = p_entity_id) THEN
    RETURN NULL;
  END IF;
  IF v_e.org_id IS NULL THEN RETURN NULL; END IF;

  SELECT id INTO v_circle FROM public.circles
   WHERE source_entity_id = p_entity_id AND is_deleted = false;

  IF v_circle IS NULL THEN
    v_name := COALESCE(NULLIF(btrim(v_e.entity_name), ''), 'Record');
    BEGIN
      INSERT INTO public.circles (org_id, name, description, kind, is_system, source_entity_id, created_by)
      VALUES (v_e.org_id, v_name,
              'Membership follows the ' || COALESCE(v_e.entity_type, 'record') || ' record.',
              'entity', true, p_entity_id, auth.uid())
      RETURNING id INTO v_circle;
    EXCEPTION WHEN unique_violation THEN
      INSERT INTO public.circles (org_id, name, description, kind, is_system, source_entity_id, created_by)
      VALUES (v_e.org_id, v_name || ' (' || COALESCE(v_e.entity_type, 'record') || ')',
              'Membership follows the ' || COALESCE(v_e.entity_type, 'record') || ' record.',
              'entity', true, p_entity_id, auth.uid())
      RETURNING id INTO v_circle;
    END;
  END IF;

  INSERT INTO public.circle_members (circle_id, member_type, member_id, added_by)
  SELECT v_circle, 'user', eu.user_id, auth.uid()
    FROM public.entity_users eu
   WHERE eu.entity_id = p_entity_id AND eu.removed_at IS NULL AND eu.user_id IS NOT NULL
  ON CONFLICT (circle_id, member_type, member_id) DO NOTHING;

  RETURN v_circle;
END $$;

-- ============ 5. retire_entity_circle — soft delete + permanent opt-out ============
CREATE OR REPLACE FUNCTION public.retire_entity_circle(p_entity_id uuid, p_reason text DEFAULT NULL)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.entity_circle_authorised(p_entity_id) THEN
    RAISE EXCEPTION 'Only a platform admin or the organisation owner/admin may do this.';
  END IF;

  UPDATE public.circles SET is_deleted = true, updated_at = now()
   WHERE source_entity_id = p_entity_id AND is_deleted = false;

  INSERT INTO public.entity_circle_optout (entity_id, reason, created_by)
  VALUES (p_entity_id, COALESCE(p_reason, 'Retired by hand'), auth.uid())
  ON CONFLICT (entity_id) DO NOTHING;

  RETURN true;
END $$;

-- ============ 6. MEMBERSHIP FOLLOWS THE RECORD ============
CREATE OR REPLACE FUNCTION public.entity_users_sync_circle()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_entity uuid; v_user uuid; v_add boolean; v_circle uuid;
BEGIN
  IF TG_OP = 'DELETE' THEN
    v_entity := OLD.entity_id; v_user := OLD.user_id; v_add := false;
  ELSE
    v_entity := NEW.entity_id; v_user := NEW.user_id; v_add := (NEW.removed_at IS NULL);
  END IF;

  IF v_entity IS NOT NULL AND v_user IS NOT NULL THEN
    SELECT id INTO v_circle FROM public.circles
     WHERE source_entity_id = v_entity AND is_deleted = false;

    IF v_circle IS NOT NULL THEN
      IF v_add THEN
        INSERT INTO public.circle_members (circle_id, member_type, member_id, added_by)
        VALUES (v_circle, 'user', v_user, auth.uid())
        ON CONFLICT (circle_id, member_type, member_id) DO NOTHING;
      ELSE
        DELETE FROM public.circle_members
         WHERE circle_id = v_circle AND member_type = 'user' AND member_id = v_user;
      END IF;
    END IF;
  END IF;

  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_entity_users_sync_circle ON public.entity_users;
CREATE TRIGGER trg_entity_users_sync_circle
  AFTER INSERT OR DELETE OR UPDATE OF removed_at ON public.entity_users
  FOR EACH ROW EXECUTE FUNCTION public.entity_users_sync_circle();

-- ============ 7. PREVIEW ============
-- Three sections. The third one is a REPORT, not a fix: a Circle grants tools
-- and knowledge documents, never projects.
CREATE OR REPLACE FUNCTION public.entity_circle_backfill_preview()
RETURNS TABLE (section text, subject text, entity_name text, entity_type text, note text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH allowed AS (
    SELECT se.* FROM public.settings_entities se
     WHERE se.is_deleted = false
       AND se.entity_type IN ('clinic','doctor','lab','company')
       AND (
         COALESCE(public.has_role(auth.uid(), 'admin'), false)
         OR COALESCE(public.org_lead_of(auth.uid(), se.org_id), false)
       )
  )
  SELECT 'circle_to_create', a.entity_name, a.entity_name, a.entity_type,
         CASE WHEN a.org_id IS NULL THEN 'Skipped — this record has no organisation.' ELSE 'A Circle would be created.' END
    FROM allowed a
   WHERE NOT EXISTS (SELECT 1 FROM public.circles c WHERE c.source_entity_id = a.id AND c.is_deleted = false)
     AND NOT EXISTS (SELECT 1 FROM public.entity_circle_optout o WHERE o.entity_id = a.id)
     AND a.org_id IS NOT NULL

  UNION ALL
  SELECT 'member_to_add',
         COALESCE(p.display_name, eu.user_id::text), a.entity_name, a.entity_type,
         'Would be added to this record''s Circle.'
    FROM allowed a
    JOIN public.entity_users eu ON eu.entity_id = a.id AND eu.removed_at IS NULL AND eu.user_id IS NOT NULL
    LEFT JOIN public.profiles p ON p.user_id = eu.user_id
   WHERE NOT EXISTS (SELECT 1 FROM public.entity_circle_optout o WHERE o.entity_id = a.id)
     AND a.org_id IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM public.circles c
        JOIN public.circle_members cm ON cm.circle_id = c.id
       WHERE c.source_entity_id = a.id AND c.is_deleted = false
         AND cm.member_type = 'user' AND cm.member_id = eu.user_id
     )

  UNION ALL
  SELECT 'zero_project_assignment',
         COALESCE(p.display_name, ua.user_id::text), a.entity_name, a.entity_type,
         'This person can see zero projects. An auto-Circle does NOT fix this — a Circle grants tools and documents, not projects.'
    FROM public.user_assignments ua
    JOIN allowed a ON a.id = ua.assignment_entity_id
    LEFT JOIN public.profiles p ON p.user_id = ua.user_id
   WHERE (
     SELECT count(*) FROM public.patients pt
      WHERE pt.archived_at IS NULL
        AND (pt.clinic_id = ua.assignment_entity_id OR pt.doctor_id = ua.assignment_entity_id
             OR pt.lab_id = ua.assignment_entity_id OR pt.company_id = ua.assignment_entity_id)
   ) = 0
  ORDER BY 1, 3, 2;
$$;

-- ============ 8. BACKFILL — reversible, logged ============
CREATE OR REPLACE FUNCTION public.entity_circle_backfill()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_run uuid := gen_random_uuid(); v_circles int := 0; v_members int := 0;
        r record; v_circle uuid; v_before int;
BEGIN
  FOR r IN
    SELECT se.id, se.entity_name
      FROM public.settings_entities se
     WHERE se.is_deleted = false
       AND se.entity_type IN ('clinic','doctor','lab','company')
       AND se.org_id IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM public.entity_circle_optout o WHERE o.entity_id = se.id)
       AND (
         COALESCE(public.has_role(auth.uid(), 'admin'), false)
         OR COALESCE(public.org_lead_of(auth.uid(), se.org_id), false)
       )
     ORDER BY se.entity_name
  LOOP
    SELECT id INTO v_circle FROM public.circles WHERE source_entity_id = r.id AND is_deleted = false;
    SELECT count(*) INTO v_before FROM public.circle_members
     WHERE circle_id = v_circle AND member_type = 'user';

    v_circle := public.ensure_entity_circle(r.id);
    IF v_circle IS NULL THEN CONTINUE; END IF;

    IF v_before IS NULL THEN
      v_circles := v_circles + 1; v_before := 0;
      INSERT INTO public.identity_backfill_log (run_id, source_table, source_id, column_name, old_value, new_value, matched_on)
      VALUES (v_run, 'circles', v_circle, 'source_entity_id', NULL, r.id, 'entity_circle_backfill:created');
    END IF;

    INSERT INTO public.identity_backfill_log (run_id, source_table, source_id, column_name, old_value, new_value, matched_on)
    SELECT v_run, 'circle_members', cm.id, 'member_id', NULL, cm.member_id, 'entity_circle_backfill:member'
      FROM public.circle_members cm
     WHERE cm.circle_id = v_circle AND cm.member_type = 'user'
       AND cm.created_at >= now() - interval '1 minute'
       AND NOT EXISTS (
         SELECT 1 FROM public.identity_backfill_log l
          WHERE l.source_table = 'circle_members' AND l.source_id = cm.id
       );

    SELECT count(*) INTO v_members FROM public.identity_backfill_log
     WHERE run_id = v_run AND source_table = 'circle_members';
  END LOOP;

  RETURN jsonb_build_object('run_id', v_run, 'circles_created', v_circles, 'members_added', COALESCE(v_members, 0));
END $$;

REVOKE ALL ON FUNCTION public.ensure_entity_circle(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.retire_entity_circle(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.entity_circle_backfill_preview() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.entity_circle_backfill() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.entity_circle_authorised(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ensure_entity_circle(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.retire_entity_circle(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.entity_circle_backfill_preview() TO authenticated;
GRANT EXECUTE ON FUNCTION public.entity_circle_backfill() TO authenticated;
GRANT EXECUTE ON FUNCTION public.entity_circle_authorised(uuid) TO authenticated;