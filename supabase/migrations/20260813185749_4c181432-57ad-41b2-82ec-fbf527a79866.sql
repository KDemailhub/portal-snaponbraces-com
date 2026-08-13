-- 1. Rate resolution (party card > claim-type card > standard card), effective-dated
CREATE OR REPLACE FUNCTION public.resolve_contribution_rate(
  _org uuid, _claim_type text, _party uuid, _on date
) RETURNS TABLE(basis text, percent numeric, amount numeric, schedule_id uuid, line_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT l.basis, l.percent, l.amount, s.id, l.id
  FROM public.fee_schedules s
  JOIN public.fee_schedule_lines l ON l.schedule_id = s.id
  WHERE s.is_active
    AND (s.org_id = _org OR s.org_id IS NULL)
    AND (s.claim_type = _claim_type OR s.layer = 'standard')
    AND (s.party_entity_id = _party OR s.party_entity_id IS NULL)
    AND s.effective_from <= _on
    AND (s.effective_to IS NULL OR s.effective_to >= _on)
    AND l.tier_min IS NULL AND l.tier_max IS NULL AND l.service_code IS NULL
  ORDER BY (s.party_entity_id IS NOT NULL) DESC,
           (s.claim_type IS NOT NULL) DESC,
           s.effective_from DESC
  LIMIT 1
$$;
REVOKE ALL ON FUNCTION public.resolve_contribution_rate(uuid, text, uuid, date) FROM anon, public;

-- 2. Shadow sync for one invoice
CREATE OR REPLACE FUNCTION public.shadow_sync_invoice(_invoice_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  inv record;
  org uuid;
  pat record;
  cleared numeric := 0;
  base numeric := 0;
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

  SELECT id INTO org FROM public.organisations WHERE is_default LIMIT 1;
  IF org IS NULL THEN RETURN; END IF;

  SELECT * INTO pat FROM public.patients WHERE id = inv.patient_id;
  base := COALESCE(NULLIF(inv.amount_base, 0), inv.amount_usd, 0);
  eff  := COALESCE(inv.created_at::date, CURRENT_DATE);

  SELECT COALESCE(SUM(COALESCE(NULLIF(amount_base, 0), amount, 0)), 0) INTO cleared
  FROM public.receipts WHERE invoice_id = _invoice_id AND is_deleted IS NOT TRUE;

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
        COALESCE(inv.currency_local, 'INR'), base, 'shadow',
        'auto shadow sync'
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
        'shadow sync'
      );
    END IF;
  END LOOP;
EXCEPTION WHEN OTHERS THEN
  -- Shadow accounting must never block a billing write.
  RAISE WARNING 'shadow_sync_invoice(%) failed: %', _invoice_id, SQLERRM;
END;
$$;
REVOKE ALL ON FUNCTION public.shadow_sync_invoice(uuid) FROM anon, public;

-- 3. Triggers
CREATE OR REPLACE FUNCTION public.trg_shadow_sync_invoice()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.shadow_sync_invoice(NEW.id);
  RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION public.trg_shadow_sync_receipt()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.shadow_sync_invoice(COALESCE(NEW.invoice_id, OLD.invoice_id));
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS shadow_sync_on_invoice ON public.invoices;
CREATE TRIGGER shadow_sync_on_invoice
AFTER INSERT OR UPDATE OF amount_base, amount_usd, patient_id, status, is_deleted ON public.invoices
FOR EACH ROW EXECUTE FUNCTION public.trg_shadow_sync_invoice();

DROP TRIGGER IF EXISTS shadow_sync_on_receipt ON public.receipts;
CREATE TRIGGER shadow_sync_on_receipt
AFTER INSERT OR UPDATE OR DELETE ON public.receipts
FOR EACH ROW EXECUTE FUNCTION public.trg_shadow_sync_receipt();

-- 4. One-time backfill (no-op while no rate cards exist)
DO $$
DECLARE i record;
BEGIN
  FOR i IN SELECT id FROM public.invoices WHERE is_deleted IS NOT TRUE LOOP
    PERFORM public.shadow_sync_invoice(i.id);
  END LOOP;
END $$;