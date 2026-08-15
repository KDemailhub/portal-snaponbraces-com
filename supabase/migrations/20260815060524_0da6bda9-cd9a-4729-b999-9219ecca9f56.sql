-- 1. Both identities on every activity row
ALTER TABLE public.audit_logs
  ADD COLUMN IF NOT EXISTS impersonated_user_id uuid,
  ADD COLUMN IF NOT EXISTS impersonation_session_id uuid;

COMMENT ON COLUMN public.audit_logs.impersonated_user_id IS
  'When set, user_id is the platform admin who acted and this is the identity they were viewing as. Never write the borrowed identity into user_id.';

-- 2. Session ledger
CREATE TABLE IF NOT EXISTS public.impersonation_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_user_id uuid NOT NULL,
  target_user_id uuid NOT NULL,
  target_role text,
  writes_enabled boolean NOT NULL DEFAULT false,
  started_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz,
  ended_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT impersonation_no_self CHECK (admin_user_id <> target_user_id)
);

GRANT SELECT ON public.impersonation_sessions TO authenticated;
GRANT ALL ON public.impersonation_sessions TO service_role;

ALTER TABLE public.impersonation_sessions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS impersonation_sessions_admin_read ON public.impersonation_sessions;
CREATE POLICY impersonation_sessions_admin_read
  ON public.impersonation_sessions FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

CREATE INDEX IF NOT EXISTS impersonation_sessions_open_idx
  ON public.impersonation_sessions (admin_user_id) WHERE ended_at IS NULL;

DROP TRIGGER IF EXISTS trg_impersonation_sessions_updated_at ON public.impersonation_sessions;
CREATE TRIGGER trg_impersonation_sessions_updated_at
  BEFORE UPDATE ON public.impersonation_sessions
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- 3. Start a session
CREATE OR REPLACE FUNCTION public.impersonation_start(_target_user_id uuid, _allow_writes boolean DEFAULT false)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _caller uuid := auth.uid();
  _target_role text;
  _target_name text;
  _admin_name text;
  _session uuid;
BEGIN
  IF _caller IS NULL THEN RAISE EXCEPTION 'not_authenticated'; END IF;
  IF NOT public.has_role(_caller, 'admin') THEN RAISE EXCEPTION 'forbidden: platform admin only'; END IF;
  IF _target_user_id = _caller THEN RAISE EXCEPTION 'cannot view as yourself'; END IF;
  IF public.has_role(_target_user_id, 'admin') THEN
    RAISE EXCEPTION 'cannot view as another platform admin';
  END IF;

  SELECT role INTO _target_role FROM public.user_roles WHERE user_id = _target_user_id LIMIT 1;
  SELECT display_name INTO _target_name FROM public.profiles WHERE user_id = _target_user_id;
  IF _target_name IS NULL THEN RAISE EXCEPTION 'target user not found'; END IF;
  SELECT display_name INTO _admin_name FROM public.profiles WHERE user_id = _caller;

  -- one open session per admin
  UPDATE public.impersonation_sessions
     SET ended_at = now(), ended_reason = 'superseded'
   WHERE admin_user_id = _caller AND ended_at IS NULL;

  INSERT INTO public.impersonation_sessions (admin_user_id, target_user_id, target_role, writes_enabled)
  VALUES (_caller, _target_user_id, COALESCE(_target_role, 'user'), COALESCE(_allow_writes, false))
  RETURNING id INTO _session;

  INSERT INTO public.audit_logs (action, target_type, target_id, target_name, user_id, user_name, details,
                                 severity, impersonated_user_id, impersonation_session_id)
  VALUES ('impersonation_started', 'user', _target_user_id::text, _target_name, _caller::text,
          COALESCE(_admin_name, _caller::text),
          format('%s acting as %s (role=%s, writes=%s)', COALESCE(_admin_name, _caller::text), _target_name,
                 COALESCE(_target_role,'user'), CASE WHEN COALESCE(_allow_writes,false) THEN 'enabled' ELSE 'read-only' END),
          'critical', _target_user_id, _session);

  RETURN jsonb_build_object('ok', true, 'session_id', _session, 'target_user_id', _target_user_id,
                            'target_role', COALESCE(_target_role, 'user'), 'target_display_name', _target_name,
                            'writes_enabled', COALESCE(_allow_writes, false));
END;
$$;

