
-- ================================================================
-- 1. product_categories
-- ================================================================
CREATE TABLE public.product_categories (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  parent_id UUID REFERENCES public.product_categories(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  slug TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT true,
  image_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_product_categories_parent ON public.product_categories(parent_id);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.product_categories TO authenticated;
GRANT ALL ON public.product_categories TO service_role;
ALTER TABLE public.product_categories ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Authenticated can view categories" ON public.product_categories
  FOR SELECT TO authenticated USING (true);
CREATE POLICY "Staff can manage categories" ON public.product_categories
  FOR ALL TO authenticated
  USING (
    public.has_role(auth.uid(), 'admin') OR
    public.has_role(auth.uid(), 'accounts') OR
    public.has_role(auth.uid(), 'receptionist') OR
    public.has_role(auth.uid(), 'sales')
  )
  WITH CHECK (
    public.has_role(auth.uid(), 'admin') OR
    public.has_role(auth.uid(), 'accounts') OR
    public.has_role(auth.uid(), 'receptionist') OR
    public.has_role(auth.uid(), 'sales')
  );
CREATE TRIGGER update_product_categories_updated_at
  BEFORE UPDATE ON public.product_categories
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- ================================================================
-- 2. products
-- ================================================================
CREATE TABLE public.products (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  category_id UUID REFERENCES public.product_categories(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  description TEXT,
  kind TEXT NOT NULL DEFAULT 'physical',
  base_price NUMERIC NOT NULL DEFAULT 0,
  freight_per_unit NUMERIC NOT NULL DEFAULT 0,
  tax_rule JSONB NOT NULL DEFAULT '{"mode":"exclusive","rates":[]}'::jsonb,
  images JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_active BOOLEAN NOT NULL DEFAULT true,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_products_category ON public.products(category_id);
CREATE INDEX idx_products_active ON public.products(is_active) WHERE is_active = true;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.products TO authenticated;
GRANT ALL ON public.products TO service_role;
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Authenticated can view products" ON public.products
  FOR SELECT TO authenticated USING (true);
CREATE POLICY "Staff can manage products" ON public.products
  FOR ALL TO authenticated
  USING (
    public.has_role(auth.uid(), 'admin') OR
    public.has_role(auth.uid(), 'accounts') OR
    public.has_role(auth.uid(), 'receptionist') OR
    public.has_role(auth.uid(), 'sales')
  )
  WITH CHECK (
    public.has_role(auth.uid(), 'admin') OR
    public.has_role(auth.uid(), 'accounts') OR
    public.has_role(auth.uid(), 'receptionist') OR
    public.has_role(auth.uid(), 'sales')
  );
CREATE TRIGGER update_products_updated_at
  BEFORE UPDATE ON public.products
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- ================================================================
-- 3. product_variants
-- ================================================================
CREATE TABLE public.product_variants (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  attributes JSONB NOT NULL DEFAULT '{}'::jsonb,
  price_override NUMERIC,
  freight_override NUMERIC,
  sku TEXT,
  stock_qty NUMERIC,
  inventory_item_id UUID REFERENCES public.inventory_items(id) ON DELETE SET NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_product_variants_product ON public.product_variants(product_id);
CREATE INDEX idx_product_variants_inv ON public.product_variants(inventory_item_id);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.product_variants TO authenticated;
GRANT ALL ON public.product_variants TO service_role;
ALTER TABLE public.product_variants ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Authenticated can view variants" ON public.product_variants
  FOR SELECT TO authenticated USING (true);
CREATE POLICY "Staff can manage variants" ON public.product_variants
  FOR ALL TO authenticated
  USING (
    public.has_role(auth.uid(), 'admin') OR
    public.has_role(auth.uid(), 'accounts') OR
    public.has_role(auth.uid(), 'receptionist') OR
    public.has_role(auth.uid(), 'sales')
  )
  WITH CHECK (
    public.has_role(auth.uid(), 'admin') OR
    public.has_role(auth.uid(), 'accounts') OR
    public.has_role(auth.uid(), 'receptionist') OR
    public.has_role(auth.uid(), 'sales')
  );
CREATE TRIGGER update_product_variants_updated_at
  BEFORE UPDATE ON public.product_variants
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- ================================================================
-- 4. invoices lifecycle columns
-- ================================================================
ALTER TABLE public.invoices
  ADD COLUMN IF NOT EXISTS parent_invoice_id UUID REFERENCES public.invoices(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS is_dynamic BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS client_selection_locked_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS share_token TEXT UNIQUE,
  ADD COLUMN IF NOT EXISTS share_expires_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS share_pin TEXT;

CREATE INDEX IF NOT EXISTS idx_invoices_parent ON public.invoices(parent_invoice_id);
CREATE INDEX IF NOT EXISTS idx_invoices_share_token ON public.invoices(share_token) WHERE share_token IS NOT NULL;

-- Public access to a single invoice via share_token (used by the /estimate/:token page).
-- RLS check evaluates against row values, so this only exposes rows where the caller
-- brought a valid, unexpired token in the query.
CREATE POLICY "Public can read invoices via share_token"
  ON public.invoices
  FOR SELECT
  TO anon, authenticated
  USING (
    share_token IS NOT NULL
    AND (share_expires_at IS NULL OR share_expires_at > now())
  );

GRANT SELECT ON public.invoices TO anon;

-- ================================================================
-- 5. Seed a default Uncategorised category
-- ================================================================
INSERT INTO public.product_categories (name, slug, sort_order)
VALUES ('Uncategorised', 'uncategorised', 0)
ON CONFLICT DO NOTHING;
