CREATE TABLE IF NOT EXISTS public.step4_gate_probe (
  id bigserial PRIMARY KEY,
  note text NOT NULL,
  module text,
  action text,
  result boolean,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.step4_gate_probe TO authenticated;
GRANT ALL ON public.step4_gate_probe TO service_role;
ALTER TABLE public.step4_gate_probe ENABLE ROW LEVEL SECURITY;
CREATE POLICY "step4_gate_probe_admin_read" ON public.step4_gate_probe
  FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'));

DO $$
DECLARE
  _org uuid := (SELECT id FROM public.organisations WHERE is_default LIMIT 1);
  _u uuid := '05d0bd07-04f2-4b42-b82f-51d65be54a22'; -- coordinator
BEGIN
  -- Disable Production for this org.
  UPDATE public.org_modules SET enabled = false WHERE org_id = _org AND module = 'production';

  INSERT INTO public.step4_gate_probe (note, module, action, result) VALUES
    ('production disabled: coordinator production.view', 'production', 'view',
      public.has_permission(_u, 'production', 'view', NULL::text, _org)),
    ('production disabled: coordinator production.view (org omitted)', 'production', 'view',
      public.has_permission(_u, 'production', 'view')),
    ('production disabled: coordinator appointments.view (module still enabled)', 'appointments', 'view',
      public.has_permission(_u, 'appointments', 'view', NULL::text, _org)),
    ('production disabled: settings is non-gateable resolver check', 'settings', NULL,
      public.org_module_enabled(_org, 'settings'));

  PERFORM public.access_parity_take('probe_production_off');

  -- Undo: restore the module. Net configuration change is zero.
  UPDATE public.org_modules SET enabled = true WHERE org_id = _org AND module = 'production';

  PERFORM public.access_parity_take('post_probe_restored');
END $$;