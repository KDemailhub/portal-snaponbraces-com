ALTER TABLE public.product_variants ADD COLUMN IF NOT EXISTS images text[] NOT NULL DEFAULT '{}';
ALTER TABLE public.product_variants ADD COLUMN IF NOT EXISTS description text;
COMMENT ON COLUMN public.product_variants.images IS 'Variant-specific catalogue images; inherits the parent product visibility and management policies.';
COMMENT ON COLUMN public.product_variants.description IS 'Verified variant details and alternative terminology for catalogue search.';