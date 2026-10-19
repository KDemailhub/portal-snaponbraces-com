CREATE OR REPLACE FUNCTION public.auto_create_invoice_on_job_completion()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path=public
AS $$
BEGIN
  -- Production is fulfilment, not a second sale. Case conversion owns the
  -- case-service invoice, its supplying-lab issuer, approved item prices,
  -- taxes, buyer snapshot and frozen FX. Reconstructing it here loses that
  -- authority and duplicates charges when multiple jobs fulfil one case.
  -- Standalone jobs carry no authorised monetary payload: their billing is
  -- explicitly created through Billing, never a guessed zero-value invoice.
  -- Keep this trigger entry point for compatibility, without money writes.
  RETURN NEW;
END;
$$;
COMMENT ON FUNCTION public.auto_create_invoice_on_job_completion() IS 'Compatibility fulfilment trigger: never creates invoices. Case conversion owns case-service billing; standalone billing is explicit. Prevents duplicate charges and buyer-as-issuer fallback.';