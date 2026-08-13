-- ============================================================
-- Part I/K step 1: contribution ledger foundation (ADDITIVE ONLY)
-- No existing table is altered. Nothing reads or repricess existing invoices.
-- ============================================================

-- shared helpers ------------------------------------------------
CREATE OR REPLACE FUNCTION public.ledger_touch_updated_at()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN NEW.updated_at = now(); RETURN NEW; END; $$;

CREATE OR REPLACE FUNCTION public.ledger_block_mutation()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  RAISE EXCEPTION 'ledger_append_only: % rows cannot be updated or deleted; post a negative counter-entry instead', TG_TABLE_NAME;
END; $$;

CREATE OR REPLACE FUNCTION public.ledger_can_read()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.has_role(auth.uid(), 'admin')
      OR public.has_role(auth.uid(), 'clinic')
      OR public.has_role(auth.uid(), 'lab')
      OR public.has_role(auth.uid(), 'accounts');
$$;

CREATE OR REPLACE FUNCTION public.ledger_can_write()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.has_role(auth.uid(), 'admin');
$$;

-- 1. rate cards -------------------------------------------------
CREATE TABLE public.fee_schedules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid REFERENCES public.organisations(id) ON DELETE CASCADE,
  layer text NOT NULL CHECK (layer IN ('standard','negotiated','claim')),
  claim_type text CHECK (claim_type IN ('consultant_share','production_cost','material_consumption','vendor_charge','referral_fee','other')),
  party_entity_id uuid REFERENCES public.settings_entities(id) ON DELETE CASCADE,
  name text NOT NULL,
  currency text NOT NULL DEFAULT 'INR',
  effective_from date NOT NULL DEFAULT CURRENT_DATE,
  effective_to date,
  is_active boolean NOT NULL DEFAULT true,
  notes text,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fee_schedules_party_required CHECK (layer = 'standard' OR party_entity_id IS NOT NULL),
  CONSTRAINT fee_schedules_claim_layer CHECK (layer <> 'claim' OR claim_type IS NOT NULL)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.fee_schedules TO authenticated;
GRANT ALL ON public.fee_schedules TO service_role;
ALTER TABLE public.fee_schedules ENABLE ROW LEVEL SECURITY;
CREATE POLICY fee_schedules_read ON public.fee_schedules FOR SELECT TO authenticated USING (public.ledger_can_read());
CREATE POLICY fee_schedules_write ON public.fee_schedules FOR ALL TO authenticated USING (public.ledger_can_write()) WITH CHECK (public.ledger_can_write());
CREATE INDEX idx_fee_schedules_lookup ON public.fee_schedules (layer, party_entity_id, effective_from DESC);
CREATE INDEX idx_fee_schedules_org ON public.fee_schedules (org_id);
CREATE TRIGGER trg_fee_schedules_touch BEFORE UPDATE ON public.fee_schedules FOR EACH ROW EXECUTE FUNCTION public.ledger_touch_updated_at();

CREATE TABLE public.fee_schedule_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  schedule_id uuid NOT NULL REFERENCES public.fee_schedules(id) ON DELETE CASCADE,
  service_preset_id uuid REFERENCES public.presets(id) ON DELETE SET NULL,
  service_code text,
  service_label text,
  basis text NOT NULL CHECK (basis IN ('fixed','percent_of_collected','actual_cost','cost_plus')),
  amount numeric(14,2),
  percent numeric(9,4),
  tier_min numeric(14,2),
  tier_max numeric(14,2),
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fee_line_value_present CHECK (
    (basis = 'fixed' AND amount IS NOT NULL)
    OR (basis IN ('percent_of_collected','cost_plus') AND percent IS NOT NULL)
    OR (basis = 'actual_cost')
  ),
  CONSTRAINT fee_line_tier_order CHECK (tier_min IS NULL OR tier_max IS NULL OR tier_max > tier_min)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.fee_schedule_lines TO authenticated;
