ALTER TABLE public.products ADD COLUMN IF NOT EXISTS visible_org_ids uuid[];
COMMENT ON COLUMN public.products.visible_org_ids IS 'NULL or empty = visible to every organisation; otherwise only members of these organisations (plus catalogue managers) see the product.';
DROP POLICY IF EXISTS "Authenticated can view products" ON public.products;
CREATE POLICY "Products visible to their organisations" ON public.products FOR SELECT TO authenticated
USING (
  visible_org_ids IS NULL OR cardinality(visible_org_ids) = 0
  OR public.can_manage_catalogue(auth.uid())
  OR visible_org_ids && public.user_org_ids(auth.uid())
);