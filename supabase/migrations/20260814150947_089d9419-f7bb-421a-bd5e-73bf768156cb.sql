UPDATE public.event_reactions
SET config = config || jsonb_build_object('email_template','booking-request-decided','email_patient',true),
    updated_at = now()
WHERE event_type = 'booking.approved' AND name = 'notify_booking_approved';

UPDATE public.event_reactions
SET config = config || jsonb_build_object('email_template','event-update'),
    updated_at = now()
WHERE event_type IN ('invoice.cancelled','invoice.credited')
  AND name IN ('notify_billing_invoice_cancelled','notify_billing_invoice_credited');