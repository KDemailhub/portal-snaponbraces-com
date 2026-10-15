CREATE OR REPLACE FUNCTION public.invoices_enforce_transitions()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE
  _old text := lower(coalesce(OLD.status, ''));
  _new text := lower(coalesce(NEW.status, ''));
  _type text := lower(coalesce(OLD.type, 'standard'));
  _allowed text[];
  _terminal boolean;
BEGIN
  -- No session-setting bypass exists (D1f/D1g). Retired rows are permanently immutable.
  IF _old = 'retired' THEN
    RAISE EXCEPTION '% % is retired and permanently immutable.', _type, coalesce(OLD.invoice_number, OLD.id::text)
      USING ERRCODE = 'check_violation';
  END IF;

  IF _type NOT IN ('standard', 'estimate') THEN
    RETURN NEW;
  END IF;

  _terminal := CASE
    WHEN _type = 'standard' THEN _old IN ('paid', 'cancelled')
    ELSE _old IN ('approved', 'rejected', 'cancelled')
  END;

  IF _new IS DISTINCT FROM _old THEN
    _allowed := CASE
      WHEN _type = 'standard' THEN
        CASE _old
          WHEN 'draft'          THEN ARRAY['sent','cancelled','retired']
          WHEN 'sent'           THEN ARRAY['partially_paid','paid','overdue','cancelled','retired']
          WHEN 'partially_paid' THEN ARRAY['paid','overdue','cancelled','retired']
          WHEN 'overdue'        THEN ARRAY['partially_paid','paid','cancelled','retired']
          WHEN 'paid'           THEN ARRAY['retired']
          WHEN 'cancelled'      THEN ARRAY['retired']
          ELSE NULL
        END
      ELSE
        CASE _old
          WHEN 'draft'     THEN ARRAY['sent','cancelled','retired']
          WHEN 'sent'      THEN ARRAY['approved','rejected','cancelled','retired']
          WHEN 'approved'  THEN ARRAY['retired']
          WHEN 'rejected'  THEN ARRAY['retired']
          WHEN 'cancelled' THEN ARRAY['retired']
          ELSE NULL
        END
    END;

    IF _allowed IS NULL THEN
      RAISE EXCEPTION 'Unknown % status "%" — cannot validate transition to "%"', _type, _old, _new
        USING ERRCODE = 'check_violation';
    END IF;

    IF NOT (_new = ANY (_allowed)) THEN
      IF _terminal THEN
        RAISE EXCEPTION '% % is final (%). Issue a credit note instead of changing its status.',
          _type, coalesce(OLD.invoice_number, OLD.id::text), _old USING ERRCODE = 'check_violation';
      END IF;
      RAISE EXCEPTION 'Illegal % status transition % -> % on %',
        _type, _old, _new, coalesce(OLD.invoice_number, OLD.id::text) USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  -- Financial immutability (D1i): soft-delete/retirement passes ONLY when no financial field changes.
  IF _terminal OR (_type = 'standard' AND _old = 'partially_paid') OR _new = 'retired' THEN
    IF NEW.items                      IS DISTINCT FROM OLD.items
    OR NEW.amount_usd                 IS DISTINCT FROM OLD.amount_usd
    OR NEW.amount_base                IS DISTINCT FROM OLD.amount_base
    OR NEW.discount_data              IS DISTINCT FROM OLD.discount_data
    OR NEW.tax_data                   IS DISTINCT FROM OLD.tax_data
    OR NEW.exchange_rate              IS DISTINCT FROM OLD.exchange_rate
    OR NEW.currency_local             IS DISTINCT FROM OLD.currency_local
    OR NEW.gst_number                 IS DISTINCT FROM OLD.gst_number
    OR NEW.hsn_code                   IS DISTINCT FROM OLD.hsn_code
    OR NEW.place_of_supply            IS DISTINCT FROM OLD.place_of_supply
    OR NEW.place_of_supply_country    IS DISTINCT FROM OLD.place_of_supply_country
    OR NEW.place_of_supply_state_code IS DISTINCT FROM OLD.place_of_supply_state_code
    OR NEW.is_export                  IS DISTINCT FROM OLD.is_export
    OR NEW.export_scheme              IS DISTINCT FROM OLD.export_scheme
    THEN
      RAISE EXCEPTION 'Cannot change the amount owed on % % (status %). Issue a credit note instead.',
        _type, coalesce(OLD.invoice_number, OLD.id::text), _old USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  IF _new IS DISTINCT FROM _old THEN
    IF (_type = 'standard' AND _new IN ('paid', 'cancelled', 'retired'))
    OR (_type = 'estimate' AND _new IN ('approved', 'rejected', 'cancelled', 'retired')) THEN
      NEW.is_locked := true;
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.invoices_guard_credit_notes()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'invoices_hard_delete_blocked: invoices are never hard-deleted; use void_unpaid_invoice or retire_money_document_set'
      USING ERRCODE = 'check_violation';
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF lower(coalesce(NEW.type, 'standard')) = 'credit_note'
       AND coalesce(current_setting('app.credit_note_issue', true), '') <> 'on' THEN
      RAISE EXCEPTION 'credit_note_channel: credit notes must be issued through issue_credit_note()'
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;

  IF lower(coalesce(OLD.type, 'standard')) = 'credit_note' THEN
    IF lower(coalesce(OLD.status,'')) <> 'retired'
       AND lower(coalesce(NEW.status,'')) = 'retired' AND NEW.is_deleted IS TRUE
       AND NEW.items IS NOT DISTINCT FROM OLD.items
       AND NEW.amount_usd IS NOT DISTINCT FROM OLD.amount_usd
       AND NEW.amount_base IS NOT DISTINCT FROM OLD.amount_base
       AND NEW.tax_data IS NOT DISTINCT FROM OLD.tax_data
       AND NEW.exchange_rate IS NOT DISTINCT FROM OLD.exchange_rate
       AND NEW.currency_local IS NOT DISTINCT FROM OLD.currency_local
       AND NEW.parent_invoice_id IS NOT DISTINCT FROM OLD.parent_invoice_id
       AND NEW.invoice_number IS NOT DISTINCT FROM OLD.invoice_number THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'credit_note_immutable: credit note % cannot be updated once issued; issue a further correcting document instead',
      coalesce(OLD.invoice_number, OLD.id::text) USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.retire_money_document_set(_invoice uuid, _credit_note uuid, _receipt uuid, _reason text)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE
  v_inv public.invoices; v_cn public.invoices; v_rec public.receipts; v_dep bigint;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Only a platform admin may retire money documents';
  END IF;
  IF coalesce(btrim(_reason), '') = '' THEN RAISE EXCEPTION 'A reason is required'; END IF;

  SELECT * INTO v_inv FROM public.invoices WHERE id = _invoice AND coalesce(is_deleted,false) = false;
  SELECT * INTO v_cn  FROM public.invoices WHERE id = _credit_note AND coalesce(is_deleted,false) = false;
  SELECT * INTO v_rec FROM public.receipts WHERE id = _receipt AND coalesce(is_deleted,false) = false;
  IF v_inv.id IS NULL OR v_cn.id IS NULL OR v_rec.id IS NULL THEN
    RAISE EXCEPTION 'One or more of the three documents no longer exists as an active row — nothing was changed';
  END IF;
  IF v_rec.invoice_id <> v_inv.id OR coalesce(v_cn.parent_invoice_id, v_cn.id) <> v_inv.id THEN
    RAISE EXCEPTION 'These three documents are not one linked set — refusing';
  END IF;

  v_dep :=
      (SELECT count(*) FROM public.credit_applications ca WHERE ca.invoice_id IN (_invoice, _credit_note))
    + (SELECT count(*) FROM public.credit_lots cl WHERE cl.source_invoice_id IN (_invoice, _credit_note))
    + (SELECT count(*) FROM public.contribution_claims cc WHERE cc.invoice_id IN (_invoice, _credit_note))
    + (SELECT count(*) FROM public.contribution_postings cp WHERE cp.receipt_id = _receipt)
    + (SELECT count(*) FROM public.invoices ch WHERE ch.parent_invoice_id = _invoice AND ch.id <> _credit_note AND coalesce(ch.is_deleted,false) = false)
    + (SELECT count(*) FROM public.receipts r WHERE r.invoice_id IN (_invoice, _credit_note) AND r.id <> _receipt AND coalesce(r.is_deleted,false) = false);
  IF v_dep > 0 THEN RAISE EXCEPTION 'Refusing: % money row(s) still depend on this set', v_dep; END IF;

  -- D1i: invoices FIRST, so receipt-side sync sees is_deleted = true and returns early.
  UPDATE public.invoices
     SET status = 'retired', is_deleted = true, deleted_at = now(), deleted_by = auth.uid()
   WHERE id IN (_credit_note, _invoice);

  UPDATE public.receipts
     SET is_deleted = true, deleted_at = now(), deleted_by = auth.uid()
   WHERE id = _receipt;

  INSERT INTO public.audit_logs (action, target_type, target_id, target_name, user_id, details, old_value, severity)
  VALUES ('money_document_set_retired', 'invoice', _invoice,
          coalesce(v_inv.invoice_number, v_inv.display_id, v_inv.id::text), auth.uid(), _reason,
          jsonb_build_object('invoice_id', _invoice, 'invoice_ref', coalesce(v_inv.invoice_number, v_inv.display_id),
            'invoice_amount', v_inv.amount_usd, 'credit_note_id', _credit_note,
            'credit_note_ref', coalesce(v_cn.invoice_number, v_cn.display_id), 'credit_note_amount', v_cn.amount_usd,
            'receipt_id', _receipt, 'receipt_ref', v_rec.reference_number, 'receipt_amount', v_rec.amount),
          'critical');

  RETURN jsonb_build_object('retired', jsonb_build_array(_invoice, _credit_note, _receipt), 'dependants', v_dep);
