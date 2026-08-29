-- 1. Hidden embedded viewer URLs (admin-only)
CREATE TABLE public.plan_embeds (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  plan_id UUID NOT NULL REFERENCES public.treatment_plans(id) ON DELETE CASCADE,
  section_key TEXT NOT NULL,
  url TEXT NOT NULL,
  label TEXT,
  aspect TEXT NOT NULL DEFAULT '16/9',
  mask_corners JSONB NOT NULL DEFAULT '["top-right"]'::jsonb,
  created_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (plan_id, section_key)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.plan_embeds TO authenticated;
GRANT ALL ON public.plan_embeds TO service_role;
ALTER TABLE public.plan_embeds ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins manage plan embeds" ON public.plan_embeds FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin')) WITH CHECK (public.has_role(auth.uid(), 'admin'));

CREATE TRIGGER plan_embeds_updated_at BEFORE UPDATE ON public.plan_embeds
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- 2. Short-lived opaque viewer tokens (server-role only; no client access)
CREATE TABLE public.plan_embed_tokens (
  token TEXT NOT NULL PRIMARY KEY,
  embed_id UUID NOT NULL REFERENCES public.plan_embeds(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL,
  share_token TEXT,
  minted_for UUID,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT ALL ON public.plan_embed_tokens TO service_role;
ALTER TABLE public.plan_embed_tokens ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Service role only embed tokens" ON public.plan_embed_tokens FOR ALL TO service_role
  USING (true) WITH CHECK (true);
CREATE INDEX plan_embed_tokens_expires_idx ON public.plan_embed_tokens (expires_at);

-- 3. Guest remarks on shared plan links
ALTER TABLE public.plan_remarks
  ALTER COLUMN user_id DROP NOT NULL,
  ADD COLUMN is_guest BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN guest_name TEXT,
  ADD COLUMN guest_phone TEXT,
  ADD COLUMN guest_email TEXT,
  ADD COLUMN guest_ip TEXT,
  ADD COLUMN guest_location TEXT,
  ADD COLUMN share_token TEXT;

-- Guest rows carry no user_id; signed-in rows must keep one.
ALTER TABLE public.plan_remarks
  ADD CONSTRAINT plan_remarks_author_present
  CHECK ((is_guest AND user_id IS NULL) OR (NOT is_guest AND user_id IS NOT NULL));

CREATE INDEX plan_remarks_guest_idx ON public.plan_remarks (plan_id, is_guest, created_at DESC);

-- Admins can delete guest remarks to clear clutter.
CREATE POLICY "Admins delete guest remarks" ON public.plan_remarks FOR DELETE TO authenticated
  USING (public.has_role(auth.uid(), 'admin') AND is_guest);

-- 4. Per-link guest remark controls on the plan
ALTER TABLE public.treatment_plans
  ADD COLUMN guest_remarks_enabled BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN guest_remark_cap INTEGER DEFAULT 3;

COMMENT ON COLUMN public.treatment_plans.guest_remark_cap IS 'Max guest remarks per share link. NULL = unlimited, 0 = none.';