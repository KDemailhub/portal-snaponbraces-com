CREATE TABLE public.inbound_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sender_email text NOT NULL,
  sender_name text NOT NULL,
  phone text,
  subject text NOT NULL,
  body text NOT NULL,
  status text NOT NULL DEFAULT 'pending_verification' CHECK (status IN ('pending_verification','junk','inbox')),
  verify_token_hash text,
  verify_expires_at timestamptz,
  verified_at timestamptz,
  reviewed_by uuid,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX inbound_messages_status_idx ON public.inbound_messages(status, created_at DESC);
CREATE INDEX inbound_messages_email_idx ON public.inbound_messages(lower(sender_email), created_at DESC);
GRANT SELECT, UPDATE ON public.inbound_messages TO authenticated;
GRANT ALL ON public.inbound_messages TO service_role;
ALTER TABLE public.inbound_messages ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins read inbound" ON public.inbound_messages FOR SELECT TO authenticated USING (public.has_role(auth.uid(),'admin'));
CREATE POLICY "Admins review inbound" ON public.inbound_messages FOR UPDATE TO authenticated USING (public.has_role(auth.uid(),'admin')) WITH CHECK (public.has_role(auth.uid(),'admin') AND status IN ('junk','inbox'));

CREATE TABLE public.inbound_senders (
  email text PRIMARY KEY CHECK (email = lower(email)),
  trust text NOT NULL CHECK (trust IN ('allowed','blocked')),
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.inbound_senders TO authenticated;
GRANT ALL ON public.inbound_senders TO service_role;
ALTER TABLE public.inbound_senders ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins manage senders" ON public.inbound_senders FOR ALL TO authenticated USING (public.has_role(auth.uid(),'admin')) WITH CHECK (public.has_role(auth.uid(),'admin'));