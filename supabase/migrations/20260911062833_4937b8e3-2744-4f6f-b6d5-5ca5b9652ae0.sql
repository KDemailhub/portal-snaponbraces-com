ALTER TABLE public.active_sessions
  DROP CONSTRAINT active_sessions_pkey;

ALTER TABLE public.active_sessions
  RENAME COLUMN claimed_at TO last_seen_at;

ALTER TABLE public.active_sessions
  ADD COLUMN id uuid NOT NULL DEFAULT gen_random_uuid(),
  ADD COLUMN created_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN expires_at timestamptz NOT NULL DEFAULT (now() + interval '5 minutes'),
  ADD CONSTRAINT active_sessions_pkey PRIMARY KEY (id),
  ADD CONSTRAINT active_sessions_user_device_key UNIQUE (user_id, session_id);

CREATE INDEX active_sessions_user_live_idx
  ON public.active_sessions (user_id, expires_at DESC);

CREATE OR REPLACE FUNCTION public.active_session_set_expiry()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.last_seen_at := now();
  NEW.expires_at := now() + interval '5 minutes';
  RETURN NEW;
END;
$$;

CREATE TRIGGER active_sessions_set_expiry
BEFORE INSERT OR UPDATE ON public.active_sessions
FOR EACH ROW EXECUTE FUNCTION public.active_session_set_expiry();

REVOKE ALL ON FUNCTION public.active_session_set_expiry() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.active_session_set_expiry() TO service_role;

ALTER TABLE public.audit_logs
  ADD COLUMN IF NOT EXISTS device_session_id text;

CREATE INDEX IF NOT EXISTS audit_logs_device_session_idx
  ON public.audit_logs (device_session_id)
  WHERE device_session_id IS NOT NULL;

COMMENT ON COLUMN public.active_sessions.session_id IS
  'Stable random browser/device identifier; not an authentication token.';
COMMENT ON COLUMN public.active_sessions.expires_at IS
  'Liveness boundary. Expired rows are ignored and removed by the owning device heartbeat.';
COMMENT ON COLUMN public.audit_logs.device_session_id IS
  'Non-secret browser/device identifier supplied by the shared audit path.';