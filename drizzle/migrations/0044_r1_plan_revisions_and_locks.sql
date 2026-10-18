ALTER TABLE public.treatment_plans
  ADD COLUMN IF NOT EXISTS revision_number integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS root_plan_id uuid,
  ADD COLUMN IF NOT EXISTS parent_plan_id uuid REFERENCES public.treatment_plans(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS locked_at timestamptz,
  ADD COLUMN IF NOT EXISTS locked_by uuid,
  ADD COLUMN IF NOT EXISTS superseded_by uuid REFERENCES public.treatment_plans(id) ON DELETE RESTRICT;

COMMENT ON COLUMN public.treatment_plans.locked_at IS 'Set when the plan is approved. A locked plan''s content can never change; changes go through create_plan_refinement. NULL on legacy rows = not locked (no inferred backfill).';

-- One open revision per approved plan.
CREATE UNIQUE INDEX IF NOT EXISTS treatment_plans_one_child_per_parent
  ON public.treatment_plans(parent_plan_id) WHERE parent_plan_id IS NOT NULL AND COALESCE(is_deleted,false) = false;

CREATE OR REPLACE FUNCTION public.tg_treatment_plan_lock()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _uid uuid := auth.uid();
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.locked_at IS NOT NULL THEN
      RAISE EXCEPTION 'Approved plans cannot be deleted. Archive it instead.' USING ERRCODE = 'P0001';
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'INSERT' THEN
    -- Lineage and lock fields are server-owned on insert.
    IF NEW.locked_at IS NOT NULL OR NEW.superseded_by IS NOT NULL OR COALESCE(NEW.status,'draft') IN ('approved','superseded') THEN
      RAISE EXCEPTION 'A new plan must start unapproved.' USING ERRCODE = 'P0001';
    END IF;
    IF NEW.parent_plan_id IS NOT NULL AND current_setting('app.plan_refinement', true) IS DISTINCT FROM NEW.parent_plan_id::text THEN
      RAISE EXCEPTION 'Revisions can only be created with "Start revision".' USING ERRCODE = 'P0001';
    END IF;
    IF NEW.parent_plan_id IS NULL THEN NEW.revision_number := 1; NEW.root_plan_id := NULL; END IF;
    RETURN NEW;
  END IF;

  -- UPDATE
  IF NEW.revision_number IS DISTINCT FROM OLD.revision_number
     OR NEW.root_plan_id IS DISTINCT FROM OLD.root_plan_id
     OR NEW.parent_plan_id IS DISTINCT FROM OLD.parent_plan_id THEN
    RAISE EXCEPTION 'Plan revision history cannot be changed.' USING ERRCODE = 'P0001';
  END IF;

  IF OLD.locked_at IS NULL THEN
    IF NEW.locked_at IS DISTINCT FROM OLD.locked_at OR NEW.locked_by IS DISTINCT FROM OLD.locked_by
       OR NEW.superseded_by IS DISTINCT FROM OLD.superseded_by THEN
      RAISE EXCEPTION 'Approval fields are set by approval only.' USING ERRCODE = 'P0001';
    END IF;
    IF NEW.status = 'superseded' THEN
      RAISE EXCEPTION 'Only approved plans can be superseded.' USING ERRCODE = 'P0001';
    END IF;
    IF NEW.status = 'approved' AND OLD.status IS DISTINCT FROM 'approved' THEN
      IF NOT COALESCE(public.can_progress_plans(_uid), false) THEN
        RAISE EXCEPTION 'You are not allowed to approve plans.' USING ERRCODE = '42501';
      END IF;
      IF COALESCE(NEW.is_deleted,false) THEN
        RAISE EXCEPTION 'Archived plans cannot be approved.' USING ERRCODE = 'P0001';
      END IF;
      NEW.locked_at := now();
      NEW.locked_by := _uid;
      NEW.is_finalized := true;
      -- Approving a revision supersedes the plan it replaces.
      IF NEW.parent_plan_id IS NOT NULL THEN
        UPDATE public.treatment_plans
           SET status = 'superseded', superseded_by = NEW.id, updated_at = now()
         WHERE id = NEW.parent_plan_id AND locked_at IS NOT NULL AND superseded_by IS NULL;
      END IF;
    END IF;
    RETURN NEW;
  END IF;

  -- Locked: content and approval facts are frozen.
  IF NEW.phase_id IS DISTINCT FROM OLD.phase_id
     OR NEW.plan_name IS DISTINCT FROM OLD.plan_name
     OR NEW.plan_date IS DISTINCT FROM OLD.plan_date
     OR NEW.notes IS DISTINCT FROM OLD.notes
     OR NEW.plan_preset_id IS DISTINCT FROM OLD.plan_preset_id
     OR NEW.case_request_id IS DISTINCT FROM OLD.case_request_id
     OR NEW.is_finalized IS DISTINCT FROM OLD.is_finalized
     OR NEW.locked_at IS DISTINCT FROM OLD.locked_at
     OR NEW.locked_by IS DISTINCT FROM OLD.locked_by
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'This plan is approved and locked. Use "Start revision" to make changes.' USING ERRCODE = 'P0001';
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status
     AND NOT (OLD.status = 'approved' AND NEW.status = 'superseded' AND NEW.superseded_by IS NOT NULL AND OLD.superseded_by IS NULL) THEN
    RAISE EXCEPTION 'An approved plan''s status cannot be changed. Use "Start revision".' USING ERRCODE = 'P0001';
  END IF;
  IF NEW.superseded_by IS DISTINCT FROM OLD.superseded_by AND (OLD.superseded_by IS NOT NULL OR NEW.status <> 'superseded') THEN
    RAISE EXCEPTION 'Superseded link cannot be changed.' USING ERRCODE = 'P0001';
  END IF;
  -- Allowed: share link settings, guest remark settings, sort_order, is_deleted (archive), updated_at.
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_treatment_plan_lock ON public.treatment_plans;
CREATE TRIGGER trg_treatment_plan_lock BEFORE INSERT OR UPDATE OR DELETE ON public.treatment_plans
  FOR EACH ROW EXECUTE FUNCTION public.tg_treatment_plan_lock();

CREATE OR REPLACE FUNCTION public.tg_plan_section_lock()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _locked boolean;
BEGIN
  IF TG_OP IN ('UPDATE','DELETE') THEN
    SELECT locked_at IS NOT NULL INTO _locked FROM public.treatment_plans WHERE id = OLD.plan_id;
    IF COALESCE(_locked,false) THEN
      RAISE EXCEPTION 'This plan is approved and locked. Use "Start revision" to make changes.' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  IF TG_OP IN ('INSERT','UPDATE') THEN
    SELECT locked_at IS NOT NULL INTO _locked FROM public.treatment_plans WHERE id = NEW.plan_id;
    IF COALESCE(_locked,false) THEN
      RAISE EXCEPTION 'This plan is approved and locked. Use "Start revision" to make changes.' USING ERRCODE = 'P0001';
    END IF;
    RETURN NEW;
  END IF;
  RETURN OLD;
END $$;

DROP TRIGGER IF EXISTS trg_plan_section_lock ON public.plan_sections;
CREATE TRIGGER trg_plan_section_lock BEFORE INSERT OR UPDATE OR DELETE ON public.plan_sections
  FOR EACH ROW EXECUTE FUNCTION public.tg_plan_section_lock();

CREATE OR REPLACE FUNCTION public.create_plan_refinement(_plan_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _uid uuid := auth.uid(); _p public.treatment_plans%ROWTYPE; _new uuid; _existing uuid;
BEGIN
  IF _uid IS NULL OR NOT COALESCE(public.can_author_plans(_uid), false) THEN
    RAISE EXCEPTION 'You are not allowed to revise plans.' USING ERRCODE = '42501';
  END IF;
  IF NOT COALESCE(public.can_access_plan_by_id(_uid, _plan_id), false) THEN
    RAISE EXCEPTION 'Plan not found.' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO _p FROM public.treatment_plans WHERE id = _plan_id FOR UPDATE;
  IF NOT FOUND OR COALESCE(_p.is_deleted,false) THEN RAISE EXCEPTION 'Plan not found.' USING ERRCODE = 'P0002'; END IF;
  IF _p.locked_at IS NULL THEN RAISE EXCEPTION 'This plan is not approved; edit it directly.' USING ERRCODE = 'P0001'; END IF;
  IF _p.superseded_by IS NOT NULL THEN RAISE EXCEPTION 'A newer approved revision already exists.' USING ERRCODE = 'P0001'; END IF;
  SELECT id INTO _existing FROM public.treatment_plans
   WHERE parent_plan_id = _plan_id AND COALESCE(is_deleted,false) = false LIMIT 1;
  IF _existing IS NOT NULL THEN RETURN _existing; END IF;  -- idempotent: reopen the open revision

  PERFORM set_config('app.plan_refinement', _plan_id::text, true);
  INSERT INTO public.treatment_plans (phase_id, plan_name, status, plan_date, notes, sort_order, case_request_id,
     plan_preset_id, revision_number, root_plan_id, parent_plan_id)
  VALUES (_p.phase_id, _p.plan_name, 'draft', _p.plan_date, _p.notes, _p.sort_order, _p.case_request_id,
     _p.plan_preset_id, _p.revision_number + 1, COALESCE(_p.root_plan_id, _p.id), _p.id)
  RETURNING id INTO _new;
  PERFORM set_config('app.plan_refinement', '', true);

  INSERT INTO public.plan_sections (plan_id, section_type, data_json, file_url, caption, sort_order, preset_tags, element_id)
  SELECT _new, section_type, data_json, file_url, caption, sort_order, preset_tags, element_id
    FROM public.plan_sections WHERE plan_id = _plan_id;
  RETURN _new;
END $$;

REVOKE ALL ON FUNCTION public.create_plan_refinement(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_plan_refinement(uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.tg_treatment_plan_lock() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.tg_plan_section_lock() FROM PUBLIC, anon, authenticated;