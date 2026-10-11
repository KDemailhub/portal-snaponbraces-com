ALTER TABLE public.organisations
  ADD COLUMN IF NOT EXISTS invoice_prefix text,
  ADD COLUMN IF NOT EXISTS legal_name text,
  ADD COLUMN IF NOT EXISTS tax_identifier text,
  ADD COLUMN IF NOT EXISTS billing_address text,
  ADD COLUMN IF NOT EXISTS invoice_footer text;

ALTER TABLE public.organisations DROP CONSTRAINT IF EXISTS organisations_invoice_prefix_format;
ALTER TABLE public.organisations ADD CONSTRAINT organisations_invoice_prefix_format
  CHECK (invoice_prefix IS NULL OR invoice_prefix ~ '^[A-Z0-9]{2,8}$');
CREATE UNIQUE INDEX IF NOT EXISTS organisations_invoice_prefix_uq ON public.organisations (invoice_prefix) WHERE invoice_prefix IS NOT NULL AND invoice_prefix <> 'INV' AND invoice_prefix <> 'EST';

ALTER TABLE public.invoices ADD COLUMN IF NOT EXISTS issuer_org_id uuid REFERENCES public.organisations(id);
CREATE INDEX IF NOT EXISTS invoices_issuer_org_idx ON public.invoices (issuer_org_id);

-- Backfill issuer from the project's clinic organisation
UPDATE public.invoices i SET issuer_org_id = public.project_org_id(i.patient_id)
 WHERE i.issuer_org_id IS NULL AND i.patient_id IS NOT NULL;

-- Server assigns the issuer and the bill number on insert so numbers never collide across clinics.
CREATE OR REPLACE FUNCTION public.invoices_assign_issuer_number()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE _prefix text;
BEGIN
  IF NEW.issuer_org_id IS NULL AND NEW.patient_id IS NOT NULL THEN
    NEW.issuer_org_id := public.project_org_id(NEW.patient_id);
  END IF;
  -- Estimates keep their own EST series; only bills are renumbered.
  IF COALESCE(NEW.invoice_number, '') LIKE 'EST-%' THEN RETURN NEW; END IF;
  IF NEW.invoice_number IS NULL OR NEW.invoice_number = '' OR NEW.invoice_number ~ '^INV-[0-9]{4}-[0-9]+$' THEN
    SELECT o.invoice_prefix INTO _prefix FROM public.organisations o WHERE o.id = NEW.issuer_org_id;
    NEW.invoice_number := public.next_document_number(COALESCE(NULLIF(_prefix, ''), 'INV'));
    IF NEW.display_id IS NULL OR NEW.display_id ~ '^INV-[0-9]{4}-[0-9]+$' THEN
      NEW.display_id := NEW.invoice_number;
    END IF;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_invoices_assign_issuer_number ON public.invoices;
CREATE TRIGGER trg_invoices_assign_issuer_number BEFORE INSERT ON public.invoices
  FOR EACH ROW EXECUTE FUNCTION public.invoices_assign_issuer_number();

-- Issuer is frozen once the bill exists.
CREATE OR REPLACE FUNCTION public.invoices_freeze_issuer()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $$
BEGIN
  IF OLD.issuer_org_id IS NOT NULL AND NEW.issuer_org_id IS DISTINCT FROM OLD.issuer_org_id THEN
    RAISE EXCEPTION 'The issuing organisation of a bill cannot change' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_invoices_freeze_issuer ON public.invoices;
CREATE TRIGGER trg_invoices_freeze_issuer BEFORE UPDATE OF issuer_org_id ON public.invoices
  FOR EACH ROW EXECUTE FUNCTION public.invoices_freeze_issuer();

-- Org leads may edit their own billing identity (legal name, tax id, address, prefix, footer).
CREATE OR REPLACE FUNCTION public.update_org_billing_profile(_org uuid, _legal_name text, _tax_identifier text, _billing_address text, _invoice_prefix text, _invoice_footer text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NOT public.can_manage_org_prices(_org) THEN
    RAISE EXCEPTION 'Not allowed to edit this organisation''s billing details' USING ERRCODE = '42501';
  END IF;
  UPDATE public.organisations SET
    legal_name = NULLIF(trim(_legal_name), ''),
    tax_identifier = NULLIF(trim(_tax_identifier), ''),
    billing_address = NULLIF(trim(_billing_address), ''),
    invoice_prefix = NULLIF(upper(trim(_invoice_prefix)), ''),
    invoice_footer = NULLIF(trim(_invoice_footer), ''),
    updated_at = now()
  WHERE id = _org;
  INSERT INTO public.audit_logs(user_id, action, target_type, target_id, target_name, details)
  VALUES (auth.uid(), 'Organisation billing details updated', 'organisation', _org::text, _legal_name,
          'prefix=' || COALESCE(upper(trim(_invoice_prefix)), 'INV'));
END $$;
REVOKE ALL ON FUNCTION public.update_org_billing_profile(uuid,text,text,text,text,text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.update_org_billing_profile(uuid,text,text,text,text,text) TO authenticated;