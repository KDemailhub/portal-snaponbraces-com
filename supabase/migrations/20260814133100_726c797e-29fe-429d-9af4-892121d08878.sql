-- ============================================================
-- Item 4: procedure -> invoice bridge
-- ============================================================

-- 1. DB-level double-bill guard ------------------------------------------
-- Once a procedure points at an invoice it can never be moved to another one.
-- Clearing it (unbilling) stays allowed for admin repair.
CREATE OR REPLACE FUNCTION public.procedures_block_rebill()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF OLD.invoice_id IS NOT NULL
     AND NEW.invoice_id IS NOT NULL
     AND NEW.invoice_id IS DISTINCT FROM OLD.invoice_id THEN
    RAISE EXCEPTION 'Procedure % is already billed on invoice % — issue a credit note instead of re-billing.',
      OLD.id, OLD.invoice_id
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_procedures_block_rebill ON public.procedure_records;
CREATE TRIGGER trg_procedures_block_rebill
  BEFORE UPDATE OF invoice_id ON public.procedure_records
  FOR EACH ROW EXECUTE FUNCTION public.procedures_block_rebill();

-- 2. The register: performed but unbilled --------------------------------
CREATE OR REPLACE FUNCTION public.unbilled_procedures_register(_patient_id uuid DEFAULT NULL)
RETURNS TABLE (
  procedure_id uuid,
  patient_id uuid,
  patient_name text,
  procedure_name text,
  procedure_code text,
  fee numeric,
  completed_at timestamptz,
  age_days integer,
  provider_id uuid
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT pr.id,
         pr.patient_id,
         COALESCE(p.patient_name, '(unknown)')::text,
         pr.procedure_name,
         pr.procedure_code,
         COALESCE(pr.fee, 0),
         COALESCE(pr.completed_at, pr.created_at),
         GREATEST(0, EXTRACT(DAY FROM (now() - COALESCE(pr.completed_at, pr.created_at)))::integer),
         pr.provider_id
    FROM public.procedure_records pr
    JOIN public.patients p ON p.id = pr.patient_id
   WHERE COALESCE(pr.is_deleted, false) = false
     AND p.archived_at IS NULL
     AND lower(COALESCE(pr.status, '')) = 'completed'
     AND pr.invoice_id IS NULL
     AND COALESCE(pr.billing_status, 'unbilled') <> 'billed'
     AND (_patient_id IS NULL OR pr.patient_id = _patient_id)
     AND public.can_access_patient(auth.uid(), pr.patient_id)
   ORDER BY COALESCE(pr.completed_at, pr.created_at) ASC
$$;

GRANT EXECUTE ON FUNCTION public.unbilled_procedures_register(uuid) TO authenticated;

-- 3. The bridge ----------------------------------------------------------
CREATE OR REPLACE FUNCTION public.bill_procedures(
  _patient_id uuid,
  _procedure_ids uuid[] DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _uid uuid := auth.uid();
  _inv public.invoices;
  _created boolean := false;
  _locked_existing boolean := false;
  _lines jsonb := '[]'::jsonb;
  _added numeric := 0;
  _billed uuid[] := ARRAY[]::uuid[];
  _skipped uuid[] := ARRAY[]::uuid[];
  _existing_ids text[];
  _r record;
  _pname text;
BEGIN
  IF _uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF NOT public.can_access_patient(_uid, _patient_id) THEN
    RAISE EXCEPTION 'Not permitted for this project' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF NOT (public.has_role(_uid, 'admin')
          OR public.has_permission(_uid, 'invoicing', 'create')) THEN
    RAISE EXCEPTION 'You are not permitted to create invoices' USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- Serialise concurrent/duplicate calls for the same project.
  PERFORM pg_advisory_xact_lock(hashtext('bill_procedures:' || _patient_id::text));

  SELECT COALESCE(patient_name, '(unknown)') INTO _pname
    FROM public.patients WHERE id = _patient_id AND archived_at IS NULL;
  IF _pname IS NULL THEN
    RAISE EXCEPTION 'Project not found or archived' USING ERRCODE = 'no_data_found';
  END IF;

  -- Append only to an OPEN DRAFT. Sent/paid/cancelled/locked are untouchable.
  SELECT * INTO _inv
    FROM public.invoices
   WHERE patient_id = _patient_id
     AND lower(COALESCE(type, 'standard')) = 'standard'
     AND lower(COALESCE(status, '')) = 'draft'
     AND COALESCE(is_locked, false) = false
     AND COALESCE(is_deleted, false) = false
     AND parent_invoice_id IS NULL
   ORDER BY created_at DESC
   LIMIT 1
     FOR UPDATE;

  IF _inv.id IS NULL THEN
    -- Did a non-draft invoice exist? Then we deliberately open a new draft.
    SELECT EXISTS (
      SELECT 1 FROM public.invoices
       WHERE patient_id = _patient_id
         AND COALESCE(is_deleted, false) = false
         AND lower(COALESCE(type, 'standard')) = 'standard'
    ) INTO _locked_existing;
  END IF;

  -- Which procedure_ids are already on the target draft (COALESCE: never
  -- compare NULL to NULL — that is the receipt-duplicate lesson).
  IF _inv.id IS NOT NULL AND jsonb_typeof(COALESCE(_inv.items, '[]'::jsonb)) = 'array' THEN
    SELECT COALESCE(array_agg(DISTINCT COALESCE(it->>'procedure_id', '')), ARRAY[]::text[])
      INTO _existing_ids
      FROM jsonb_array_elements(_inv.items) it
     WHERE COALESCE(it->>'procedure_id', '') <> '';
  ELSE
    _existing_ids := ARRAY[]::text[];
  END IF;

  FOR _r IN
    SELECT pr.*
      FROM public.procedure_records pr
     WHERE pr.patient_id = _patient_id
       AND COALESCE(pr.is_deleted, false) = false
       AND lower(COALESCE(pr.status, '')) = 'completed'
       AND pr.invoice_id IS NULL
       AND COALESCE(pr.billing_status, 'unbilled') <> 'billed'
       AND (_procedure_ids IS NULL OR pr.id = ANY (_procedure_ids))
     ORDER BY COALESCE(pr.completed_at, pr.created_at)
       FOR UPDATE
  LOOP
    IF _r.id::text = ANY (_existing_ids) THEN
      _skipped := _skipped || _r.id;
      CONTINUE;
    END IF;

    _lines := _lines || jsonb_build_object(
      'description', _r.procedure_name
                     || CASE WHEN COALESCE(_r.procedure_code, '') <> ''
                             THEN ' (' || _r.procedure_code || ')' ELSE '' END,
      'hsn', '',
      'qty', 1,
      'rate', COALESCE(_r.fee, 0),
      'disc_pct', 0,
      'gst_pct', 0,
      'procedure_id', _r.id::text,
      'source', 'procedure_bridge'
    );
    _added := _added + COALESCE(_r.fee, 0);
    _billed := _billed || _r.id;
  END LOOP;

  IF array_length(_billed, 1) IS NULL THEN
    RETURN jsonb_build_object(
      'billed', 0,
      'skipped', COALESCE(array_length(_skipped, 1), 0),
      'amount_added', 0,
      'invoice_id', _inv.id,
      'invoice_number', _inv.invoice_number,
      'created_invoice', false,
      'reason', 'nothing_to_bill'
    );
  END IF;

  IF _inv.id IS NULL THEN
    INSERT INTO public.invoices (
      user_id, patient_id, patient_name, status, type,
      invoice_number, items, amount_usd, balance_due, currency_local, exchange_rate
    ) VALUES (
      _uid, _patient_id, _pname, 'draft', 'standard',
      public.next_document_number('INV', NULL), _lines, _added, _added, 'USD', 1
    ) RETURNING * INTO _inv;
    _created := true;
  ELSE
    UPDATE public.invoices
       SET items       = COALESCE(items, '[]'::jsonb) || _lines,
           amount_usd  = COALESCE(amount_usd, 0) + _added,
           balance_due = COALESCE(balance_due, 0) + _added,
           updated_at  = now()
     WHERE id = _inv.id
     RETURNING * INTO _inv;
  END IF;

  UPDATE public.procedure_records
     SET invoice_id = _inv.id,
         billing_status = 'billed'
   WHERE id = ANY (_billed)
     AND invoice_id IS NULL;

  PERFORM public.emit_event(
    'invoice.updated', 'invoice', _inv.id, _patient_id,
    jsonb_build_object(
      'invoice_number', _inv.invoice_number,
      'source', 'procedure_bridge',
      'procedures_billed', array_length(_billed, 1),
      'amount_added', _added,
      'created_invoice', _created
    ),
    _uid
  );

  RETURN jsonb_build_object(
    'billed', array_length(_billed, 1),
    'skipped', COALESCE(array_length(_skipped, 1), 0),
    'amount_added', _added,
    'invoice_id', _inv.id,
    'invoice_number', _inv.invoice_number,
    'created_invoice', _created,
    'opened_new_because_existing_closed', _created AND _locked_existing,
    'reason', 'ok'
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.bill_procedures(uuid, uuid[]) TO authenticated;

-- 4. Failing-first self test: a double run must not double-bill ----------
CREATE OR REPLACE FUNCTION public.bill_procedures_selftest()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _pid uuid;
  _prid uuid;
  _inv uuid;
  _run1 jsonb;
  _run2 jsonb;
  _lines int;
  _rebill_blocked boolean := false;
  _other uuid;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'admin only' USING ERRCODE = 'insufficient_privilege';
  END IF;

  INSERT INTO public.patients (patient_name, user_id)
  VALUES ('ZZ selftest bridge', auth.uid())
  RETURNING id INTO _pid;

  INSERT INTO public.procedure_records
    (patient_id, procedure_name, status, fee, completed_at, completed_by, provider_id, billing_status)
  VALUES (_pid, 'ZZ selftest procedure', 'completed', 42, now(), auth.uid(), auth.uid(), 'unbilled')
  RETURNING id INTO _prid;

  _run1 := public.bill_procedures(_pid, NULL);
  _run2 := public.bill_procedures(_pid, NULL);  -- retry: must bill nothing

  _inv := (_run1->>'invoice_id')::uuid;
  SELECT jsonb_array_length(items) INTO _lines FROM public.invoices WHERE id = _inv;

  -- re-billing onto a second invoice must be refused by the trigger
  INSERT INTO public.invoices (user_id, patient_id, patient_name, status, type, amount_usd, balance_due)
  VALUES (auth.uid(), _pid, 'ZZ selftest bridge', 'draft', 'standard', 0, 0)
  RETURNING id INTO _other;
  BEGIN
    UPDATE public.procedure_records SET invoice_id = _other WHERE id = _prid;
  EXCEPTION WHEN check_violation THEN
    _rebill_blocked := true;
  END;

  -- cleanup (hard delete: test rows only)
  DELETE FROM public.procedure_records WHERE patient_id = _pid;
  DELETE FROM public.invoices WHERE patient_id = _pid;
  DELETE FROM public.domain_events WHERE patient_id = _pid;
  DELETE FROM public.patients WHERE id = _pid;

  RETURN jsonb_build_object(
    'run1_billed', _run1->'billed',
    'run2_billed', _run2->'billed',
    'run2_reason', _run2->>'reason',
    'invoice_line_count', _lines,
    'rebill_blocked', _rebill_blocked,
    'pass', (_run1->>'billed')::int = 1
            AND (_run2->>'billed')::int = 0
            AND _lines = 1
            AND _rebill_blocked
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.bill_procedures_selftest() TO authenticated;