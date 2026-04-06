ALTER TABLE public.assets ADD COLUMN IF NOT EXISTS tags text[] DEFAULT '{}';

CREATE INDEX IF NOT EXISTS idx_assets_tags ON public.assets USING GIN(tags);