GRANT ALL ON public.fee_schedule_lines TO service_role;
ALTER TABLE public.fee_schedule_lines ENABLE ROW LEVEL SECURITY;
CREATE POLICY fee_lines_read ON public.fee_schedule_lines FOR SELECT TO authenticated USING (public.ledger_can_read());
CREATE POLICY fee_lines_write ON public.fee_schedule_lines FOR ALL TO authenticated USING (public.ledger_can_write()) WITH CHECK (public.ledger_can_write());
CREATE INDEX idx_fee_lines_schedule ON public.fee_schedule_lines (schedule_id);
CREATE INDEX idx_fee_lines_service ON public.fee_schedule_lines (service_preset_id);
CREATE TRIGGER trg_fee_lines_touch BEFORE UPDATE ON public.fee_schedule_lines FOR EACH ROW EXECUTE FUNCTION public.ledger_touch_updated_at();

-- 2. per-party finance terms (all the "either of these" answers live here)
CREATE TABLE public.party_finance_terms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid REFERENCES public.organisations(id) ON DELETE CASCADE,
  party_entity_id uuid NOT NULL REFERENCES public.settings_entities(id) ON DELETE CASCADE,
  share_model text NOT NULL DEFAULT 'flat' CHECK (share_model IN ('flat','per_service','tiered')),
  flat_percent numeric(9,4),
  accrual_grain text NOT NULL DEFAULT 'invoice' CHECK (accrual_grain IN ('invoice','procedure')),
  payout_cycle text NOT NULL DEFAULT 'monthly' CHECK (payout_cycle IN ('weekly','fortnightly','monthly','quarterly','manual')),
  approver_entity_id uuid REFERENCES public.settings_entities(id) ON DELETE SET NULL,
  approver_user_id uuid,
  tds_percent numeric(9,4) NOT NULL DEFAULT 0,
  tds_timing text NOT NULL DEFAULT 'at_payout' CHECK (tds_timing IN ('at_payout','at_accrual','none')),
  gst_liability text NOT NULL DEFAULT 'party' CHECK (gst_liability IN ('party','organisation','none')),
  cost_treatment text NOT NULL DEFAULT 'per_case' CHECK (cost_treatment IN ('per_case','total_income','separate')),
  material_attribution text NOT NULL DEFAULT 'job' CHECK (material_attribution IN ('job','overhead','job_else_overhead')),
  credit_expiry_days integer NOT NULL DEFAULT 365,
  advance_refundable_to text NOT NULL DEFAULT 'cash_or_credit' CHECK (advance_refundable_to IN ('cash_or_credit','credit_only')),
  is_active boolean NOT NULL DEFAULT true,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT party_terms_flat_percent CHECK (share_model <> 'flat' OR flat_percent IS NOT NULL)
);
CREATE UNIQUE INDEX idx_party_terms_unique ON public.party_finance_terms (party_entity_id) WHERE is_active;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.party_finance_terms TO authenticated;
GRANT ALL ON public.party_finance_terms TO service_role;
ALTER TABLE public.party_finance_terms ENABLE ROW LEVEL SECURITY;
CREATE POLICY party_terms_read ON public.party_finance_terms FOR SELECT TO authenticated USING (public.ledger_can_read());
CREATE POLICY party_terms_write ON public.party_finance_terms FOR ALL TO authenticated USING (public.ledger_can_write()) WITH CHECK (public.ledger_can_write());
CREATE TRIGGER trg_party_terms_touch BEFORE UPDATE ON public.party_finance_terms FOR EACH ROW EXECUTE FUNCTION public.ledger_touch_updated_at();

-- 3. claim types enabled per organisation
CREATE TABLE public.org_claim_types (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  claim_type text NOT NULL CHECK (claim_type IN ('consultant_share','production_cost','material_consumption','vendor_charge','referral_fee','other')),
  is_enabled boolean NOT NULL DEFAULT true,
  config jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, claim_type)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.org_claim_types TO authenticated;
GRANT ALL ON public.org_claim_types TO service_role;
ALTER TABLE public.org_claim_types ENABLE ROW LEVEL SECURITY;
CREATE POLICY org_claim_types_read ON public.org_claim_types FOR SELECT TO authenticated USING (public.ledger_can_read());
CREATE POLICY org_claim_types_write ON public.org_claim_types FOR ALL TO authenticated USING (public.ledger_can_write()) WITH CHECK (public.ledger_can_write());
CREATE TRIGGER trg_org_claim_types_touch BEFORE UPDATE ON public.org_claim_types FOR EACH ROW EXECUTE FUNCTION public.ledger_touch_updated_at();

