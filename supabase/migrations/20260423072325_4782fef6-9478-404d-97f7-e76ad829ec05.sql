-- Share link views audit table
CREATE TABLE public.share_link_views (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token text NOT NULL,
  token_type text NOT NULL,
  patient_id uuid,
  ip_hash text,
  user_agent text,
  referrer text,
  viewed_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_share_link_views_token ON public.share_link_views(token);
CREATE INDEX idx_share_link_views_viewed_at ON public.share_link_views(viewed_at DESC);
CREATE INDEX idx_share_link_views_patient ON public.share_link_views(patient_id);

ALTER TABLE public.share_link_views ENABLE ROW LEVEL SECURITY;

-- Only admins can read; inserts happen via edge function (service role)
CREATE POLICY "Admins can view share link views"
  ON public.share_link_views FOR SELECT
  USING (public.has_role(auth.uid(), 'admin'));

CREATE POLICY "Patient owners can view their share link views"
  ON public.share_link_views FOR SELECT
  USING (patient_id IS NOT NULL AND public.can_access_patient(auth.uid(), patient_id));

-- Token hardening: expiry + revocation on patients & phases share tokens
ALTER TABLE public.patients
  ADD COLUMN IF NOT EXISTS share_token_expires_at timestamptz,
  ADD COLUMN IF NOT EXISTS share_token_revoked_at timestamptz;

ALTER TABLE public.phases
  ADD COLUMN IF NOT EXISTS share_token_expires_at timestamptz,
  ADD COLUMN IF NOT EXISTS share_token_revoked_at timestamptz;

-- Plan-level share tokens (treatment_plans already has share_token)
ALTER TABLE public.treatment_plans
  ADD COLUMN IF NOT EXISTS share_token_expires_at timestamptz,
  ADD COLUMN IF NOT EXISTS share_token_revoked_at timestamptz;

-- Helper: validate share token (not revoked, not expired)
CREATE OR REPLACE FUNCTION public.is_share_token_valid(_revoked_at timestamptz, _expires_at timestamptz)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT _revoked_at IS NULL AND (_expires_at IS NULL OR _expires_at > now())
$$;