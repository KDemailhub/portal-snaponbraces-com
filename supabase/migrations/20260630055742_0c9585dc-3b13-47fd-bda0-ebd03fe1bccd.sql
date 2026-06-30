ALTER TABLE public.patients ADD COLUMN IF NOT EXISTS thumbnail_url text;
ALTER TABLE public.settings_entities ADD COLUMN IF NOT EXISTS thumbnail_url text;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS thumbnail_url text;