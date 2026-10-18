CREATE OR REPLACE FUNCTION public.plan_lock_selftest()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _r jsonb := '{}'::jsonb; _pid uuid; _ph uuid; _p1 uuid; _p2 uuid; _again uuid; _row record;
  _refuse text;
BEGIN
  IF NOT COALESCE(public.has_role(auth.uid(),'admin'),false) THEN
    RAISE EXCEPTION 'admin only' USING ERRCODE = '42501';
  END IF;
  BEGIN
    INSERT INTO public.patients (patient_name, user_id) VALUES ('ZZ plan lock selftest', auth.uid()) RETURNING id INTO _pid;
    INSERT INTO public.phases (patient_id, phase_name) VALUES (_pid, 'ZZ phase') RETURNING id INTO _ph;
    INSERT INTO public.treatment_plans (phase_id, plan_name, status) VALUES (_ph, 'ZZ plan', 'published') RETURNING id INTO _p1;
    INSERT INTO public.plan_sections (plan_id, section_type, caption) VALUES (_p1, 'note', 'original');

    -- forged lock on insert refused
    BEGIN INSERT INTO public.treatment_plans (phase_id, plan_name, status) VALUES (_ph, 'ZZ forged', 'approved');
      _r := _r || '{"forged_insert_refused":false}'; EXCEPTION WHEN raise_exception THEN _r := _r || '{"forged_insert_refused":true}'; END;
    -- revision of an unapproved plan refused
    BEGIN PERFORM public.create_plan_refinement(_p1);
      _r := _r || '{"unapproved_revision_refused":false}'; EXCEPTION WHEN raise_exception THEN _r := _r || '{"unapproved_revision_refused":true}'; END;

    UPDATE public.treatment_plans SET status='approved' WHERE id=_p1;
    SELECT locked_at IS NOT NULL AS l, is_finalized AS f, locked_by = auth.uid() AS b INTO _row FROM public.treatment_plans WHERE id=_p1;
    _r := _r || jsonb_build_object('approve_locks', _row.l AND _row.f AND _row.b);

    BEGIN UPDATE public.treatment_plans SET notes='tamper' WHERE id=_p1; _r := _r || '{"content_edit_refused":false}';
      EXCEPTION WHEN raise_exception THEN _r := _r || '{"content_edit_refused":true}'; END;
    BEGIN UPDATE public.plan_sections SET caption='tamper' WHERE plan_id=_p1; _r := _r || '{"section_edit_refused":false}';
      EXCEPTION WHEN raise_exception THEN _r := _r || '{"section_edit_refused":true}'; END;
    BEGIN INSERT INTO public.plan_sections (plan_id, section_type) VALUES (_p1,'note'); _r := _r || '{"section_add_refused":false}';
      EXCEPTION WHEN raise_exception THEN _r := _r || '{"section_add_refused":true}'; END;
    BEGIN DELETE FROM public.plan_sections WHERE plan_id=_p1; _r := _r || '{"section_delete_refused":false}';
      EXCEPTION WHEN raise_exception THEN _r := _r || '{"section_delete_refused":true}'; END;
    BEGIN DELETE FROM public.treatment_plans WHERE id=_p1; _r := _r || '{"plan_delete_refused":false}';
      EXCEPTION WHEN raise_exception THEN _r := _r || '{"plan_delete_refused":true}'; END;
    BEGIN UPDATE public.treatment_plans SET status='published' WHERE id=_p1; _r := _r || '{"unapprove_refused":false}';
      EXCEPTION WHEN raise_exception THEN _r := _r || '{"unapprove_refused":true}'; END;
    UPDATE public.treatment_plans SET guest_remarks_enabled = true WHERE id=_p1;
    _r := _r || '{"share_settings_still_editable":true}';

    _p2 := public.create_plan_refinement(_p1);
    _again := public.create_plan_refinement(_p1);
    SELECT revision_number, parent_plan_id, root_plan_id, status, locked_at INTO _row FROM public.treatment_plans WHERE id=_p2;
    _r := _r || jsonb_build_object('revision_created', _row.revision_number = 2 AND _row.parent_plan_id = _p1 AND _row.root_plan_id = _p1 AND _row.status='draft' AND _row.locked_at IS NULL,
       'revision_idempotent', _again = _p2,
       'sections_copied', (SELECT count(*) FROM public.plan_sections WHERE plan_id=_p2) = 1);
    UPDATE public.plan_sections SET caption='revised' WHERE plan_id=_p2;
    BEGIN UPDATE public.treatment_plans SET revision_number = 9 WHERE id=_p2; _r := _r || '{"lineage_edit_refused":false}';
      EXCEPTION WHEN raise_exception THEN _r := _r || '{"lineage_edit_refused":true}'; END;
    UPDATE public.treatment_plans SET status='approved' WHERE id=_p2;
    _r := _r || jsonb_build_object(
      'old_superseded', (SELECT status='superseded' AND superseded_by=_p2 FROM public.treatment_plans WHERE id=_p1),
      'old_content_unchanged', (SELECT caption='original' FROM public.plan_sections WHERE plan_id=_p1));
    BEGIN PERFORM public.create_plan_refinement(_p1); _r := _r || '{"stale_revision_refused":false}';
      EXCEPTION WHEN raise_exception THEN _r := _r || '{"stale_revision_refused":true}'; END;

    RAISE EXCEPTION 'selftest rollback' USING ERRCODE = 'P0099';
  EXCEPTION WHEN SQLSTATE 'P0099' THEN NULL;
  END;
  RETURN _r || jsonb_build_object('rows_left', (SELECT count(*) FROM public.patients WHERE patient_name='ZZ plan lock selftest'));
END $$;
REVOKE ALL ON FUNCTION public.plan_lock_selftest() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.plan_lock_selftest() TO authenticated;