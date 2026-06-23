
DO $$ BEGIN
  CREATE TYPE public.signup_request_status AS ENUM ('pending','info_requested','approved','rejected','cancelled');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS public.signup_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  full_name text NOT NULL,
  email text NOT NULL,
  phone_country_code text NOT NULL,
  phone_number text NOT NULL,
  address text NOT NULL,
  city text NOT NULL,
  title text NOT NULL,
  organization text,
  notes text,

  status public.signup_request_status NOT NULL DEFAULT 'pending',
  assigned_role text,
  assigned_company_id uuid,
  admin_notes text,
  info_request_message text,
  info_request_count integer NOT NULL DEFAULT 0,
  reviewed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  created_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,

  ip_hash text,
  user_agent text
);

CREATE UNIQUE INDEX IF NOT EXISTS signup_requests_email_active_unique
  ON public.signup_requests (lower(email))
  WHERE status IN ('pending','info_requested');

CREATE INDEX IF NOT EXISTS signup_requests_status_idx ON public.signup_requests (status, created_at DESC);

GRANT INSERT ON public.signup_requests TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.signup_requests TO authenticated;
GRANT ALL ON public.signup_requests TO service_role;

ALTER TABLE public.signup_requests ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone can submit a signup request"
  ON public.signup_requests FOR INSERT
  TO anon, authenticated
  WITH CHECK (true);

CREATE POLICY "Admins can view signup requests"
  ON public.signup_requests FOR SELECT
  TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

CREATE POLICY "Admins can update signup requests"
  ON public.signup_requests FOR UPDATE
  TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

CREATE POLICY "Admins can delete signup requests"
  ON public.signup_requests FOR DELETE
  TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

CREATE TRIGGER signup_requests_set_updated_at
  BEFORE UPDATE ON public.signup_requests
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

INSERT INTO public.app_feature_flags (name, enabled, description)
VALUES
  ('external_signup_requests_enabled', true, 'Show the public Request Access form on /auth so external users can request an account.'),
  ('notify_admins_on_signup_request', false, 'Send admins in-app notifications and email when a new signup request arrives. Off keeps the admin feed clean; pending count is still shown as a badge.')
ON CONFLICT (name) DO NOTHING;
