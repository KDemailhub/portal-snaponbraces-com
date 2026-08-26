CREATE TABLE public.ceph_analyses (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  patient_id uuid NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
  plan_id uuid REFERENCES public.treatment_plans(id) ON DELETE SET NULL,
  image_asset_id uuid REFERENCES public.assets(id) ON DELETE SET NULL,
  title text NOT NULL DEFAULT 'Cephalometric analysis',
  norm_pack text NOT NULL DEFAULT 'default',
  status text NOT NULL DEFAULT 'draft',
  calibration jsonb NOT NULL DEFAULT '{}'::jsonb,
  landmarks jsonb NOT NULL DEFAULT '{}'::jsonb,
  measurements jsonb NOT NULL DEFAULT '{}'::jsonb,
  tracing jsonb NOT NULL DEFAULT '{}'::jsonb,
  published_at timestamp with time zone,
  created_by uuid,
  is_deleted boolean NOT NULL DEFAULT false,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX idx_ceph_analyses_patient ON public.ceph_analyses(patient_id) WHERE is_deleted = false;
CREATE INDEX idx_ceph_analyses_plan ON public.ceph_analyses(plan_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.ceph_analyses TO authenticated;
GRANT ALL ON public.ceph_analyses TO service_role;

ALTER TABLE public.ceph_analyses ENABLE ROW LEVEL SECURITY;

CREATE POLICY "ceph_analyses_select" ON public.ceph_analyses
  FOR SELECT TO authenticated
  USING (public.can_access_patient(auth.uid(), patient_id));

CREATE POLICY "ceph_analyses_insert" ON public.ceph_analyses
  FOR INSERT TO authenticated
  WITH CHECK (public.can_access_patient(auth.uid(), patient_id) AND created_by = auth.uid());

CREATE POLICY "ceph_analyses_update" ON public.ceph_analyses
  FOR UPDATE TO authenticated
  USING (public.can_access_patient(auth.uid(), patient_id))
  WITH CHECK (public.can_access_patient(auth.uid(), patient_id));

CREATE POLICY "ceph_analyses_delete" ON public.ceph_analyses
  FOR DELETE TO authenticated
  USING (public.can_access_patient(auth.uid(), patient_id));

CREATE TRIGGER update_ceph_analyses_updated_at
  BEFORE UPDATE ON public.ceph_analyses
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE TABLE public.ceph_vto_scenarios (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  analysis_id uuid NOT NULL REFERENCES public.ceph_analyses(id) ON DELETE CASCADE,
  name text NOT NULL DEFAULT 'Scenario',
  params jsonb NOT NULL DEFAULT '{}'::jsonb,
  outputs jsonb NOT NULL DEFAULT '{}'::jsonb,
  sort_order integer NOT NULL DEFAULT 0,
  created_by uuid,
  is_deleted boolean NOT NULL DEFAULT false,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX idx_ceph_vto_scenarios_analysis ON public.ceph_vto_scenarios(analysis_id) WHERE is_deleted = false;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.ceph_vto_scenarios TO authenticated;
GRANT ALL ON public.ceph_vto_scenarios TO service_role;

ALTER TABLE public.ceph_vto_scenarios ENABLE ROW LEVEL SECURITY;

CREATE POLICY "ceph_vto_scenarios_select" ON public.ceph_vto_scenarios
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.ceph_analyses a
    WHERE a.id = analysis_id AND public.can_access_patient(auth.uid(), a.patient_id)
  ));

CREATE POLICY "ceph_vto_scenarios_insert" ON public.ceph_vto_scenarios
  FOR INSERT TO authenticated
  WITH CHECK (EXISTS (
    SELECT 1 FROM public.ceph_analyses a
    WHERE a.id = analysis_id AND public.can_access_patient(auth.uid(), a.patient_id)
  ));

CREATE POLICY "ceph_vto_scenarios_update" ON public.ceph_vto_scenarios
  FOR UPDATE TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.ceph_analyses a
    WHERE a.id = analysis_id AND public.can_access_patient(auth.uid(), a.patient_id)
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM public.ceph_analyses a
    WHERE a.id = analysis_id AND public.can_access_patient(auth.uid(), a.patient_id)
  ));

CREATE POLICY "ceph_vto_scenarios_delete" ON public.ceph_vto_scenarios
  FOR DELETE TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.ceph_analyses a
    WHERE a.id = analysis_id AND public.can_access_patient(auth.uid(), a.patient_id)
  ));

CREATE TRIGGER update_ceph_vto_scenarios_updated_at
  BEFORE UPDATE ON public.ceph_vto_scenarios
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

INSERT INTO public.tools (slug, title, description, kind, category, storage_path, entry_file, icon, is_active, visibility)
VALUES ('ceph-vto', 'Cephalometric & VTO', 'Cephalometric tracing and VTO simulation for a project', 'app', 'clinical', 'native://ceph-vto', NULL, 'Ruler', true, 'roles')
ON CONFLICT (slug) DO NOTHING;