-- 4. claims: rate + identity FROZEN at the moment work is recorded
CREATE TABLE public.contribution_claims (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid REFERENCES public.organisations(id) ON DELETE SET NULL,
  claim_type text NOT NULL CHECK (claim_type IN ('consultant_share','production_cost','material_consumption','vendor_charge','referral_fee','other')),
  party_entity_id uuid REFERENCES public.settings_entities(id) ON DELETE SET NULL,
  party_name_snapshot text NOT NULL,
  party_kind_snapshot text,
  basis text NOT NULL CHECK (basis IN ('fixed','percent_of_collected','actual_cost','cost_plus')),
  rate_percent numeric(9,4),
  rate_amount numeric(14,2),
  rate_source_schedule_id uuid REFERENCES public.fee_schedules(id) ON DELETE SET NULL,
  rate_source_line_id uuid REFERENCES public.fee_schedule_lines(id) ON DELETE SET NULL,
  rate_frozen_at timestamptz NOT NULL DEFAULT now(),
  rate_effective_on date NOT NULL,
  source_type text NOT NULL CHECK (source_type IN ('invoice','procedure_record','production_job','inventory_transaction','expense','vendor_order','manual')),
  source_id uuid,
  patient_id uuid,
  invoice_id uuid REFERENCES public.invoices(id) ON DELETE SET NULL,
  production_job_id uuid REFERENCES public.production_jobs(id) ON DELETE SET NULL,
  currency text NOT NULL DEFAULT 'INR',
  billed_base numeric(14,2) NOT NULL DEFAULT 0,
  cost_amount numeric(14,2),
  state text NOT NULL DEFAULT 'shadow' CHECK (state IN ('shadow','active','settled','void')),
  cost_treatment text NOT NULL DEFAULT 'per_case' CHECK (cost_treatment IN ('per_case','total_income','separate')),
  notes text,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT claim_rate_present CHECK (rate_percent IS NOT NULL OR rate_amount IS NOT NULL OR basis = 'actual_cost')
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.contribution_claims TO authenticated;
GRANT ALL ON public.contribution_claims TO service_role;
ALTER TABLE public.contribution_claims ENABLE ROW LEVEL SECURITY;
CREATE POLICY claims_read ON public.contribution_claims FOR SELECT TO authenticated USING (public.ledger_can_read());
CREATE POLICY claims_write ON public.contribution_claims FOR ALL TO authenticated USING (public.ledger_can_write()) WITH CHECK (public.ledger_can_write());
CREATE INDEX idx_claims_party ON public.contribution_claims (party_entity_id, claim_type);
CREATE INDEX idx_claims_invoice ON public.contribution_claims (invoice_id);
CREATE INDEX idx_claims_job ON public.contribution_claims (production_job_id);
CREATE INDEX idx_claims_patient ON public.contribution_claims (patient_id);
CREATE INDEX idx_claims_source ON public.contribution_claims (source_type, source_id);
CREATE INDEX idx_claims_state ON public.contribution_claims (state);
CREATE TRIGGER trg_claims_touch BEFORE UPDATE ON public.contribution_claims FOR EACH ROW EXECUTE FUNCTION public.ledger_touch_updated_at();

-- frozen rate is immutable once written
CREATE OR REPLACE FUNCTION public.claims_protect_frozen_rate()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.rate_percent IS DISTINCT FROM OLD.rate_percent
     OR NEW.rate_amount IS DISTINCT FROM OLD.rate_amount
     OR NEW.basis IS DISTINCT FROM OLD.basis
     OR NEW.rate_frozen_at IS DISTINCT FROM OLD.rate_frozen_at
     OR NEW.party_name_snapshot IS DISTINCT FROM OLD.party_name_snapshot THEN
    RAISE EXCEPTION 'claim_rate_frozen: the rate and party snapshot on a claim cannot be changed; void this claim and raise a new one';
  END IF;
  RETURN NEW;
END; $$;
CREATE TRIGGER trg_claims_frozen BEFORE UPDATE ON public.contribution_claims FOR EACH ROW EXECUTE FUNCTION public.claims_protect_frozen_rate();

-- 5. postings: append-only, accrual on CLEARED CASH delta
CREATE TABLE public.contribution_postings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  claim_id uuid NOT NULL REFERENCES public.contribution_claims(id) ON DELETE RESTRICT,
  posting_type text NOT NULL CHECK (posting_type IN ('accrual','reversal','payout','tds','adjustment')),
  amount numeric(14,2) NOT NULL,
  currency text NOT NULL DEFAULT 'INR',
  cleared_cash_at_posting numeric(14,2) NOT NULL DEFAULT 0,
  cleared_cash_delta numeric(14,2) NOT NULL DEFAULT 0,
  receipt_id uuid REFERENCES public.receipts(id) ON DELETE SET NULL,
  reverses_posting_id uuid REFERENCES public.contribution_postings(id) ON DELETE RESTRICT,
  period_start date,
  period_end date,
  is_shadow boolean NOT NULL DEFAULT true,
  posted_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  notes text,
  CONSTRAINT posting_reversal_negative CHECK (posting_type <> 'reversal' OR amount <= 0),
  CONSTRAINT posting_accrual_nonneg CHECK (posting_type <> 'accrual' OR amount >= 0)
);
GRANT SELECT, INSERT ON public.contribution_postings TO authenticated;
GRANT ALL ON public.contribution_postings TO service_role;
ALTER TABLE public.contribution_postings ENABLE ROW LEVEL SECURITY;
CREATE POLICY postings_read ON public.contribution_postings FOR SELECT TO authenticated USING (public.ledger_can_read());
CREATE POLICY postings_insert ON public.contribution_postings FOR INSERT TO authenticated WITH CHECK (public.ledger_can_write());
CREATE INDEX idx_postings_claim ON public.contribution_postings (claim_id, posted_at);
CREATE INDEX idx_postings_receipt ON public.contribution_postings (receipt_id);
CREATE INDEX idx_postings_period ON public.contribution_postings (period_start, period_end);
CREATE INDEX idx_postings_shadow ON public.contribution_postings (is_shadow);
CREATE TRIGGER trg_postings_no_update BEFORE UPDATE ON public.contribution_postings FOR EACH ROW EXECUTE FUNCTION public.ledger_block_mutation();
CREATE TRIGGER trg_postings_no_delete BEFORE DELETE ON public.contribution_postings FOR EACH ROW EXECUTE FUNCTION public.ledger_block_mutation();

