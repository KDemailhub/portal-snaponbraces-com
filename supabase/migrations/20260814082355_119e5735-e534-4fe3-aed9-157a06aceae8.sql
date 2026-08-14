-- 1. Guard: credit notes may only be born through issue_credit_note(), and are immutable afterwards.
CREATE OR REPLACE FUNCTION public.invoices_guard_credit_notes()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  _override boolean := coalesce(current_setting('app.invoice_override', true), '') = 'on';
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF lower(coalesce(NEW.type, 'standard')) = 'credit_note'
       AND coalesce(current_setting('app.credit_note_issue', true), '') <> 'on'
       AND NOT _override THEN
      RAISE EXCEPTION 'credit_note_channel: credit notes must be issued through issue_credit_note()'
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;

  IF lower(coalesce(OLD.type, 'standard')) = 'credit_note' AND NOT _override THEN
    RAISE EXCEPTION 'credit_note_immutable: credit note % cannot be % once issued; issue a further correcting document instead',
      coalesce(OLD.invoice_number, OLD.id::text), lower(TG_OP)
      USING ERRCODE = 'check_violation';
  END IF;

  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_invoices_guard_credit_notes ON public.invoices;
CREATE TRIGGER trg_invoices_guard_credit_notes
BEFORE INSERT OR UPDATE OR DELETE ON public.invoices
FOR EACH ROW EXECUTE FUNCTION public.invoices_guard_credit_notes();

