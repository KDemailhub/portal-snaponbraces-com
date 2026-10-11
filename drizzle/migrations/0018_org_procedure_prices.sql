CREATE TABLE public.org_procedure_prices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organisations(id) ON DELETE CASCADE,
  preset_id uuid NOT NULL REFERENCES public.presets(id) ON DELETE CASCADE,
  unit_price numeric(12,2) NOT NULL CHECK (unit_price >= 0),
  currency text NOT NULL DEFAULT 'USD',
  is_active boolean NOT NULL DEFAULT true,
  notes text,
  updated_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, preset_id)
);
COMMENT ON TABLE public.org_procedure_prices IS 'Per-organisation patient price overrides for catalogue procedures/services. Missing row = app-wide presets.unit_price. Commissions (fee_schedules/rate cards) are shares of the billed amount, never a second price list.';
GRANT SELECT, INSERT, UPDATE, DELETE ON public.org_procedure_prices TO authenticated;
GRANT ALL ON public.org_procedure_prices TO service_role;
ALTER TABLE public.org_procedure_prices ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.can_manage_org_prices(_user uuid, _org uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.has_role(_user,'admin') OR COALESCE(public.org_role_of(_user,_org) IN ('owner','admin'), false)
$$;

CREATE POLICY "org members read prices" ON public.org_procedure_prices FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(),'admin') OR public.org_role_of(auth.uid(), org_id) IS NOT NULL);
CREATE POLICY "org leads insert prices" ON public.org_procedure_prices FOR INSERT TO authenticated
  WITH CHECK (public.can_manage_org_prices(auth.uid(), org_id));
CREATE POLICY "org leads update prices" ON public.org_procedure_prices FOR UPDATE TO authenticated
  USING (public.can_manage_org_prices(auth.uid(), org_id)) WITH CHECK (public.can_manage_org_prices(auth.uid(), org_id));
CREATE POLICY "org leads delete prices" ON public.org_procedure_prices FOR DELETE TO authenticated
  USING (public.can_manage_org_prices(auth.uid(), org_id));

CREATE OR REPLACE FUNCTION public.org_procedure_prices_touch()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  NEW.updated_at := now();
  NEW.updated_by := auth.uid();
  NEW.currency := upper(NEW.currency);
  INSERT INTO public.audit_logs(user_id, action, table_name, record_id, details)
  VALUES (auth.uid(), TG_OP, 'org_procedure_prices', NEW.id::text,
          jsonb_build_object('org_id', NEW.org_id, 'preset_id', NEW.preset_id, 'unit_price', NEW.unit_price, 'currency', NEW.currency,
                             'old_price', CASE WHEN TG_OP='UPDATE' THEN OLD.unit_price END));
  RETURN NEW;
END $$;
CREATE TRIGGER org_procedure_prices_touch BEFORE INSERT OR UPDATE ON public.org_procedure_prices
  FOR EACH ROW EXECUTE FUNCTION public.org_procedure_prices_touch();

-- Org of a project: its clinic record's organisation.
CREATE OR REPLACE FUNCTION public.project_org_id(_patient uuid)
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT se.org_id FROM public.patients p JOIN public.settings_entities se ON se.id = p.clinic_id WHERE p.id = _patient
$$;

-- One resolver: org override, else app-wide price.
CREATE OR REPLACE FUNCTION public.resolve_procedure_prices(_org uuid, _preset_ids uuid[])
RETURNS TABLE(preset_id uuid, unit_price numeric, currency text, source text)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT pr.id,
         COALESCE(o.unit_price, pr.unit_price),
         COALESCE(o.currency, pr.currency, 'USD'),
         CASE WHEN o.id IS NOT NULL THEN 'organisation' ELSE 'standard' END
    FROM public.presets pr
    LEFT JOIN public.org_procedure_prices o
      ON o.preset_id = pr.id AND o.org_id = _org AND o.is_active
   WHERE pr.id = ANY(_preset_ids)
$$;
GRANT EXECUTE ON FUNCTION public.resolve_procedure_prices(uuid, uuid[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.project_org_id(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_manage_org_prices(uuid, uuid) TO authenticated;