-- 6. credit wallet: FIFO lots with expiry + anti-cycle guard
CREATE TABLE public.credit_lots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid REFERENCES public.organisations(id) ON DELETE SET NULL,
  party_entity_id uuid REFERENCES public.settings_entities(id) ON DELETE SET NULL,
  patient_id uuid,
  source text NOT NULL CHECK (source IN ('advance','overpayment','refund_as_credit','refinement','goodwill')),
  original_amount numeric(14,2) NOT NULL CHECK (original_amount > 0),
  remaining_amount numeric(14,2) NOT NULL CHECK (remaining_amount >= 0),
  currency text NOT NULL DEFAULT 'INR',
  source_invoice_id uuid REFERENCES public.invoices(id) ON DELETE SET NULL,
  source_receipt_id uuid REFERENCES public.receipts(id) ON DELETE SET NULL,
  issued_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz,
  refundable_to_cash boolean NOT NULL DEFAULT false,
  is_void boolean NOT NULL DEFAULT false,
  notes text,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT credit_remaining_within_original CHECK (remaining_amount <= original_amount)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.credit_lots TO authenticated;
GRANT ALL ON public.credit_lots TO service_role;
ALTER TABLE public.credit_lots ENABLE ROW LEVEL SECURITY;
CREATE POLICY credit_lots_read ON public.credit_lots FOR SELECT TO authenticated USING (public.ledger_can_read());
CREATE POLICY credit_lots_write ON public.credit_lots FOR ALL TO authenticated USING (public.ledger_can_write()) WITH CHECK (public.ledger_can_write());
CREATE INDEX idx_credit_lots_fifo ON public.credit_lots (party_entity_id, issued_at) WHERE NOT is_void;
CREATE INDEX idx_credit_lots_patient ON public.credit_lots (patient_id);
CREATE INDEX idx_credit_lots_source_invoice ON public.credit_lots (source_invoice_id);
CREATE TRIGGER trg_credit_lots_touch BEFORE UPDATE ON public.credit_lots FOR EACH ROW EXECUTE FUNCTION public.ledger_touch_updated_at();

