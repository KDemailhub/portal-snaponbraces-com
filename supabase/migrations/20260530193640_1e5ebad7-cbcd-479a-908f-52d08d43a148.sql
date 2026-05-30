
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata';

-- Backfill any pre-existing nulls (DEFAULT only applies to new rows in some setups)
UPDATE public.profiles SET timezone = 'Asia/Kolkata' WHERE timezone IS NULL;

-- Replace the new-user trigger so the timezone metadata flows in
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (user_id, display_name, email, timezone)
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data->>'display_name', NEW.email),
    NEW.email,
    COALESCE(NULLIF(NEW.raw_user_meta_data->>'timezone', ''), 'Asia/Kolkata')
  );
  RETURN NEW;
END;
$$;
