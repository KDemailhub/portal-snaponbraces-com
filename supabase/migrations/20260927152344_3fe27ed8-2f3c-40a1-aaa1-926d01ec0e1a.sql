ALTER TABLE public.expenses
  ADD COLUMN IF NOT EXISTS fx_source text,
  ADD COLUMN IF NOT EXISTS fx_captured_at timestamptz;

COMMENT ON COLUMN public.expenses.fx_source IS 'Frozen provenance of the expense exchange rate, such as live market rate or entered manually.';
COMMENT ON COLUMN public.expenses.fx_captured_at IS 'Time at which the expense exchange rate was frozen.';

UPDATE public.expenses
SET fx_source = CASE
      WHEN COALESCE(currency, 'USD') = COALESCE(base_currency, 'USD') THEN 'base currency'
      ELSE 'historical stored rate'
    END,
    fx_captured_at = COALESCE(created_at, now())
WHERE fx_source IS NULL OR fx_captured_at IS NULL;