UPDATE public.user_archives
SET snapshot = jsonb_set(snapshot, '{profile,password_hint}', 'null'::jsonb, false)
WHERE snapshot ? 'profile' AND snapshot->'profile' ? 'password_hint';

ALTER TABLE public.profiles DROP COLUMN IF EXISTS password_hint;
ALTER TABLE public.user_archives DROP COLUMN IF EXISTS password_hint;