REVOKE ALL ON FUNCTION public.impersonation_start(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.impersonation_start(uuid, boolean) TO authenticated;

-- 4. End a session
CREATE OR REPLACE FUNCTION public.impersonation_end(_session_id uuid DEFAULT NULL, _reason text DEFAULT 'exited')
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _caller uuid := auth.uid();
  _row public.impersonation_sessions;
  _admin_name text;
  _target_name text;
BEGIN
  IF _caller IS NULL THEN RAISE EXCEPTION 'not_authenticated'; END IF;

  UPDATE public.impersonation_sessions s
     SET ended_at = now(), ended_reason = COALESCE(_reason, 'exited')
   WHERE s.admin_user_id = _caller
     AND s.ended_at IS NULL
     AND (_session_id IS NULL OR s.id = _session_id)
  RETURNING s.* INTO _row;

  IF _row.id IS NULL THEN RETURN jsonb_build_object('ok', true, 'ended', 0); END IF;

  SELECT display_name INTO _admin_name FROM public.profiles WHERE user_id = _caller;
  SELECT display_name INTO _target_name FROM public.profiles WHERE user_id = _row.target_user_id;

  INSERT INTO public.audit_logs (action, target_type, target_id, target_name, user_id, user_name, details,
                                 impersonated_user_id, impersonation_session_id)
  VALUES ('impersonation_ended', 'user', _row.target_user_id::text, _target_name, _caller::text,
          COALESCE(_admin_name, _caller::text),
          format('%s stopped acting as %s (%s)', COALESCE(_admin_name, _caller::text), _target_name, COALESCE(_reason,'exited')),
          _row.target_user_id, _row.id);

  RETURN jsonb_build_object('ok', true, 'ended', 1, 'session_id', _row.id);
END;
$$;

REVOKE ALL ON FUNCTION public.impersonation_end(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.impersonation_end(uuid, text) TO authenticated;

-- 5. Record an action taken while viewing as someone. Both identities always land
--    on the row: user_id stays the admin, impersonated_user_id carries the borrowed one.
CREATE OR REPLACE FUNCTION public.log_impersonated_action(
  _session_id uuid,
  _action text,
  _target_type text,
  _target_id text,
  _target_name text DEFAULT NULL,
  _details text DEFAULT NULL,
  _is_write boolean DEFAULT false
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _caller uuid := auth.uid();
  _row public.impersonation_sessions;
  _admin_name text;
  _target_person text;
  _id uuid;
BEGIN
  IF _caller IS NULL THEN RAISE EXCEPTION 'not_authenticated'; END IF;

  SELECT * INTO _row FROM public.impersonation_sessions
   WHERE id = _session_id AND admin_user_id = _caller AND ended_at IS NULL;
  IF _row.id IS NULL THEN RAISE EXCEPTION 'no open view-as session for this admin'; END IF;

  IF COALESCE(_is_write, false) AND NOT _row.writes_enabled THEN
    RAISE EXCEPTION 'this view-as session is read-only';
  END IF;

  SELECT display_name INTO _admin_name FROM public.profiles WHERE user_id = _caller;
  SELECT display_name INTO _target_person FROM public.profiles WHERE user_id = _row.target_user_id;

  INSERT INTO public.audit_logs (action, target_type, target_id, target_name, user_id, user_name, details,
                                 severity, impersonated_user_id, impersonation_session_id)
  VALUES (CASE WHEN COALESCE(_is_write,false) THEN 'impersonated_write:' ELSE 'impersonated_read:' END || _action,
          _target_type, _target_id, _target_name, _caller::text, COALESCE(_admin_name, _caller::text),
          format('%s acting as %s — %s', COALESCE(_admin_name, _caller::text), COALESCE(_target_person, _row.target_user_id::text),
                 COALESCE(_details, _action)),
          CASE WHEN COALESCE(_is_write,false) THEN 'critical' ELSE 'normal' END,
          _row.target_user_id, _row.id)
  RETURNING id INTO _id;

  RETURN _id;
END;
$$;

REVOKE ALL ON FUNCTION public.log_impersonated_action(uuid, text, text, text, text, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.log_impersonated_action(uuid, text, text, text, text, text, boolean) TO authenticated;

-- 6. Access-parity harness usable by the maintenance role
GRANT EXECUTE ON FUNCTION public.access_parity_take(text) TO postgres, service_role;
GRANT EXECUTE ON FUNCTION public.access_parity_probe() TO postgres, service_role;