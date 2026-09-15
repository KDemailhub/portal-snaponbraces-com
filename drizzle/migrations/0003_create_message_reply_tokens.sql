CREATE TABLE public.message_reply_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  communication_id uuid NOT NULL,
  subject text,
  case_id uuid,
  recipient_email text NOT NULL,
  recipient_name text,
  entity_id uuid,
  user_id uuid,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  use_count integer NOT NULL DEFAULT 0,
  last_used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_mrt_communication ON public.message_reply_tokens(communication_id);
CREATE INDEX idx_mrt_subject ON public.message_reply_tokens(subject);

GRANT ALL ON public.message_reply_tokens TO service_role;
GRANT SELECT ON public.message_reply_tokens TO authenticated;

ALTER TABLE public.message_reply_tokens ENABLE ROW LEVEL SECURITY;

-- Admins may audit reply links. Nobody else can read them, and the raw token
-- is never stored: only its hash, so a leaked row cannot be replayed.
CREATE POLICY "Admins read reply tokens" ON public.message_reply_tokens
  FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));