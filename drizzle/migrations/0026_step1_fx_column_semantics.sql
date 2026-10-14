COMMENT ON COLUMN public.invoices.amount_usd IS
  'MISNAMED: grand total in currency_local (document currency). Not USD unless currency_local = USD.';
COMMENT ON COLUMN public.invoices.amount_base IS
  'Frozen USD snapshot = amount_usd / exchange_rate (1 USD = N local), set by invoices_freeze_fx. All roll-ups read this.';
ALTER TABLE public.invoices ALTER COLUMN amount_base SET DEFAULT 0;
ALTER TABLE public.invoices ALTER COLUMN amount_base SET NOT NULL;