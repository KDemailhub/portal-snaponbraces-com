DROP VIEW IF EXISTS public.v_all_lots;
CREATE VIEW public.v_all_lots
WITH (security_invoker = true) AS
  SELECT id, 'aligner_lot'::text AS kind, patient_id, production_job_id, shipment_id,
         device_type, NULL::text AS device_subtype, 1 AS quantity, arch, status,
         approval_required, approved_at, eta_ship_date, eta_delivery_date,
         shipped_at, delivered_at, acknowledged_at, handed_over_at,
         notes, created_at, updated_at
    FROM public.aligner_lots
  UNION ALL
  SELECT id, 'device_lot'::text, patient_id, production_job_id, shipment_id,
         device_type, device_subtype, quantity, arch, status,
         approval_required, approved_at, eta_ship_date, eta_delivery_date,
         shipped_at, delivered_at, acknowledged_at, handed_over_at,
         notes, created_at, updated_at
    FROM public.device_lots;
GRANT SELECT ON public.v_all_lots TO authenticated;