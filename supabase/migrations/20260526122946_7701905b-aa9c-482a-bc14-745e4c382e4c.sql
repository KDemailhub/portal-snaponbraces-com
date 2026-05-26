-- Asset access policies: role defaults + per-user overrides
CREATE TABLE IF NOT EXISTS public.asset_access_policies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  scope text NOT NULL CHECK (scope IN ('role','user')),
  scope_id text NOT NULL, -- role name (e.g. 'lab') or user uuid as text
  view_own boolean NOT NULL DEFAULT true,
  view_others boolean NOT NULL DEFAULT true,
  download_own boolean NOT NULL DEFAULT true,
  download_others boolean NOT NULL DEFAULT false,
  force_watermark_on_download boolean NOT NULL DEFAULT true,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (scope, scope_id)
);

ALTER TABLE public.asset_access_policies ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins manage asset policies"
ON public.asset_access_policies
FOR ALL
USING (public.has_role(auth.uid(), 'admin'))
WITH CHECK (public.has_role(auth.uid(), 'admin'));

CREATE POLICY "Authenticated users read asset policies"
ON public.asset_access_policies
FOR SELECT
USING (auth.uid() IS NOT NULL);

CREATE TRIGGER trg_asset_access_policies_updated
BEFORE UPDATE ON public.asset_access_policies
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Seed role defaults (skip if already present)
INSERT INTO public.asset_access_policies (scope, scope_id, view_own, view_others, download_own, download_others, force_watermark_on_download, notes) VALUES
  ('role','admin',          true,  true,  true,  true,  false, 'Admin: unrestricted'),
  ('role','doctor',         true,  true,  true,  true,  false, 'Doctor: own patients + cross-clinic context'),
  ('role','coordinator',    true,  true,  true,  true,  true,  'Coordinator: full view, watermarked downloads'),
  ('role','customer_agent', true,  true,  true,  false, true,  'Agent: own-clean + others-watermarked view'),
  ('role','sales',          true,  true,  true,  false, true,  'Sales: same as agent'),
  ('role','accounts',       true,  true,  true,  false, true,  'Accounts: read-mostly'),
  ('role','production',     true,  true,  true,  false, true,  'Production: see jobs'),
  ('role','designer',       true,  true,  true,  false, true,  'Designer: see jobs'),
  ('role','dispatch',       true,  true,  true,  false, true,  'Dispatch: shipment view'),
  ('role','receptionist',   true,  true,  true,  false, true,  'Front desk'),
  ('role','lab',            true,  true,  true,  false, true,  'External lab: own + watermarked others'),
  ('role','clinic',         true,  true,  true,  false, true,  'External clinic: own + watermarked others'),
  ('role','doctor_external',true,  false, true,  false, true,  'External doctor: own only'),
  ('role','user',           true,  false, true,  false, true,  'Generic user: own only'),
  ('role','patient',        true,  false, false, false, true,  'Patient: view own, no downloads')
ON CONFLICT (scope, scope_id) DO NOTHING;

-- Resolver: effective policy for a user (per-user override wins, else role default, else conservative defaults)
CREATE OR REPLACE FUNCTION public.get_asset_access_policy(_user_id uuid)
RETURNS TABLE (
  view_own boolean,
  view_others boolean,
  download_own boolean,
  download_others boolean,
  force_watermark_on_download boolean
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role text;
BEGIN
  -- Per-user override
  RETURN QUERY
  SELECT p.view_own, p.view_others, p.download_own, p.download_others, p.force_watermark_on_download
  FROM public.asset_access_policies p
  WHERE p.scope = 'user' AND p.scope_id = _user_id::text
  LIMIT 1;
  IF FOUND THEN RETURN; END IF;

  -- Role default
  SELECT ur.role::text INTO v_role
  FROM public.user_roles ur
  WHERE ur.user_id = _user_id
  ORDER BY CASE ur.role::text WHEN 'admin' THEN 0 ELSE 1 END
  LIMIT 1;

  IF v_role IS NULL THEN v_role := 'user'; END IF;

  RETURN QUERY
  SELECT p.view_own, p.view_others, p.download_own, p.download_others, p.force_watermark_on_download
  FROM public.asset_access_policies p
  WHERE p.scope = 'role' AND p.scope_id = v_role
  LIMIT 1;
  IF FOUND THEN RETURN; END IF;

  -- Conservative fallback
  RETURN QUERY SELECT true, false, false, false, true;
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_asset_access_policy(uuid) TO authenticated;

-- Boolean check used in policies / edge functions
CREATE OR REPLACE FUNCTION public.can_asset_action(_user_id uuid, _action text, _is_owner boolean)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_pol record;
BEGIN
  IF public.has_role(_user_id, 'admin') THEN RETURN true; END IF;
  SELECT * INTO v_pol FROM public.get_asset_access_policy(_user_id) LIMIT 1;
  IF _action = 'view' THEN
    RETURN CASE WHEN _is_owner THEN v_pol.view_own ELSE v_pol.view_others END;
  ELSIF _action = 'download' THEN
    RETURN CASE WHEN _is_owner THEN v_pol.download_own ELSE v_pol.download_others END;
  END IF;
  RETURN false;
END;
$$;

GRANT EXECUTE ON FUNCTION public.can_asset_action(uuid, text, boolean) TO authenticated;