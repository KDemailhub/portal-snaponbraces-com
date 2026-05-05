-- Phase I: Realtime + RLS audit
-- Ensure REPLICA IDENTITY FULL on all realtime-published tables so UPDATE payloads carry old/new rows for client diffing.
ALTER TABLE public.appointments REPLICA IDENTITY FULL;
ALTER TABLE public.patients REPLICA IDENTITY FULL;
ALTER TABLE public.journeys REPLICA IDENTITY FULL;
ALTER TABLE public.journey_steps REPLICA IDENTITY FULL;
ALTER TABLE public.entity_links REPLICA IDENTITY FULL;
ALTER TABLE public.phases REPLICA IDENTITY FULL;
ALTER TABLE public.treatment_plans REPLICA IDENTITY FULL;
ALTER TABLE public.invoices REPLICA IDENTITY FULL;
ALTER TABLE public.notifications REPLICA IDENTITY FULL;
ALTER TABLE public.production_jobs REPLICA IDENTITY FULL;
ALTER TABLE public.production_batches REPLICA IDENTITY FULL;
ALTER TABLE public.signed_consents REPLICA IDENTITY FULL;
ALTER TABLE public.patient_portal_actions REPLICA IDENTITY FULL;
ALTER TABLE public.case_requests REPLICA IDENTITY FULL;
ALTER TABLE public.assets REPLICA IDENTITY FULL;
ALTER TABLE public.quick_captures REPLICA IDENTITY FULL;
ALTER TABLE public.device_lots REPLICA IDENTITY FULL;
ALTER TABLE public.vendor_orders REPLICA IDENTITY FULL;
