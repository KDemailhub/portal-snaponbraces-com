ALTER TABLE public.invoices
  ADD COLUMN IF NOT EXISTS place_of_supply_country text,
  ADD COLUMN IF NOT EXISTS place_of_supply_state_code text,
  ADD COLUMN IF NOT EXISTS is_export boolean,
  ADD COLUMN IF NOT EXISTS export_scheme text;

UPDATE public.invoices SET place_of_supply_country = 'UG', place_of_supply_state_code = NULL, is_export = false, export_scheme = NULL
 WHERE place_of_supply = 'Kampala' AND place_of_supply_country IS NULL;
UPDATE public.invoices SET place_of_supply_country = 'IN', place_of_supply_state_code = '27', is_export = false, export_scheme = NULL
 WHERE place_of_supply = 'Maharashtra' AND place_of_supply_country IS NULL;

ALTER TABLE public.invoices ALTER COLUMN is_export SET DEFAULT false;
UPDATE public.invoices SET is_export = false WHERE is_export IS NULL;
ALTER TABLE public.invoices ALTER COLUMN is_export SET NOT NULL;

ALTER TABLE public.invoices
  ADD CONSTRAINT invoices_pos_country_iso2 CHECK (place_of_supply_country IS NULL OR place_of_supply_country ~ '^[A-Z]{2}$'),
  ADD CONSTRAINT invoices_pos_state_code CHECK (
    place_of_supply_state_code IS NULL
    OR (place_of_supply_country = 'IN' AND place_of_supply_state_code ~ '^[0-9]{2}$')),
  ADD CONSTRAINT invoices_export_scheme CHECK (
    (is_export = false AND export_scheme IS NULL)
    OR (is_export = true AND place_of_supply_country = 'IN' AND export_scheme IN ('lut','with_igst'))
    OR (is_export = true AND place_of_supply_country IS DISTINCT FROM 'IN' AND export_scheme = 'none'));

COMMENT ON COLUMN public.invoices.place_of_supply_country IS 'ISO 3166-1 alpha-2 jurisdiction of supply. NOT NULL deferred until Step 5a callers write it.';
COMMENT ON COLUMN public.invoices.place_of_supply IS 'DEPRECATED: free text; replaced by place_of_supply_country/_state_code. Dropped in Step 5b.';