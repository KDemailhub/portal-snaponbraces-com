DROP POLICY IF EXISTS ceph_analyses_delete ON public.ceph_analyses;
CREATE POLICY ceph_analyses_delete ON public.ceph_analyses
  FOR DELETE TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

DROP POLICY IF EXISTS ceph_vto_scenarios_delete ON public.ceph_vto_scenarios;
CREATE POLICY ceph_vto_scenarios_delete ON public.ceph_vto_scenarios
  FOR DELETE TO authenticated
  USING (
    public.has_role(auth.uid(), 'admin')
    OR EXISTS (
      SELECT 1 FROM public.ceph_analyses a
      WHERE a.id = ceph_vto_scenarios.analysis_id
        AND public.can_access_patient(auth.uid(), a.patient_id)
    )
  );