END;
$function$;

CREATE OR REPLACE FUNCTION public.void_unpaid_invoice(_invoice_id uuid, _reason text)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE v_inv public.invoices; v_n bigint;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Only a platform admin may void invoices';
  END IF;
  IF coalesce(btrim(_reason), '') = '' THEN RAISE EXCEPTION 'A reason is required'; END IF;

  SELECT * INTO v_inv FROM public.invoices WHERE id = _invoice_id AND coalesce(is_deleted,false) = false FOR UPDATE;
  IF v_inv.id IS NULL THEN RAISE EXCEPTION 'Invoice not found or already removed'; END IF;
  IF lower(coalesce(v_inv.type,'standard')) <> 'standard' THEN RAISE EXCEPTION 'Only standard invoices can be voided here'; END IF;
  IF lower(v_inv.status) NOT IN ('draft','sent','overdue','cancelled') THEN
    RAISE EXCEPTION 'Only unpaid invoices may be voided (status %)', v_inv.status;
  END IF;

  v_n := (SELECT count(*) FROM public.receipts WHERE invoice_id = _invoice_id AND coalesce(is_deleted,false) = false)
       + (SELECT count(*) FROM public.invoices WHERE parent_invoice_id = _invoice_id AND coalesce(is_deleted,false) = false)
       + (SELECT count(*) FROM public.contribution_claims WHERE invoice_id = _invoice_id)
       + (SELECT count(*) FROM public.credit_applications WHERE invoice_id = _invoice_id)
       + (SELECT count(*) FROM public.credit_lots WHERE source_invoice_id = _invoice_id);
  IF v_n > 0 THEN RAISE EXCEPTION 'Refusing: % money row(s) depend on this invoice', v_n; END IF;

  UPDATE public.invoices
     SET status = 'retired', is_deleted = true, deleted_at = now(), deleted_by = auth.uid()
   WHERE id = _invoice_id;

  INSERT INTO public.audit_logs (action, target_type, target_id, target_name, user_id, details, old_value, severity)
  VALUES ('invoice_voided_unpaid', 'invoice', _invoice_id,
          coalesce(v_inv.invoice_number, v_inv.display_id, v_inv.id::text), auth.uid(), _reason,
          jsonb_build_object('previous_status', v_inv.status, 'amount_usd', v_inv.amount_usd,
                             'amount_base', v_inv.amount_base, 'currency', v_inv.currency_local),
          'critical');
  RETURN jsonb_build_object('voided', _invoice_id, 'previous_status', v_inv.status);