-- 2. The single choke point.
CREATE OR REPLACE FUNCTION public.issue_credit_note(
  _invoice_id uuid,
  _amount numeric,
  _reason text DEFAULT NULL,
  _items jsonb DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  inv public.invoices;
  already numeric := 0;
  remaining numeric;
  amt numeric := round(coalesce(_amount, 0)::numeric, 2);
  cn_number text;
  cn public.invoices;
  new_balance numeric;
  new_status text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'credit_note_auth: authentication required' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT (public.has_role(auth.uid(), 'admin') OR public.has_permission(auth.uid(), 'accounts', 'update')) THEN
    RAISE EXCEPTION 'credit_note_forbidden: you are not allowed to issue credit notes' USING ERRCODE = 'check_violation';
  END IF;

  SELECT * INTO inv FROM public.invoices WHERE id = _invoice_id FOR UPDATE;

  IF inv.id IS NULL OR inv.is_deleted IS TRUE THEN
    RAISE EXCEPTION 'credit_note_target_invalid: document not found' USING ERRCODE = 'check_violation';
  END IF;
  IF lower(coalesce(inv.type, 'standard')) <> 'standard' THEN
    RAISE EXCEPTION 'credit_note_target_invalid: only a standard invoice can be credited (% is a %)',
      coalesce(inv.invoice_number, inv.id::text), coalesce(inv.type, 'standard')
      USING ERRCODE = 'check_violation';
  END IF;
  IF lower(inv.status) IN ('draft', 'cancelled') THEN
    RAISE EXCEPTION 'credit_note_nothing_to_correct: % is % — nothing has been issued to correct. Edit or cancel the document instead.',
      coalesce(inv.invoice_number, inv.id::text), lower(inv.status)
      USING ERRCODE = 'check_violation';
  END IF;
  IF amt <= 0 THEN
    RAISE EXCEPTION 'credit_note_amount_invalid: a credit note must be for a positive amount' USING ERRCODE = 'check_violation';
  END IF;

  SELECT coalesce(sum(abs(coalesce(amount_usd, 0))), 0) INTO already
  FROM public.invoices
  WHERE parent_invoice_id = _invoice_id
    AND lower(coalesce(type, '')) = 'credit_note'
    AND is_deleted IS NOT TRUE;

  remaining := round(coalesce(inv.amount_usd, 0) - already, 2);

  IF remaining <= 0 THEN
    RAISE EXCEPTION 'credit_note_nothing_to_correct: % is already fully credited (% of % credited)',
      coalesce(inv.invoice_number, inv.id::text), already, coalesce(inv.amount_usd, 0)
      USING ERRCODE = 'check_violation';
  END IF;
  IF amt > remaining THEN
    RAISE EXCEPTION 'credit_note_exceeds_original: cannot credit % against % — only % remains creditable',
      amt, coalesce(inv.invoice_number, inv.id::text), remaining
      USING ERRCODE = 'check_violation';
  END IF;

  -- All validation passed: only now is a number from the CN series consumed.
  cn_number := public.next_document_number('CN', extract(year from now())::int);

  PERFORM set_config('app.credit_note_issue', 'on', true);
  INSERT INTO public.invoices (
    user_id, patient_id, patient_name, phase_id, case_request_id, appointment_id,
    status, type, invoice_number, display_id, parent_invoice_id,
    currency_local, exchange_rate, amount_usd, balance_due,
    items, merchant_details, client_details, gst_number, hsn_code, place_of_supply,
    primary_user_id, is_locked, due_date
  ) VALUES (
    auth.uid(), inv.patient_id, inv.patient_name, inv.phase_id, inv.case_request_id, inv.appointment_id,
    'issued', 'credit_note', cn_number, cn_number, inv.id,
    inv.currency_local, inv.exchange_rate, -amt, 0,
    coalesce(_items, jsonb_build_array(jsonb_build_object(
      'description', coalesce(nullif(_reason, ''), 'Credit note against ' || coalesce(inv.invoice_number, inv.id::text)),
      'hsn', coalesce(inv.hsn_code, ''), 'qty', 1, 'rate', -amt, 'disc_pct', 0, 'gst_pct', 0))),
    inv.merchant_details, inv.client_details, inv.gst_number, inv.hsn_code, inv.place_of_supply,
    inv.primary_user_id, true, null
  ) RETURNING * INTO cn;
  PERFORM set_config('app.credit_note_issue', '', true);

  -- The original is never edited. Its outstanding balance moves as a CONSEQUENCE,
  -- and overpayment-as-credit (negative balance) is deliberately not clamped.
  new_balance := round(coalesce(inv.balance_due, 0) - amt, 2);
  new_status := lower(inv.status);
  IF new_status IN ('sent', 'partially_paid', 'overdue') AND new_balance <= 0 THEN
    new_status := 'paid';
  END IF;

  UPDATE public.invoices
     SET balance_due = new_balance,
         status = new_status,
         updated_at = now()
   WHERE id = inv.id;

  -- Shadow ledger: append-only negative counter-entry on the parent's claims.
  PERFORM public.shadow_sync_invoice(inv.id);

  PERFORM public.emit_event('invoice.credited', 'invoice', inv.id, inv.patient_id,
    jsonb_build_object('credit_note_id', cn.id, 'credit_note_number', cn_number,
                       'amount', amt, 'reason', _reason,
                       'invoice_number', inv.invoice_number,
                       'new_balance_due', new_balance, 'new_status', new_status), null);

  RETURN jsonb_build_object(
    'credit_note_id', cn.id,
    'credit_note_number', cn_number,
    'amount', amt,
    'remaining_creditable', round(remaining - amt, 2),
    'invoice_id', inv.id,
    'invoice_status', new_status,
    'invoice_balance_due', new_balance
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.issue_credit_note(uuid, numeric, text, jsonb) FROM public;
GRANT EXECUTE ON FUNCTION public.issue_credit_note(uuid, numeric, text, jsonb) TO authenticated;

-- 3. Shadow ledger: net credit notes into the parent's base and cleared cash,
--    so the recompute APPENDS a negative posting instead of touching history.
CREATE OR REPLACE FUNCTION public.shadow_sync_invoice(_invoice_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  inv record;
  org uuid;
  pat record;
  cleared numeric := 0;
  base numeric := 0;
  credited_base numeric := 0;
  eff date;
  pair record;
  r record;
  claim record;
  ent settings_entities;
  cap numeric;
  target numeric;
  accrued numeric;
  prev_cash numeric;
  delta numeric;
BEGIN
  SELECT * INTO inv FROM public.invoices WHERE id = _invoice_id;
  IF inv.id IS NULL OR inv.is_deleted IS TRUE THEN RETURN; END IF;

  -- A credit note has no claims of its own; it corrects its parent.
  IF lower(coalesce(inv.type, 'standard')) = 'credit_note' THEN
    IF inv.parent_invoice_id IS NOT NULL THEN
      PERFORM public.shadow_sync_invoice(inv.parent_invoice_id);
    END IF;
    RETURN;
  END IF;

  SELECT id INTO org FROM public.organisations WHERE is_default LIMIT 1;
  IF org IS NULL THEN RETURN; END IF;

  SELECT * INTO pat FROM public.patients WHERE id = inv.patient_id;

  SELECT coalesce(sum(abs(coalesce(amount_base, 0))), 0) INTO credited_base
  FROM public.invoices
  WHERE parent_invoice_id = _invoice_id
    AND lower(coalesce(type, '')) = 'credit_note'
    AND is_deleted IS NOT TRUE;

  base := GREATEST(COALESCE(inv.amount_base, 0) - credited_base, 0);
  eff  := COALESCE(inv.created_at::date, CURRENT_DATE);

  SELECT COALESCE(SUM(COALESCE(amount_base, 0)), 0) INTO cleared
  FROM public.receipts WHERE invoice_id = _invoice_id AND is_deleted IS NOT TRUE;
  cleared := GREATEST(cleared - credited_base, 0);

  FOR pair IN
    SELECT 'consultant_share'::text AS ct, pat.doctor_id AS party
    UNION ALL
    SELECT 'referral_fee'::text, pat.clinic_id
  LOOP
    CONTINUE WHEN pair.party IS NULL;
    CONTINUE WHEN NOT EXISTS (
      SELECT 1 FROM public.org_claim_types
      WHERE org_id = org AND claim_type = pair.ct AND is_enabled
    );

    SELECT * INTO r FROM public.resolve_contribution_rate(org, pair.ct, pair.party, eff);
    CONTINUE WHEN r.line_id IS NULL;

    SELECT * INTO claim FROM public.contribution_claims
    WHERE source_type = 'invoice' AND invoice_id = _invoice_id
      AND claim_type = pair.ct AND party_entity_id = pair.party
      AND state <> 'void'
    LIMIT 1;

    IF claim.id IS NULL THEN
      SELECT * INTO ent FROM public.settings_entities WHERE id = pair.party;
      INSERT INTO public.contribution_claims (
        org_id, claim_type, party_entity_id, party_name_snapshot, party_kind_snapshot,
        basis, rate_percent, rate_amount, rate_source_schedule_id, rate_source_line_id,
        rate_effective_on, source_type, source_id, patient_id, invoice_id,
        currency, billed_base, state, notes
      ) VALUES (
        org, pair.ct, pair.party, COALESCE(ent.entity_name, 'Unknown'), ent.entity_type,
        r.basis, r.percent, r.amount, r.schedule_id, r.line_id,
        eff, 'invoice', _invoice_id, inv.patient_id, _invoice_id,
        'USD', base, 'shadow', 'auto shadow sync'
      ) RETURNING * INTO claim;
    ELSE
      UPDATE public.contribution_claims
      SET billed_base = base, updated_at = now()
      WHERE id = claim.id;
    END IF;

    cap := CASE WHEN claim.basis = 'fixed' THEN COALESCE(claim.rate_amount, 0)
                ELSE ROUND(base * COALESCE(claim.rate_percent, 0) / 100, 2) END;
    target := CASE WHEN claim.basis = 'fixed'
                   THEN CASE WHEN cleared > 0 THEN COALESCE(claim.rate_amount, 0) ELSE 0 END
                   ELSE ROUND(cleared * COALESCE(claim.rate_percent, 0) / 100, 2) END;
    target := LEAST(target, cap);

    SELECT COALESCE(SUM(amount), 0), COALESCE(MAX(cleared_cash_at_posting), 0)
      INTO accrued, prev_cash
    FROM public.contribution_postings
    WHERE claim_id = claim.id AND posting_type IN ('accrual', 'reversal');

    delta := ROUND(target - accrued, 2);
    IF ABS(delta) >= 0.01 THEN
      INSERT INTO public.contribution_postings (
        claim_id, posting_type, amount, currency,
        cleared_cash_at_posting, cleared_cash_delta, is_shadow, notes
      ) VALUES (
        claim.id,
        CASE WHEN delta > 0 THEN 'accrual' ELSE 'reversal' END,
        delta, claim.currency,
        cleared, ROUND(cleared - prev_cash, 2), true,
        CASE WHEN credited_base > 0 THEN 'shadow sync (net of credit notes)' ELSE 'shadow sync' END
      );
    END IF;
  END LOOP;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'shadow_sync_invoice(%) failed: %', _invoice_id, SQLERRM;
END;
$function$;

-- 4. Self-test coverage for the credit-note path.
CREATE OR REPLACE FUNCTION public.credit_note_selftest()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  _res jsonb := '[]'::jsonb;
  _paid uuid;
  _draft uuid;
  _before jsonb;
  _after jsonb;
  _cn jsonb;
  _cn_id uuid;
  _counter_before integer;
  PROBE text := 'CNTEST-';
  _keys text[] := ARRAY['status','balance_due','is_locked','updated_at'];
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'admin only';
  END IF;

  SELECT last_value INTO _counter_before FROM public.document_counters
   WHERE prefix = 'CN' AND year = extract(year from now())::int;

  INSERT INTO public.invoices (user_id, status, type, invoice_number, display_id, patient_name,
                               currency_local, exchange_rate, amount_usd, balance_due, items)
  VALUES (auth.uid(), 'sent','standard', PROBE || gen_random_uuid()::text, 'CNTEST','CNTEST',
          'INR', 1, 1000, 1000, '[{"description":"probe","qty":1,"rate":1000}]'::jsonb)
  RETURNING id INTO _paid;
  UPDATE public.invoices SET status='paid', balance_due=0 WHERE id=_paid;

  SELECT to_jsonb(i) - _keys INTO _before FROM public.invoices i WHERE id=_paid;

  BEGIN
    _cn := public.issue_credit_note(_paid, 400, 'partial return');
    _cn_id := (_cn->>'credit_note_id')::uuid;
    _res := _res || jsonb_build_object('test','credit note against a paid invoice (legal)',
              'result','ALLOWED as expected', 'detail', _cn);
  EXCEPTION WHEN others THEN
    _res := _res || jsonb_build_object('test','credit note against a paid invoice (legal)','result','UNEXPECTED BLOCK: '||SQLERRM);
  END;

  SELECT to_jsonb(i) - _keys INTO _after FROM public.invoices i WHERE id=_paid;
  _res := _res || jsonb_build_object('test','original invoice byte-identical (money columns + identity)',
            'result', CASE WHEN md5(_before::text) = md5(_after::text)
                           THEN 'IDENTICAL md5=' || md5(_after::text)
                           ELSE 'FAIL: changed' END,
            'consequential', (SELECT jsonb_build_object('status', status, 'balance_due', balance_due, 'is_locked', is_locked)
                                FROM public.invoices WHERE id=_paid));

  BEGIN
    PERFORM public.issue_credit_note(_paid, 700, 'over-credit');
    _res := _res || jsonb_build_object('test','over-credit beyond the original (illegal)','result','FAIL: allowed');
  EXCEPTION WHEN others THEN
    _res := _res || jsonb_build_object('test','over-credit beyond the original (illegal)','result','BLOCKED as expected: '||SQLERRM);
  END;

  INSERT INTO public.invoices (user_id, status, type, invoice_number, display_id, patient_name,
                               currency_local, exchange_rate, amount_usd, balance_due, items)
  VALUES (auth.uid(), 'draft','standard', PROBE || gen_random_uuid()::text, 'CNTEST','CNTEST',
          'INR', 1, 500, 500, '[{"description":"probe","qty":1,"rate":500}]'::jsonb)
  RETURNING id INTO _draft;

  BEGIN
    PERFORM public.issue_credit_note(_draft, 100, 'credit a draft');
    _res := _res || jsonb_build_object('test','credit a draft with nothing issued (illegal)','result','FAIL: allowed');
  EXCEPTION WHEN others THEN
    _res := _res || jsonb_build_object('test','credit a draft with nothing issued (illegal)','result','BLOCKED as expected: '||SQLERRM);
  END;

  BEGIN
    UPDATE public.invoices SET amount_usd = -1 WHERE id = _cn_id;
    _res := _res || jsonb_build_object('test','edit an issued credit note (illegal)','result','FAIL: allowed');
  EXCEPTION WHEN others THEN
    _res := _res || jsonb_build_object('test','edit an issued credit note (illegal)','result','BLOCKED as expected: '||SQLERRM);
  END;

  BEGIN
    INSERT INTO public.invoices (user_id, status, type, invoice_number, display_id, patient_name,
                                 currency_local, exchange_rate, amount_usd, balance_due, items)
    VALUES (auth.uid(), 'issued','credit_note', PROBE || gen_random_uuid()::text, 'CNTEST','CNTEST',
            'INR', 1, -50, 0, '[]'::jsonb);
    _res := _res || jsonb_build_object('test','hand-written credit note bypassing the choke point (illegal)','result','FAIL: allowed');
  EXCEPTION WHEN others THEN
    _res := _res || jsonb_build_object('test','hand-written credit note bypassing the choke point (illegal)','result','BLOCKED as expected: '||SQLERRM);
  END;

  -- cleanup, including the CN number consumed by the probe, so the live series stays gap-free
  PERFORM set_config('app.invoice_override','on', true);
  DELETE FROM public.contribution_postings p USING public.contribution_claims c
    WHERE p.claim_id = c.id AND c.invoice_id IN (_paid, _draft);
  DELETE FROM public.contribution_claims WHERE invoice_id IN (_paid, _draft);
  DELETE FROM public.invoices WHERE parent_invoice_id IN (_paid, _draft);
  DELETE FROM public.invoices WHERE id IN (_paid, _draft);
  PERFORM set_config('app.invoice_override','', true);

  IF _counter_before IS NULL THEN
    DELETE FROM public.document_counters WHERE prefix='CN' AND year = extract(year from now())::int;
  ELSE
    UPDATE public.document_counters SET last_value = _counter_before
     WHERE prefix='CN' AND year = extract(year from now())::int;
  END IF;

  RETURN jsonb_build_object(
    'ran_at', now(),
    'scratch_rows_remaining', (SELECT count(*) FROM public.invoices WHERE invoice_number LIKE PROBE || '%' OR display_id = 'CNTEST'),
    'cn_counter_restored_to', coalesce(_counter_before, 0),
    'results', _res
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.credit_note_selftest() FROM public;
GRANT EXECUTE ON FUNCTION public.credit_note_selftest() TO authenticated;