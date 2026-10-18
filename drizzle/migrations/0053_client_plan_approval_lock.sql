DO $mig$
DECLARE d text;
BEGIN
  d := pg_get_functiondef('public.tg_treatment_plan_lock'::regproc);
  IF position('app.plan_decision' in d) = 0 THEN
    d := replace(d, 'IF NOT COALESCE(public.can_progress_plans(_uid), false) THEN
        RAISE EXCEPTION ''You are not allowed to approve plans.''',
      'IF NOT COALESCE(public.can_progress_plans(_uid), false)
         AND COALESCE(current_setting(''app.plan_decision'', true), '''') IS DISTINCT FROM NEW.id::text THEN
        RAISE EXCEPTION ''You are not allowed to approve plans.''');
    IF position('app.plan_decision' in d) = 0 THEN RAISE EXCEPTION 'lock trigger text not matched'; END IF;
    EXECUTE d;
  END IF;
END $mig$;

CREATE OR REPLACE FUNCTION public.decide_treatment_plan(_plan_id uuid, _decision text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_uid uuid := auth.uid(); v_plan public.treatment_plans;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  IF _decision NOT IN ('approved','rejected') THEN RAISE EXCEPTION 'Unknown decision'; END IF;
  SELECT * INTO v_plan FROM public.treatment_plans WHERE id = _plan_id FOR UPDATE;
  IF v_plan.id IS NULL OR v_plan.is_deleted IS TRUE THEN RAISE EXCEPTION 'Plan not found'; END IF;
  IF NOT (COALESCE(public.has_role(v_uid,'admin'),false) OR COALESCE(public.can_access_plan(v_uid, v_plan.phase_id),false)) THEN
    RAISE EXCEPTION 'Not permitted to decide on this plan';
  END IF;
  IF v_plan.status NOT IN ('published','ongoing') THEN
    RAISE EXCEPTION 'Only a published plan can be approved or rejected (this one is %)', v_plan.status;
  END IF;
  -- Scoped, transaction-local permission for exactly this plan's status change.
  PERFORM set_config('app.plan_decision', _plan_id::text, true);
  UPDATE public.treatment_plans SET status = _decision, updated_at = now() WHERE id = _plan_id;
  PERFORM set_config('app.plan_decision', '', true);
  RETURN _decision;
END $$;
REVOKE ALL ON FUNCTION public.decide_treatment_plan(uuid, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.decide_treatment_plan(uuid, text) TO authenticated, service_role;