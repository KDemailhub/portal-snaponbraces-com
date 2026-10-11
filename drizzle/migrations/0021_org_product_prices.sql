CREATE TABLE public.org_product_prices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  variant_id uuid REFERENCES public.product_variants(id) ON DELETE CASCADE,
  unit_price numeric(12,2) NOT NULL CHECK (unit_price >= 0),
  is_active boolean NOT NULL DEFAULT true,
  notes text,
  updated_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX org_product_prices_uq ON public.org_product_prices (org_id, product_id, variant_id) NULLS NOT DISTINCT;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.org_product_prices TO authenticated;
GRANT ALL ON public.org_product_prices TO service_role;
ALTER TABLE public.org_product_prices ENABLE ROW LEVEL SECURITY;

CREATE POLICY "org product prices read" ON public.org_product_prices FOR SELECT TO authenticated
  USING (org_id = ANY(public.user_org_ids(auth.uid())) OR public.can_manage_catalogue(auth.uid()));
CREATE POLICY "org product prices insert" ON public.org_product_prices FOR INSERT TO authenticated
  WITH CHECK (public.can_manage_catalogue(auth.uid()));
CREATE POLICY "org product prices update" ON public.org_product_prices FOR UPDATE TO authenticated
  USING (public.can_manage_catalogue(auth.uid())) WITH CHECK (public.can_manage_catalogue(auth.uid()));
CREATE POLICY "org product prices delete" ON public.org_product_prices FOR DELETE TO authenticated
  USING (public.can_manage_catalogue(auth.uid()));

CREATE OR REPLACE FUNCTION public.org_product_prices_touch()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF TG_OP <> 'DELETE' THEN NEW.updated_at := now(); NEW.updated_by := auth.uid(); END IF;
  INSERT INTO public.audit_logs(user_id, action, target_type, target_id, target_name, old_value, new_value)
  VALUES (auth.uid(), 'Organisation Shop price ' || lower(TG_OP), 'org_product_price',
          COALESCE(NEW.id, OLD.id)::text, COALESCE(NEW.org_id, OLD.org_id)::text,
          CASE WHEN TG_OP <> 'INSERT' THEN OLD.unit_price::text END,
          CASE WHEN TG_OP <> 'DELETE' THEN NEW.unit_price::text END);
  RETURN COALESCE(NEW, OLD);
END $$;
CREATE TRIGGER trg_org_product_prices_touch BEFORE INSERT OR UPDATE OR DELETE ON public.org_product_prices
  FOR EACH ROW EXECUTE FUNCTION public.org_product_prices_touch();