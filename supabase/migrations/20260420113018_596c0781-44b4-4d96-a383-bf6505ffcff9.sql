
-- 1. Schema cleanup
ALTER TABLE public.aligner_treatments DROP COLUMN IF EXISTS recipient_overrides;
ALTER TABLE public.email_templates DROP COLUMN IF EXISTS body;
ALTER TABLE public.email_templates DROP COLUMN IF EXISTS subject;

-- 2. Performance indexes for cross-module queries
CREATE INDEX IF NOT EXISTS idx_communications_related ON public.communications (related_type, related_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_communications_case ON public.communications (case_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_aligner_changes_deviation ON public.aligner_changes (treatment_id, confirmed_at, due_date);
CREATE INDEX IF NOT EXISTS idx_audit_logs_target ON public.audit_logs (target_type, target_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_assets_related ON public.assets (related_id, is_deleted);

-- 3. The unifying logging function used by every module's state transitions.
-- Writes to communications (patient timeline), audit_logs (compliance), and notifications (team fanout) in one call.
CREATE OR REPLACE FUNCTION public.log_state_change(
  _entity_type text,
  _entity_id uuid,
  _patient_id uuid,
  _action text,
  _reason text,
  _old_value text DEFAULT NULL,
  _new_value text DEFAULT NULL,
  _recipients uuid[] DEFAULT ARRAY[]::uuid[],
  _link text DEFAULT NULL
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _uid uuid := auth.uid();
  _uname text;
  _subject text;
  _body text;
  _r uuid;
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'auth required'; END IF;

  SELECT COALESCE(display_name, email, 'User') INTO _uname
  FROM public.profiles WHERE user_id = _uid;

  _subject := initcap(replace(_entity_type, '_', ' ')) || ': ' || _action;
  _body := COALESCE(_uname, 'User') || ' — ' || _action ||
           CASE WHEN _old_value IS NOT NULL OR _new_value IS NOT NULL
                THEN ' (' || COALESCE(_old_value,'∅') || ' → ' || COALESCE(_new_value,'∅') || ')'
                ELSE '' END ||
           CASE WHEN _reason IS NOT NULL AND length(trim(_reason)) > 0
                THEN E'\nReason: ' || _reason
                ELSE '' END;

  -- 1. Patient timeline / chat hub
  IF _patient_id IS NOT NULL THEN
    INSERT INTO public.communications (
      sender_id, sender_name, case_id, subject, message, content,
      recipient_ids, related_id, related_type, type
    ) VALUES (
      _uid, _uname, _patient_id, _subject, _body, _body,
      to_jsonb(_recipients), _entity_id, _entity_type, 'state_change'
    );
  END IF;

  -- 2. Compliance audit log
  INSERT INTO public.audit_logs (
    user_id, user_name, action, target_type, target_id, target_name,
    old_value, new_value, details, severity
  ) VALUES (
    _uid, _uname, _action, _entity_type, _entity_id, _entity_type,
    _old_value, _new_value, _reason, 'info'
  );

  -- 3. Notify each recipient (admin-only INSERT policy bypassed because SECURITY DEFINER)
  IF array_length(_recipients, 1) > 0 THEN
    FOREACH _r IN ARRAY _recipients LOOP
      IF _r IS NOT NULL AND _r <> _uid THEN
        INSERT INTO public.notifications (user_id, title, body, link)
        VALUES (_r, _subject, _body, _link);
      END IF;
    END LOOP;
  END IF;
END;
$$;

GRANT EXECUTE ON FUNCTION public.log_state_change(text, uuid, uuid, text, text, text, text, uuid[], text) TO authenticated;

-- 4. RLS hardening
-- Only admins may hard-delete assets (soft-delete via is_deleted is preferred)
DROP POLICY IF EXISTS "Admins can delete assets" ON public.assets;
CREATE POLICY "Admins can delete assets"
  ON public.assets FOR DELETE
  USING (public.has_role(auth.uid(), 'admin'));

-- Patients cannot update aligner_changes; only staff with patient access can
DROP POLICY IF EXISTS "Staff update aligner stages" ON public.aligner_changes;
CREATE POLICY "Staff update aligner stages"
  ON public.aligner_changes FOR UPDATE
  USING (
    NOT public.has_role(auth.uid(), 'patient')
    AND EXISTS (
      SELECT 1 FROM public.aligner_treatments t
      WHERE t.id = aligner_changes.treatment_id
        AND public.can_access_patient(auth.uid(), t.patient_id)
    )
  );

-- Allow patients to confirm their own current stage (insert-style update of confirmed_at) via the aligner-confirm-token flow only.
-- Direct patient updates blocked above; the SECURITY DEFINER token function handles patient confirmations.
