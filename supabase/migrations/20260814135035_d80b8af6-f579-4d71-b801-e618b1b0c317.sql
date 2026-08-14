-- ── Item 5: plan → estimate bridge ────────────────────────────────────────
-- Same three-layer idempotency shape as the procedure → invoice bridge:
--   (1) advisory lock per plan option
--   (2) COALESCE'd line-key dedupe inside the target draft
--   (3) a partial UNIQUE index + a repoint-blocking trigger in the database

ALTER TABLE public.invoices
  ADD COLUMN IF NOT EXISTS plan_option_id uuid REFERENCES public.treatment_plan_options(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS plan_id uuid REFERENCES public.treatment_plans(id) ON DELETE SET NULL;

-- Layer 3a: at most ONE live draft estimate per plan option. A concurrent
-- retry that slips past the advisory lock is refused by the database.
CREATE UNIQUE INDEX IF NOT EXISTS invoices_plan_option_draft_uidx
  ON public.invoices (plan_option_id)
  WHERE plan_option_id IS NOT NULL
    AND lower(COALESCE(type, 'standard')) = 'estimate'
    AND lower(COALESCE(status, '')) = 'draft'
    AND COALESCE(is_deleted, false) = false;

CREATE INDEX IF NOT EXISTS invoices_plan_option_idx
  ON public.invoices (plan_option_id) WHERE plan_option_id IS NOT NULL;

-- Layer 3b: once a document is bound to a plan option it may not be
-- re-pointed at a different one (mirror of trg_procedures_block_rebill).
-- Clearing the link stays allowed for admin repair.
CREATE OR REPLACE FUNCTION public.invoices_block_plan_option_repoint()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF OLD.plan_option_id IS NOT NULL
     AND NEW.plan_option_id IS NOT NULL
     AND NEW.plan_option_id IS DISTINCT FROM OLD.plan_option_id THEN
    RAISE EXCEPTION 'Document % is already quoted from another plan option; open a new estimate instead.',
      COALESCE(OLD.invoice_number, OLD.id::text)
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_invoices_block_plan_option_repoint ON public.invoices;
CREATE TRIGGER trg_invoices_block_plan_option_repoint
  BEFORE UPDATE ON public.invoices
  FOR EACH ROW EXECUTE FUNCTION public.invoices_block_plan_option_repoint();

-- ── The bridge ────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.estimate_from_plan_option(
  _option_id uuid,
  _mode text DEFAULT 'auto',      -- 'auto' = update the open draft; 'new' = force a fresh draft
  _plan_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _uid uuid := auth.uid();
  _opt public.treatment_plan_options;
  _pname text;
  _est public.invoices;
  _created boolean := false;
  _closed_existing boolean := false;
  _existing_keys text[];
  _lines jsonb := '[]'::jsonb;
  _added int := 0;
  _skipped int := 0;
  _r record;
  _idx int := 0;
  _key text;
  _rate numeric;
  _total numeric := 0;
BEGIN
  IF _uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT * INTO _opt
    FROM public.treatment_plan_options
   WHERE id = _option_id AND COALESCE(is_deleted, false) = false;
  IF _opt.id IS NULL THEN
    RAISE EXCEPTION 'Plan option not found or deleted' USING ERRCODE = 'no_data_found';
  END IF;

  IF NOT public.can_access_patient(_uid, _opt.patient_id) THEN
    RAISE EXCEPTION 'Not permitted for this project' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF NOT (public.has_role(_uid, 'admin')
          OR public.has_permission(_uid, 'invoicing', 'create')) THEN
    RAISE EXCEPTION 'You are not permitted to create estimates' USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- Layer 1: serialise concurrent / double-submitted calls for this option.
  PERFORM pg_advisory_xact_lock(hashtext('estimate_from_plan_option:' || _option_id::text));

  SELECT COALESCE(patient_name, '(unknown)') INTO _pname
    FROM public.patients WHERE id = _opt.patient_id AND archived_at IS NULL;
  IF _pname IS NULL THEN
    RAISE EXCEPTION 'Project not found or archived' USING ERRCODE = 'no_data_found';
  END IF;

  -- Only a live DRAFT estimate may be appended to. sent / approved /
  -- rejected / cancelled / locked documents are never read for update.
  IF lower(COALESCE(_mode, 'auto')) <> 'new' THEN
    SELECT * INTO _est
      FROM public.invoices
     WHERE plan_option_id = _option_id
       AND lower(COALESCE(type, 'standard')) = 'estimate'
       AND lower(COALESCE(status, '')) = 'draft'
       AND COALESCE(is_locked, false) = false
       AND COALESCE(is_deleted, false) = false
     ORDER BY created_at DESC
     LIMIT 1
       FOR UPDATE;
  END IF;

  IF _est.id IS NULL THEN
    SELECT EXISTS (
      SELECT 1 FROM public.invoices
       WHERE plan_option_id = _option_id
         AND lower(COALESCE(type, 'standard')) = 'estimate'
         AND COALESCE(is_deleted, false) = false
         AND lower(COALESCE(status, '')) <> 'draft'
    ) INTO _closed_existing;
  END IF;

  -- Layer 2: which plan lines are already on the target draft. COALESCE on
  -- every nullable comparison — NULL = NULL is never TRUE (receipt lesson).
  IF _est.id IS NOT NULL AND jsonb_typeof(COALESCE(_est.items, '[]'::jsonb)) = 'array' THEN
    SELECT COALESCE(array_agg(DISTINCT COALESCE(it->>'plan_line_key', '')), ARRAY[]::text[])
      INTO _existing_keys
      FROM jsonb_array_elements(_est.items) it
     WHERE COALESCE(it->>'plan_line_key', '') <> '';
  ELSE
    _existing_keys := ARRAY[]::text[];
  END IF;

  FOR _r IN
    SELECT p.value AS line, p.ordinality AS idx
      FROM jsonb_array_elements(
             CASE WHEN jsonb_typeof(COALESCE(_opt.procedures, '[]'::jsonb)) = 'array'
                  THEN _opt.procedures ELSE '[]'::jsonb END
           ) WITH ORDINALITY AS p(value, ordinality)
     ORDER BY p.ordinality
  LOOP
    _idx := _r.idx;
    _key := md5(_option_id::text || ':' || _idx::text || ':'
                || COALESCE(_r.line->>'procedure_name', '') || ':'
                || COALESCE(_r.line->>'code', ''));

    IF _key = ANY (_existing_keys) THEN
      _skipped := _skipped + 1;
      CONTINUE;
    END IF;

    _lines := _lines || jsonb_build_object(
      'id', gen_random_uuid()::text,
      'name', COALESCE(NULLIF(_r.line->>'procedure_name', ''), 'Planned procedure'),
      'description', NULLIF(concat_ws(' · ',
                       NULLIF(_r.line->>'code', ''),
                       NULLIF(_opt.option_name, '')), ''),
      'qty', GREATEST(1, COALESCE(NULLIF(_r.line->>'units', '')::numeric, 1)),
      'unit_price', COALESCE(NULLIF(_r.line->>'fee', '')::numeric, 0),
      'freight_per_unit', 0,
      'tax_rate', 0,
      'optional', false,
      'selected', true,
      'plan_line_key', _key,
      'plan_option_id', _option_id::text,
      'preset_id', COALESCE(_r.line->>'preset_id', ''),
      'source', 'plan_bridge'
    );
    _added := _added + 1;
  END LOOP;

  IF _added = 0 THEN
    RETURN jsonb_build_object(
      'added_lines', 0,
      'skipped_lines', _skipped,
      'estimate_id', _est.id,
      'estimate_number', _est.invoice_number,
      'created_estimate', false,
      'reason', CASE WHEN _skipped > 0 THEN 'already_quoted' ELSE 'nothing_to_quote' END
    );
  END IF;

  IF _est.id IS NULL THEN
    INSERT INTO public.invoices (
      user_id, patient_id, patient_name, status, type, is_dynamic,
      invoice_number, display_id, items, amount_usd, balance_due,
      currency_local, exchange_rate, plan_option_id, plan_id
    )
    SELECT _uid, _opt.patient_id, _pname, 'draft', 'estimate', false,
           n.num, n.num, _lines, 0, 0, 'USD', 1, _option_id, _plan_id
      FROM (SELECT public.next_document_number('EST', NULL) AS num) n
    RETURNING * INTO _est;
    _created := true;
  ELSE
    UPDATE public.invoices
       SET items      = COALESCE(items, '[]'::jsonb) || _lines,
           plan_id    = COALESCE(plan_id, _plan_id),
           updated_at = now()
     WHERE id = _est.id
     RETURNING * INTO _est;
  END IF;

  -- Recompute totals from the whole document (draft only, by construction).
  _rate := COALESCE(NULLIF(_est.exchange_rate, 0), 1);
  SELECT COALESCE(SUM(
           (COALESCE(NULLIF(it->>'qty','')::numeric, 1)
             * COALESCE(NULLIF(it->>'unit_price','')::numeric, 0)
            + COALESCE(NULLIF(it->>'qty','')::numeric, 1)
             * COALESCE(NULLIF(it->>'freight_per_unit','')::numeric, 0))
           * (1 + COALESCE(NULLIF(it->>'tax_rate','')::numeric, 0) / 100)
         ), 0)
    INTO _total
    FROM jsonb_array_elements(COALESCE(_est.items, '[]'::jsonb)) it
   WHERE NOT (COALESCE(it->>'optional','false')::boolean
              AND COALESCE(it->>'selected','true')::boolean = false);

  UPDATE public.invoices
     SET amount_usd  = round(_total / _rate, 2),
         amount_base = round(_total, 2),
         balance_due = round(_total, 2),
         updated_at  = now()
   WHERE id = _est.id
   RETURNING * INTO _est;

  PERFORM public.emit_event(
    CASE WHEN _created THEN 'estimate.created' ELSE 'estimate.updated' END,
    'invoice', _est.id, _opt.patient_id,
    jsonb_build_object(
      'invoice_number', _est.invoice_number,
      'source', 'plan_bridge',
      'plan_option_id', _option_id,
      'option_name', _opt.option_name,
      'lines_added', _added,
      'total', round(_total, 2)
    ),
    _uid
  );

  RETURN jsonb_build_object(
    'added_lines', _added,
    'skipped_lines', _skipped,
    'estimate_id', _est.id,
    'estimate_number', _est.invoice_number,
    'created_estimate', _created,
    'total', round(_total, 2),
    'opened_new_because_existing_closed', _created AND _closed_existing,
    'reason', 'ok'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.estimate_from_plan_option(uuid, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.estimate_from_plan_option(uuid, text, uuid) TO authenticated, service_role;

-- ── The reverse gap: planned but never quoted ─────────────────────────────
CREATE OR REPLACE FUNCTION public.unquoted_plan_options_register(_patient_id uuid DEFAULT NULL)
RETURNS TABLE (
  option_id uuid,
  patient_id uuid,
  patient_name text,
  option_name text,
  option_status text,
  total_estimate numeric,
  plan_id uuid,
  plan_name text,
  created_at timestamptz,
  age_days integer
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT o.id,
         o.patient_id,
         COALESCE(p.patient_name, '(unknown)')::text,
         o.option_name,
         COALESCE(o.status, 'proposed')::text,
         COALESCE(o.total_estimate, 0),
         pl.id,
         pl.plan_name,
         o.created_at,
         GREATEST(0, EXTRACT(DAY FROM (now() - o.created_at))::integer)
    FROM public.treatment_plan_options o
    JOIN public.patients p ON p.id = o.patient_id
    LEFT JOIN LATERAL (
      SELECT tp.id, tp.plan_name
        FROM public.treatment_plans tp
        JOIN public.phases ph ON ph.id = tp.phase_id
       WHERE ph.patient_id = o.patient_id
         AND COALESCE(tp.is_deleted, false) = false
         AND lower(COALESCE(tp.status, '')) = 'published'
       ORDER BY tp.updated_at DESC
       LIMIT 1
    ) pl ON true
   WHERE COALESCE(o.is_deleted, false) = false
     AND p.archived_at IS NULL
     AND lower(COALESCE(o.status, 'proposed')) IN ('finalized', 'executed')
     AND pl.id IS NOT NULL
     AND (_patient_id IS NULL OR o.patient_id = _patient_id)
     AND NOT EXISTS (
       SELECT 1 FROM public.invoices i
        WHERE i.plan_option_id = o.id
          AND lower(COALESCE(i.type, 'standard')) = 'estimate'
          AND COALESCE(i.is_deleted, false) = false
     )
     AND public.can_access_patient(auth.uid(), o.patient_id)
   ORDER BY o.created_at ASC
$$;

REVOKE ALL ON FUNCTION public.unquoted_plan_options_register(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.unquoted_plan_options_register(uuid) TO authenticated, service_role;

-- ── Failing-first selftest ────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.plan_estimate_selftest()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _pid uuid;
  _oid uuid;
  _run1 jsonb;
  _run2 jsonb;
  _count int;
  _lines int;
  _total numeric;
  _dup_blocked boolean := false;
  _repoint_blocked boolean := false;
  _sent_untouched boolean := false;
  _est uuid;
  _other uuid;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'admin only' USING ERRCODE = 'insufficient_privilege';
  END IF;

  INSERT INTO public.patients (patient_name, user_id)
  VALUES ('ZZ selftest plan bridge', auth.uid())
  RETURNING id INTO _pid;

  INSERT INTO public.treatment_plan_options
    (patient_id, option_name, status, total_estimate, procedures, created_by)
  VALUES (_pid, 'ZZ selftest option', 'finalized', 175,
          jsonb_build_array(
            jsonb_build_object('procedure_name', 'ZZ line A', 'code', 'X1', 'units', 1, 'fee', 100),
            jsonb_build_object('procedure_name', 'ZZ line B', 'code', 'X2', 'units', 3, 'fee', 25)
          ), auth.uid())
  RETURNING id INTO _oid;

  _run1 := public.estimate_from_plan_option(_oid, 'auto', NULL);
  _run2 := public.estimate_from_plan_option(_oid, 'auto', NULL);  -- retry: must add nothing

  _est := (_run1->>'estimate_id')::uuid;
  SELECT count(*) INTO _count FROM public.invoices
   WHERE plan_option_id = _oid AND COALESCE(is_deleted, false) = false;
  SELECT jsonb_array_length(items), balance_due INTO _lines, _total
    FROM public.invoices WHERE id = _est;

  -- layer 3a: a second live draft for the same option is refused
  BEGIN
    INSERT INTO public.invoices
      (user_id, patient_id, patient_name, status, type, amount_usd, plan_option_id)
    VALUES (auth.uid(), _pid, 'ZZ selftest plan bridge', 'draft', 'estimate', 0, _oid);
  EXCEPTION WHEN unique_violation THEN
    _dup_blocked := true;
  END;

  -- layer 3b: re-pointing a bound document at another option is refused
  INSERT INTO public.treatment_plan_options (patient_id, option_name, status, procedures, created_by)
  VALUES (_pid, 'ZZ selftest option 2', 'proposed', '[]'::jsonb, auth.uid())
  RETURNING id INTO _other;
  BEGIN
    UPDATE public.invoices SET plan_option_id = _other WHERE id = _est;
  EXCEPTION WHEN check_violation THEN
    _repoint_blocked := true;
  END;

  -- a SENT estimate is never modified: the bridge opens a fresh draft
  UPDATE public.invoices SET status = 'sent' WHERE id = _est;
  DECLARE _run3 jsonb; _sent_items jsonb; _after jsonb;
  BEGIN
    SELECT items INTO _sent_items FROM public.invoices WHERE id = _est;
    _run3 := public.estimate_from_plan_option(_oid, 'auto', NULL);
    SELECT items INTO _after FROM public.invoices WHERE id = _est;
    _sent_untouched := (_sent_items = _after)
      AND (_run3->>'created_estimate')::boolean
      AND (_run3->>'opened_new_because_existing_closed')::boolean;
  END;

  DELETE FROM public.invoices WHERE patient_id = _pid;
  DELETE FROM public.treatment_plan_options WHERE patient_id = _pid;
  DELETE FROM public.domain_events WHERE patient_id = _pid;
  DELETE FROM public.patients WHERE id = _pid;

  RETURN jsonb_build_object(
    'run1_added', _run1->'added_lines',
    'run1_total', _run1->'total',
    'run2_added', _run2->'added_lines',
    'run2_reason', _run2->>'reason',
    'estimates_for_option', _count,
    'line_count', _lines,
    'document_total', _total,
    'duplicate_draft_blocked', _dup_blocked,
    'repoint_blocked', _repoint_blocked,
    'sent_estimate_untouched', _sent_untouched,
    'pass', (_run1->>'added_lines')::int = 2
            AND (_run2->>'added_lines')::int = 0
            AND (_run2->>'reason') = 'already_quoted'
            AND _count = 1
            AND _lines = 2
            AND _total = 175
            AND _dup_blocked
            AND _repoint_blocked
            AND _sent_untouched
  );
END;
$$;

REVOKE ALL ON FUNCTION public.plan_estimate_selftest() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.plan_estimate_selftest() TO authenticated, service_role;