CREATE TABLE public.credit_applications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lot_id uuid NOT NULL REFERENCES public.credit_lots(id) ON DELETE RESTRICT,
  invoice_id uuid REFERENCES public.invoices(id) ON DELETE SET NULL,
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  applied_at timestamptz NOT NULL DEFAULT now(),
  applied_by uuid,
  is_shadow boolean NOT NULL DEFAULT true,
  notes text
);
GRANT SELECT, INSERT ON public.credit_applications TO authenticated;
GRANT ALL ON public.credit_applications TO service_role;
ALTER TABLE public.credit_applications ENABLE ROW LEVEL SECURITY;
CREATE POLICY credit_apps_read ON public.credit_applications FOR SELECT TO authenticated USING (public.ledger_can_read());
CREATE POLICY credit_apps_insert ON public.credit_applications FOR INSERT TO authenticated WITH CHECK (public.ledger_can_write());
CREATE INDEX idx_credit_apps_lot ON public.credit_applications (lot_id);
CREATE INDEX idx_credit_apps_invoice ON public.credit_applications (invoice_id);
CREATE TRIGGER trg_credit_apps_no_update BEFORE UPDATE ON public.credit_applications FOR EACH ROW EXECUTE FUNCTION public.ledger_block_mutation();
CREATE TRIGGER trg_credit_apps_no_delete BEFORE DELETE ON public.credit_applications FOR EACH ROW EXECUTE FUNCTION public.ledger_block_mutation();

-- anti-cycle: a credit can never be applied back to the invoice that created it,
-- cannot exceed what the lot has left, and cannot be used once expired or void.
CREATE OR REPLACE FUNCTION public.credit_application_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
DECLARE lot public.credit_lots;
BEGIN
  SELECT * INTO lot FROM public.credit_lots WHERE id = NEW.lot_id FOR UPDATE;
  IF lot IS NULL THEN
    RAISE EXCEPTION 'credit_lot_missing';
  END IF;
  IF lot.is_void THEN
    RAISE EXCEPTION 'credit_lot_void: this credit lot has been voided';
  END IF;
  IF lot.expires_at IS NOT NULL AND lot.expires_at < now() THEN
    RAISE EXCEPTION 'credit_lot_expired: this credit expired on %', lot.expires_at::date;
  END IF;
  IF NEW.invoice_id IS NOT NULL AND lot.source_invoice_id IS NOT NULL AND NEW.invoice_id = lot.source_invoice_id THEN
    RAISE EXCEPTION 'credit_cycle_blocked: a credit cannot be applied to the invoice that created it';
  END IF;
  IF NEW.amount > lot.remaining_amount THEN
    RAISE EXCEPTION 'credit_over_apply: % exceeds the % remaining on this credit lot', NEW.amount, lot.remaining_amount;
  END IF;
  UPDATE public.credit_lots
     SET remaining_amount = remaining_amount - NEW.amount, updated_at = now()
   WHERE id = NEW.lot_id;
  RETURN NEW;
END; $$;
CREATE TRIGGER trg_credit_app_guard BEFORE INSERT ON public.credit_applications FOR EACH ROW EXECUTE FUNCTION public.credit_application_guard();

-- 7. seed claim types for the existing default organisation (all enabled, shadow mode)
INSERT INTO public.org_claim_types (org_id, claim_type, is_enabled)
SELECT o.id, ct, true
FROM public.organisations o
CROSS JOIN (VALUES ('consultant_share'),('production_cost'),('material_consumption'),('vendor_charge'),('referral_fee'),('other')) AS t(ct)
ON CONFLICT (org_id, claim_type) DO NOTHING;