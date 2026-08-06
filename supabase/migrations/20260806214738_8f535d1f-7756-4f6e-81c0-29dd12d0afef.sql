UPDATE public.notification_templates
SET recipient_roles = '[]'::jsonb
WHERE recipient_roles IS NULL OR jsonb_typeof(recipient_roles) <> 'array';

ALTER TABLE public.notification_templates
  ALTER COLUMN recipient_roles SET DEFAULT '[]'::jsonb,
  ALTER COLUMN recipient_roles SET NOT NULL;

ALTER TABLE public.notification_templates
  DROP CONSTRAINT IF EXISTS notification_templates_recipient_roles_is_array;

ALTER TABLE public.notification_templates
  ADD CONSTRAINT notification_templates_recipient_roles_is_array
  CHECK (jsonb_typeof(recipient_roles) = 'array');