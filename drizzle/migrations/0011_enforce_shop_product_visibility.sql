DROP POLICY IF EXISTS "Products visible to their organisations" ON public.products;
CREATE POLICY "Products visible to their organisations" ON public.products FOR SELECT TO authenticated USING (
 public.can_manage_catalogue(auth.uid()) OR (is_active IS TRUE AND (visible_org_ids IS NULL OR cardinality(visible_org_ids)=0 OR COALESCE(visible_org_ids && public.user_org_ids(auth.uid()),false)))
);
DROP POLICY IF EXISTS "Authenticated can view variants" ON public.product_variants;
CREATE POLICY "Variants follow visible products" ON public.product_variants FOR SELECT TO authenticated USING (
 public.can_manage_catalogue(auth.uid()) OR (is_active IS TRUE AND EXISTS(SELECT 1 FROM public.products p WHERE p.id=product_id AND p.is_active IS TRUE))
);