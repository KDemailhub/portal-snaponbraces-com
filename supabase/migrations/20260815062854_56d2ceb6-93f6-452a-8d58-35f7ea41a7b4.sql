-- ============================================================
-- TURN 1 · Circles foundation. No access effect.
-- Decisions recorded: patient member_type built but disabled;
-- owner/admin create & delete, manager may edit membership only.
-- ============================================================

-- 0. Pre-change parity snapshot (harness is privileged; taken here).
select public.access_parity_take('pre_turn1');

-- 1. circles
CREATE TABLE public.circles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  name text NOT NULL,
  description text,
  kind text NOT NULL DEFAULT 'custom',
  is_system boolean NOT NULL DEFAULT false,
  is_deleted boolean NOT NULL DEFAULT false,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT circles_name_not_blank CHECK (length(btrim(name)) > 0),
  CONSTRAINT circles_kind_allowed CHECK (kind IN ('custom','entity','company','clinic','lab','team','audience'))
);
CREATE UNIQUE INDEX circles_org_name_live_uq
  ON public.circles (org_id, lower(btrim(name))) WHERE is_deleted = false;
CREATE INDEX circles_org_idx ON public.circles (org_id) WHERE is_deleted = false;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.circles TO authenticated;
GRANT ALL ON public.circles TO service_role;
ALTER TABLE public.circles ENABLE ROW LEVEL SECURITY;

-- 2. circle_members
CREATE TABLE public.circle_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  circle_id uuid NOT NULL REFERENCES public.circles(id) ON DELETE CASCADE,
  member_type text NOT NULL,
  member_id uuid NOT NULL,
  added_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT circle_members_type_allowed CHECK (member_type IN ('user','entity','patient'))
);
CREATE UNIQUE INDEX circle_members_uq
  ON public.circle_members (circle_id, member_type, member_id);
CREATE INDEX circle_members_lookup_idx ON public.circle_members (member_type, member_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.circle_members TO authenticated;
GRANT ALL ON public.circle_members TO service_role;
ALTER TABLE public.circle_members ENABLE ROW LEVEL SECURITY;

-- 3. circle_resources
CREATE TABLE public.circle_resources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  circle_id uuid NOT NULL REFERENCES public.circles(id) ON DELETE CASCADE,
  resource_type text NOT NULL,
  resource_id uuid NOT NULL,
  added_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT circle_resources_type_allowed CHECK (
    resource_type IN ('tool','kb_document','product','inventory_item','consent_template','preset')
  )
);
CREATE UNIQUE INDEX circle_resources_uq
  ON public.circle_resources (circle_id, resource_type, resource_id);
CREATE INDEX circle_resources_lookup_idx ON public.circle_resources (resource_type, resource_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.circle_resources TO authenticated;
GRANT ALL ON public.circle_resources TO service_role;
ALTER TABLE public.circle_resources ENABLE ROW LEVEL SECURITY;

-- 4. updated_at triggers (reuse the single existing helper)
CREATE TRIGGER update_circles_updated_at BEFORE UPDATE ON public.circles
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER update_circle_members_updated_at BEFORE UPDATE ON public.circle_members
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER update_circle_resources_updated_at BEFORE UPDATE ON public.circle_resources
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- 5. Reference validation, standing in for the foreign keys a
--    polymorphic column cannot have.
CREATE OR REPLACE FUNCTION public.circle_members_validate()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE ok boolean;
BEGIN
  IF NEW.member_type = 'patient' THEN
    RAISE EXCEPTION 'patient circle membership is not enabled yet (member_type kept for a later turn)'
      USING ERRCODE = '23514';
  END IF;

  IF NEW.member_type = 'user' THEN
    SELECT EXISTS (SELECT 1 FROM public.profiles p WHERE p.user_id = NEW.member_id) INTO ok;
  ELSIF NEW.member_type = 'entity' THEN
    SELECT EXISTS (SELECT 1 FROM public.settings_entities e WHERE e.id = NEW.member_id) INTO ok;
  ELSE
    ok := false;
  END IF;

  IF NOT ok THEN
    RAISE EXCEPTION 'circle_members.member_id % does not resolve as member_type %', NEW.member_id, NEW.member_type
      USING ERRCODE = '23503';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_circle_members_validate
  BEFORE INSERT OR UPDATE ON public.circle_members
  FOR EACH ROW EXECUTE FUNCTION public.circle_members_validate();

CREATE OR REPLACE FUNCTION public.circle_resources_validate()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE ok boolean;
BEGIN
  CASE NEW.resource_type
    WHEN 'tool' THEN SELECT EXISTS (SELECT 1 FROM public.tools t WHERE t.id = NEW.resource_id) INTO ok;
    WHEN 'kb_document' THEN SELECT EXISTS (SELECT 1 FROM public.kb_documents d WHERE d.id = NEW.resource_id) INTO ok;
    WHEN 'product' THEN SELECT EXISTS (SELECT 1 FROM public.products p WHERE p.id = NEW.resource_id) INTO ok;
    WHEN 'inventory_item' THEN SELECT EXISTS (SELECT 1 FROM public.inventory_items i WHERE i.id = NEW.resource_id) INTO ok;
    WHEN 'consent_template' THEN SELECT EXISTS (SELECT 1 FROM public.consent_templates c WHERE c.id = NEW.resource_id) INTO ok;
    WHEN 'preset' THEN SELECT EXISTS (SELECT 1 FROM public.presets pr WHERE pr.id = NEW.resource_id) INTO ok;
    ELSE ok := false;
  END CASE;

  IF NOT ok THEN
    RAISE EXCEPTION 'circle_resources.resource_id % does not resolve as resource_type %', NEW.resource_id, NEW.resource_type
      USING ERRCODE = '23503';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_circle_resources_validate
  BEFORE INSERT OR UPDATE ON public.circle_resources
  FOR EACH ROW EXECUTE FUNCTION public.circle_resources_validate();

-- 6. Orphan surfacing: targets deleted after the row was written.
CREATE OR REPLACE FUNCTION public.circle_integrity_report()
RETURNS TABLE(row_id uuid, circle_id uuid, circle_name text, org_id uuid, kind text, ref_type text, ref_id uuid)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT m.id, c.id, c.name, c.org_id, 'member'::text, m.member_type, m.member_id
  FROM public.circle_members m
  JOIN public.circles c ON c.id = m.circle_id
  WHERE (public.has_role(auth.uid(), 'admin') OR public.org_lead_of(auth.uid(), c.org_id))
    AND CASE m.member_type
          WHEN 'user' THEN NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.user_id = m.member_id)
          WHEN 'entity' THEN NOT EXISTS (SELECT 1 FROM public.settings_entities e WHERE e.id = m.member_id)
          WHEN 'patient' THEN NOT EXISTS (SELECT 1 FROM public.patients pt WHERE pt.id = m.member_id)
          ELSE true
        END
  UNION ALL
  SELECT r.id, c.id, c.name, c.org_id, 'resource'::text, r.resource_type, r.resource_id
  FROM public.circle_resources r
  JOIN public.circles c ON c.id = r.circle_id
  WHERE (public.has_role(auth.uid(), 'admin') OR public.org_lead_of(auth.uid(), c.org_id))
    AND CASE r.resource_type
          WHEN 'tool' THEN NOT EXISTS (SELECT 1 FROM public.tools t WHERE t.id = r.resource_id)
          WHEN 'kb_document' THEN NOT EXISTS (SELECT 1 FROM public.kb_documents d WHERE d.id = r.resource_id)
          WHEN 'product' THEN NOT EXISTS (SELECT 1 FROM public.products p WHERE p.id = r.resource_id)
          WHEN 'inventory_item' THEN NOT EXISTS (SELECT 1 FROM public.inventory_items i WHERE i.id = r.resource_id)
          WHEN 'consent_template' THEN NOT EXISTS (SELECT 1 FROM public.consent_templates ct WHERE ct.id = r.resource_id)
          WHEN 'preset' THEN NOT EXISTS (SELECT 1 FROM public.presets pr WHERE pr.id = r.resource_id)
          ELSE true
        END
