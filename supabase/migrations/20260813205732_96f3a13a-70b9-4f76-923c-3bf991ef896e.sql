CREATE TABLE IF NOT EXISTS public.access_parity_snapshots (
  id bigserial PRIMARY KEY,
  label text NOT NULL,
  taken_at timestamptz NOT NULL DEFAULT now(),
  kind text NOT NULL CHECK (kind IN ('project','permission')),
  user_id uuid NOT NULL,
  patient_id uuid,
  module text,
  action text,
  resource text,
  granted boolean NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_aps_label_kind ON public.access_parity_snapshots (label, kind);

GRANT SELECT ON public.access_parity_snapshots TO authenticated;
GRANT ALL ON public.access_parity_snapshots TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.access_parity_snapshots_id_seq TO service_role;

ALTER TABLE public.access_parity_snapshots ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS aps_admin_read ON public.access_parity_snapshots;
CREATE POLICY aps_admin_read ON public.access_parity_snapshots
  FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

-- Single canonical harness. Population = every auth user (so role-less /
-- half-provisioned accounts are covered, which ad-hoc profiles-based replicas missed).
CREATE OR REPLACE FUNCTION public.access_parity_take(_label text)
RETURNS TABLE(kind text, rows bigint, granted bigint, checksum text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF NOT (current_user IN ('postgres','supabase_admin')
          OR public.has_role(auth.uid(), 'admin')) THEN
    RAISE EXCEPTION 'access_parity_take: admin only';
  END IF;

  DELETE FROM public.access_parity_snapshots s WHERE s.label = _label;

  INSERT INTO public.access_parity_snapshots (label, kind, user_id, patient_id, granted)
  SELECT _label, 'project', u.id, pt.id, public.can_access_patient(u.id, pt.id)
  FROM auth.users u CROSS JOIN public.patients pt;

  INSERT INTO public.access_parity_snapshots (label, kind, user_id, module, action, resource, granted)
  SELECT _label, 'permission', u.id, p.module, p.action, coalesce(p.resource,''),
         public.has_permission(u.id, p.module, p.action, p.resource)
  FROM auth.users u CROSS JOIN public.permissions p;

  RETURN QUERY
  SELECT s.kind,
         count(*)::bigint,
         count(*) FILTER (WHERE s.granted)::bigint,
         md5(string_agg(
           s.user_id::text||'~'||coalesce(s.patient_id::text,'')||'~'||coalesce(s.module,'')
           ||'~'||coalesce(s.action,'')||'~'||coalesce(s.resource,'')||'~'||s.granted::text,
           '|' ORDER BY s.user_id, s.patient_id, s.module, s.action, s.resource))
  FROM public.access_parity_snapshots s
  WHERE s.label = _label
  GROUP BY s.kind
  ORDER BY s.kind;
END;
$$;

REVOKE ALL ON FUNCTION public.access_parity_take(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.access_parity_take(text) TO service_role;

COMMENT ON FUNCTION public.access_parity_take(text) IS
  'Canonical access-parity harness. Never inline a replica of this logic; call it with a label before and after any access change and diff access_parity_snapshots.';

SELECT * FROM public.access_parity_take('baseline_step3');