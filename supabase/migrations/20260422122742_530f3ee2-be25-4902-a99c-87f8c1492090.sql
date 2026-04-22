ALTER TABLE public.quick_captures
  ADD COLUMN IF NOT EXISTS event_name TEXT,
  ADD COLUMN IF NOT EXISTS event_group_id UUID NOT NULL DEFAULT gen_random_uuid();

CREATE INDEX IF NOT EXISTS idx_quick_captures_event_group
  ON public.quick_captures(event_group_id);

CREATE INDEX IF NOT EXISTS idx_quick_captures_user_created
  ON public.quick_captures(user_id, created_at DESC);