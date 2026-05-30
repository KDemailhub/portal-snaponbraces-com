ALTER TABLE public.booking_link_settings ADD COLUMN IF NOT EXISTS timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata';
ALTER TABLE public.provider_booking_settings ADD COLUMN IF NOT EXISTS timezone TEXT;