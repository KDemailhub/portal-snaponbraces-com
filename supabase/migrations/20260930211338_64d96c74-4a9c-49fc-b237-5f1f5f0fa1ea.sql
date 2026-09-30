-- Track what a Quick Capture review actually wrote, so re-opening a reviewed
-- capture can never duplicate clinical or financial records.
ALTER TABLE public.quick_captures
  ADD COLUMN IF NOT EXISTS applied_at timestamptz,
  ADD COLUMN IF NOT EXISTS applied_by uuid,
  ADD COLUMN IF NOT EXISTS applied_blocks jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS applied_outputs jsonb NOT NULL DEFAULT '{}'::jsonb;

COMMENT ON COLUMN public.quick_captures.applied_blocks IS 'Map of block key -> applied timestamp/engine; a block present here is never written again.';
COMMENT ON COLUMN public.quick_captures.applied_outputs IS 'Durable receipt of what was created (booking url, invoice id, plan option id, counts).';