
ALTER TABLE public.notification_templates
  ADD COLUMN IF NOT EXISTS notify_related_parties boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS notify_actor boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS notify_admins boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS recipient_roles jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS is_inapp_enabled boolean NOT NULL DEFAULT true;

-- Sensible defaults: admins should hear about security/system/user events only.
UPDATE public.notification_templates
SET notify_admins = true
WHERE event_type IN ('critical_event','user_registered','low_stock_alert','inventory.low_stock');

-- Patient-side updates default to related parties only (already the default), no admin.
-- Appointment requests can also include coordinators/customer_agent via recipient_roles when configured by admin.