$$;

REVOKE ALL ON FUNCTION public.circle_integrity_report() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.circle_integrity_report() TO authenticated, service_role;

-- 7. RLS. Read: platform admin or a lead of the owning org.
--    Write on circles: owner/admin only (org_role_of).
--    Write on membership/resources: owner/admin/manager.
CREATE POLICY circles_read ON public.circles FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin') OR public.org_lead_of(auth.uid(), org_id));

CREATE POLICY circles_insert ON public.circles FOR INSERT TO authenticated
  WITH CHECK (public.has_role(auth.uid(), 'admin') OR public.org_role_of(auth.uid(), org_id) IN ('owner','admin'));

CREATE POLICY circles_update ON public.circles FOR UPDATE TO authenticated
  USING (public.has_role(auth.uid(), 'admin') OR public.org_role_of(auth.uid(), org_id) IN ('owner','admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin') OR public.org_role_of(auth.uid(), org_id) IN ('owner','admin'));

CREATE POLICY circles_delete ON public.circles FOR DELETE TO authenticated
  USING (public.has_role(auth.uid(), 'admin') OR public.org_role_of(auth.uid(), org_id) IN ('owner','admin'));

CREATE POLICY circle_members_read ON public.circle_members FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.circles c WHERE c.id = circle_id
      AND (public.has_role(auth.uid(), 'admin') OR public.org_lead_of(auth.uid(), c.org_id))));

CREATE POLICY circle_members_write ON public.circle_members FOR ALL TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.circles c WHERE c.id = circle_id
      AND (public.has_role(auth.uid(), 'admin')
           OR public.org_role_of(auth.uid(), c.org_id) IN ('owner','admin','manager'))))
  WITH CHECK (EXISTS (
    SELECT 1 FROM public.circles c WHERE c.id = circle_id
      AND (public.has_role(auth.uid(), 'admin')
           OR public.org_role_of(auth.uid(), c.org_id) IN ('owner','admin','manager'))));

CREATE POLICY circle_resources_read ON public.circle_resources FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.circles c WHERE c.id = circle_id
      AND (public.has_role(auth.uid(), 'admin') OR public.org_lead_of(auth.uid(), c.org_id))));

CREATE POLICY circle_resources_write ON public.circle_resources FOR ALL TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.circles c WHERE c.id = circle_id
      AND (public.has_role(auth.uid(), 'admin')
           OR public.org_role_of(auth.uid(), c.org_id) IN ('owner','admin','manager'))))
  WITH CHECK (EXISTS (
    SELECT 1 FROM public.circles c WHERE c.id = circle_id
      AND (public.has_role(auth.uid(), 'admin')
           OR public.org_role_of(auth.uid(), c.org_id) IN ('owner','admin','manager'))));

-- 8. Post-change parity snapshot.
select public.access_parity_take('post_turn1');