END;
$function$;
REVOKE ALL ON FUNCTION public.void_unpaid_invoice(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.void_unpaid_invoice(uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.invoice_transition_selftest()
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE _id uuid; _res jsonb := '[]'::jsonb; _locked boolean; _bal numeric; PROBE_PREFIX text := 'SELFTEST-';
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'admin only'; END IF;

  INSERT INTO public.invoices (user_id, status, type, invoice_number, display_id, patient_name, currency_local, exchange_rate, amount_usd, balance_due, items)
  VALUES (auth.uid(), 'draft','standard', PROBE_PREFIX || gen_random_uuid()::text, 'SELFTEST','SELFTEST', 'INR', 1, 100, 100, '[{"description":"probe","qty":1,"rate":100}]'::jsonb)
  RETURNING id INTO _id;

  BEGIN UPDATE public.invoices SET status='sent' WHERE id=_id;
    _res := _res || jsonb_build_object('test','draft->sent (legal)','result','ALLOWED as expected');
  EXCEPTION WHEN others THEN _res := _res || jsonb_build_object('test','draft->sent (legal)','result','UNEXPECTED BLOCK: '||SQLERRM); END;

  BEGIN UPDATE public.invoices SET items='[{"description":"probe2","qty":2,"rate":100}]'::jsonb WHERE id=_id;
    _res := _res || jsonb_build_object('test','edit items while sent (legal)','result','ALLOWED as expected');
  EXCEPTION WHEN others THEN _res := _res || jsonb_build_object('test','edit items while sent (legal)','result','UNEXPECTED BLOCK: '||SQLERRM); END;

  BEGIN UPDATE public.invoices SET status='approved' WHERE id=_id;
    _res := _res || jsonb_build_object('test','standard sent->approved (illegal)','result','FAIL: allowed');
  EXCEPTION WHEN others THEN _res := _res || jsonb_build_object('test','standard sent->approved (illegal)','result','BLOCKED as expected'); END;

  BEGIN UPDATE public.invoices SET status='paid', balance_due=0 WHERE id=_id;
    _res := _res || jsonb_build_object('test','sent->paid + balance_due (legal)','result','ALLOWED as expected');
  EXCEPTION WHEN others THEN _res := _res || jsonb_build_object('test','sent->paid + balance_due (legal)','result','UNEXPECTED BLOCK: '||SQLERRM); END;

  SELECT is_locked INTO _locked FROM public.invoices WHERE id=_id;
  _res := _res || jsonb_build_object('test','auto-lock on entering paid','result', CASE WHEN _locked THEN 'is_locked=true as expected' ELSE 'FAIL: still unlocked' END);

  BEGIN UPDATE public.invoices SET status='sent' WHERE id=_id;
    _res := _res || jsonb_build_object('test','paid->sent reopen (illegal)','result','FAIL: allowed');
  EXCEPTION WHEN others THEN _res := _res || jsonb_build_object('test','paid->sent reopen (illegal)','result','BLOCKED as expected'); END;

  BEGIN UPDATE public.invoices SET items='[{"description":"tampered","qty":9,"rate":999}]'::jsonb WHERE id=_id;
    _res := _res || jsonb_build_object('test','edit items on paid (illegal)','result','FAIL: allowed');
  EXCEPTION WHEN others THEN _res := _res || jsonb_build_object('test','edit items on paid (illegal)','result','BLOCKED as expected'); END;

  BEGIN UPDATE public.invoices SET tax_data='{"tampered":true}'::jsonb WHERE id=_id;
    _res := _res || jsonb_build_object('test','edit tax_data on paid (illegal)','result','FAIL: allowed');
  EXCEPTION WHEN others THEN _res := _res || jsonb_build_object('test','edit tax_data on paid (illegal)','result','BLOCKED as expected'); END;

  BEGIN UPDATE public.invoices SET balance_due = -250 WHERE id=_id;
    SELECT balance_due INTO _bal FROM public.invoices WHERE id=_id;
    _res := _res || jsonb_build_object('test','overpayment credit on paid (deliberate)','result','ALLOWED as expected, balance_due='||_bal::text);
  EXCEPTION WHEN others THEN _res := _res || jsonb_build_object('test','overpayment credit on paid (deliberate)','result','FAIL BLOCKED: '||SQLERRM); END;

  BEGIN PERFORM set_config('app.invoice_override','on', true);
    UPDATE public.invoices SET status='cancelled' WHERE id=_id;
    _res := _res || jsonb_build_object('test','paid->cancelled with old override setting (must be ignored)','result','FAIL: bypass still works');
  EXCEPTION WHEN others THEN _res := _res || jsonb_build_object('test','paid->cancelled with old override setting (must be ignored)','result','BLOCKED as expected'); END;
  PERFORM set_config('app.invoice_override','', true);

  BEGIN UPDATE public.invoices SET status='retired', is_deleted=true, items='[]'::jsonb WHERE id=_id;
    _res := _res || jsonb_build_object('test','retire while changing items (illegal)','result','FAIL: allowed');
  EXCEPTION WHEN others THEN _res := _res || jsonb_build_object('test','retire while changing items (illegal)','result','BLOCKED as expected'); END;

  BEGIN UPDATE public.invoices SET status='retired', is_deleted=true, deleted_at=now() WHERE id=_id;
    _res := _res || jsonb_build_object('test','paid->retired, no money change (legal)','result','ALLOWED as expected');
  EXCEPTION WHEN others THEN _res := _res || jsonb_build_object('test','paid->retired, no money change (legal)','result','UNEXPECTED BLOCK: '||SQLERRM); END;

  BEGIN UPDATE public.invoices SET notes='x' WHERE id=_id;
    _res := _res || jsonb_build_object('test','edit a retired row (illegal)','result','FAIL: allowed');
  EXCEPTION WHEN others THEN _res := _res || jsonb_build_object('test','edit a retired row (illegal)','result','BLOCKED as expected'); END;

  BEGIN DELETE FROM public.invoices WHERE id=_id;
    _res := _res || jsonb_build_object('test','hard delete (illegal)','result','FAIL: allowed');
  EXCEPTION WHEN others THEN _res := _res || jsonb_build_object('test','hard delete (illegal)','result','BLOCKED as expected'); END;

  INSERT INTO public.invoices (user_id, status, type, invoice_number, display_id, patient_name, currency_local, exchange_rate, amount_usd, balance_due, items)
  VALUES (auth.uid(), 'sent','estimate', PROBE_PREFIX || gen_random_uuid()::text, 'SELFTEST','SELFTEST', 'INR', 1, 100, 100, '[{"description":"probe","qty":1,"rate":100}]'::jsonb)
  RETURNING id INTO _id;

  BEGIN UPDATE public.invoices SET status='approved', items='[{"description":"selected","qty":1,"rate":100}]'::jsonb WHERE id=_id;
    _res := _res || jsonb_build_object('test','estimate sent->approved + items rewrite (legal)','result','ALLOWED as expected');
  EXCEPTION WHEN others THEN _res := _res || jsonb_build_object('test','estimate sent->approved + items rewrite (legal)','result','UNEXPECTED BLOCK: '||SQLERRM); END;

  BEGIN UPDATE public.invoices SET status='rejected' WHERE id=_id;
    _res := _res || jsonb_build_object('test','approved estimate -> rejected (illegal)','result','FAIL: allowed');
  EXCEPTION WHEN others THEN _res := _res || jsonb_build_object('test','approved estimate -> rejected (illegal)','result','BLOCKED as expected'); END;

  -- Cleanup through a legal transition only: retire + soft-delete the probes.
  UPDATE public.invoices SET status='retired', is_deleted=true, deleted_at=now(), deleted_by=auth.uid()
   WHERE invoice_number LIKE PROBE_PREFIX || '%' AND lower(coalesce(status,'')) <> 'retired';

  RETURN jsonb_build_object('ran_at', now(),
    'active_scratch_rows_remaining', (SELECT count(*) FROM public.invoices WHERE invoice_number LIKE PROBE_PREFIX || '%' AND coalesce(is_deleted,false) = false),
    'results', _res);
END;
$function$;

CREATE OR REPLACE FUNCTION public.credit_note_selftest()
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE
  _res jsonb := '[]'::jsonb; _paid uuid; _draft uuid; _before jsonb; _after jsonb; _cn jsonb; _cn_id uuid;
  _counter_before integer; PROBE text := 'CNTEST-';
  _keys text[] := ARRAY['status','balance_due','is_locked','updated_at'];
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'admin only'; END IF;

  SELECT last_value INTO _counter_before FROM public.document_counters WHERE prefix = 'CN' AND year = extract(year from now())::int;

  INSERT INTO public.invoices (user_id, status, type, invoice_number, display_id, patient_name, currency_local, exchange_rate, amount_usd, balance_due, items)
  VALUES (auth.uid(), 'sent','standard', PROBE || gen_random_uuid()::text, 'CNTEST','CNTEST', 'INR', 1, 1000, 1000, '[{"description":"probe","qty":1,"rate":1000}]'::jsonb)
  RETURNING id INTO _paid;
  UPDATE public.invoices SET status='paid', balance_due=0 WHERE id=_paid;

  SELECT to_jsonb(i) - _keys INTO _before FROM public.invoices i WHERE id=_paid;

  BEGIN _cn := public.issue_credit_note(_paid, 400, 'partial return'); _cn_id := (_cn->>'credit_note_id')::uuid;
    _res := _res || jsonb_build_object('test','credit note against a paid invoice (legal)','result','ALLOWED as expected','detail', _cn);
  EXCEPTION WHEN others THEN _res := _res || jsonb_build_object('test','credit note against a paid invoice (legal)','result','UNEXPECTED BLOCK: '||SQLERRM); END;

  SELECT to_jsonb(i) - _keys INTO _after FROM public.invoices i WHERE id=_paid;
  _res := _res || jsonb_build_object('test','original invoice byte-identical (money columns + identity)',
            'result', CASE WHEN md5(_before::text) = md5(_after::text) THEN 'IDENTICAL md5=' || md5(_after::text) ELSE 'FAIL: changed' END);

  BEGIN PERFORM public.issue_credit_note(_paid, 700, 'over-credit');
    _res := _res || jsonb_build_object('test','over-credit (illegal)','result','FAIL: allowed');
  EXCEPTION WHEN others THEN _res := _res || jsonb_build_object('test','over-credit (illegal)','result','BLOCKED as expected: '||SQLERRM); END;

  INSERT INTO public.invoices (user_id, status, type, invoice_number, display_id, patient_name, currency_local, exchange_rate, amount_usd, balance_due, items)
  VALUES (auth.uid(), 'draft','standard', PROBE || gen_random_uuid()::text, 'CNTEST','CNTEST', 'INR', 1, 500, 500, '[{"description":"probe","qty":1,"rate":500}]'::jsonb)
  RETURNING id INTO _draft;

  BEGIN PERFORM public.issue_credit_note(_draft, 100, 'credit a draft');
    _res := _res || jsonb_build_object('test','credit a draft (illegal)','result','FAIL: allowed');
  EXCEPTION WHEN others THEN _res := _res || jsonb_build_object('test','credit a draft (illegal)','result','BLOCKED as expected: '||SQLERRM); END;

  BEGIN UPDATE public.invoices SET amount_usd = -1 WHERE id = _cn_id;
    _res := _res || jsonb_build_object('test','edit an issued credit note (illegal)','result','FAIL: allowed');
  EXCEPTION WHEN others THEN _res := _res || jsonb_build_object('test','edit an issued credit note (illegal)','result','BLOCKED as expected: '||SQLERRM); END;

  BEGIN PERFORM set_config('app.invoice_override','on', true);
    INSERT INTO public.invoices (user_id, status, type, invoice_number, display_id, patient_name, currency_local, exchange_rate, amount_usd, balance_due, items)
    VALUES (auth.uid(), 'issued','credit_note', PROBE || gen_random_uuid()::text, 'CNTEST','CNTEST', 'INR', 1, -50, 0, '[]'::jsonb);
    _res := _res || jsonb_build_object('test','hand-written credit note with old override setting (illegal)','result','FAIL: allowed');
  EXCEPTION WHEN others THEN _res := _res || jsonb_build_object('test','hand-written credit note with old override setting (illegal)','result','BLOCKED as expected: '||SQLERRM); END;
  PERFORM set_config('app.invoice_override','', true);

  -- Cleanup through legal transitions only. Credit note first, then its parents.
  UPDATE public.invoices SET status='retired', is_deleted=true, deleted_at=now(), deleted_by=auth.uid()
   WHERE parent_invoice_id IN (_paid, _draft) AND lower(coalesce(status,'')) <> 'retired';
  UPDATE public.invoices SET status='retired', is_deleted=true, deleted_at=now(), deleted_by=auth.uid()
   WHERE id IN (_paid, _draft) AND lower(coalesce(status,'')) <> 'retired';

  -- Probe CN numbers are consumed; rewinding is only safe when no real CN was issued meanwhile.
  IF _counter_before IS NULL THEN
    DELETE FROM public.document_counters WHERE prefix='CN' AND year = extract(year from now())::int;
  ELSE
    UPDATE public.document_counters SET last_value = _counter_before WHERE prefix='CN' AND year = extract(year from now())::int;
  END IF;

  RETURN jsonb_build_object('ran_at', now(),
    'active_scratch_rows_remaining', (SELECT count(*) FROM public.invoices WHERE (invoice_number LIKE PROBE || '%' OR display_id = 'CNTEST') AND coalesce(is_deleted,false) = false),
    'cn_counter_restored_to', coalesce(_counter_before, 0),
    'results', _res);
END;
$function$;