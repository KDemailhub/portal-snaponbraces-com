-- Emailed replies arrive from someone who never signs in. sender_id must stay
-- a real login for existing reads, so the outside person's address is recorded
-- separately and used for display.
ALTER TABLE public.communications
  ADD COLUMN IF NOT EXISTS external_sender_email text;
