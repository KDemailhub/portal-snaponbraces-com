DROP TRIGGER IF EXISTS trg_expenses_freeze_fx ON public.expenses;
DROP TRIGGER IF EXISTS trg_invoices_freeze_fx ON public.invoices;
DROP TRIGGER IF EXISTS trg_receipts_inherit_fx ON public.receipts;
DROP TRIGGER IF EXISTS trg_emit_inventory_low_stock ON public.inventory_items;
DROP TRIGGER IF EXISTS trg_shipment_autoexpense ON public.shipments;
DROP TRIGGER IF EXISTS trg_vendor_order_autoexpense ON public.vendor_orders;

DROP VIEW IF EXISTS public.v_lot_financials;
DROP VIEW IF EXISTS public.v_vendor_performance;

ALTER TABLE public.expenses
  ALTER COLUMN amount TYPE numeric(14,2),
  ALTER COLUMN amount_base TYPE numeric(14,2),
  ALTER COLUMN fx_rate TYPE numeric(14,6);

ALTER TABLE public.invoices
  ALTER COLUMN amount_usd TYPE numeric(14,2),
  ALTER COLUMN amount_base TYPE numeric(14,2),
  ALTER COLUMN balance_due TYPE numeric(14,2),
  ALTER COLUMN exchange_rate TYPE numeric(14,6);

ALTER TABLE public.receipts
  ALTER COLUMN amount TYPE numeric(14,2),
  ALTER COLUMN amount_base TYPE numeric(14,2),
  ALTER COLUMN fx_rate TYPE numeric(14,6);

ALTER TABLE public.presets
  ALTER COLUMN fee_usd TYPE numeric(14,2),
  ALTER COLUMN unit_price TYPE numeric(14,2),
  ALTER COLUMN discount_value TYPE numeric(14,2),
  ALTER COLUMN tax_rate TYPE numeric(9,3);

ALTER TABLE public.procedure_records
  ALTER COLUMN fee TYPE numeric(14,2);

ALTER TABLE public.products
  ALTER COLUMN base_price TYPE numeric(14,2),
  ALTER COLUMN freight_per_unit TYPE numeric(14,2);

ALTER TABLE public.product_variants
  ALTER COLUMN price_override TYPE numeric(14,2),
  ALTER COLUMN freight_override TYPE numeric(14,2),
  ALTER COLUMN stock_qty TYPE numeric(14,3);

ALTER TABLE public.shipments
  ALTER COLUMN shipping_cost TYPE numeric(14,2);

ALTER TABLE public.treatment_plan_options
  ALTER COLUMN total_estimate TYPE numeric(14,2);

ALTER TABLE public.vendor_orders
  ALTER COLUMN cost_amount TYPE numeric(14,2);

ALTER TABLE public.case_request_items
  ALTER COLUMN qty TYPE numeric(14,3),
  ALTER COLUMN rate TYPE numeric(14,2);

ALTER TABLE public.inventory_items
  ALTER COLUMN cost_per_unit TYPE numeric(14,2),
  ALTER COLUMN current_stock TYPE numeric(14,3),
  ALTER COLUMN min_stock TYPE numeric(14,3);

ALTER TABLE public.inventory_transactions
  ALTER COLUMN qty TYPE numeric(14,3);

CREATE TRIGGER trg_expenses_freeze_fx BEFORE INSERT OR UPDATE OF amount, fx_rate, currency, base_currency
  ON public.expenses FOR EACH ROW EXECUTE FUNCTION expenses_freeze_fx();
CREATE TRIGGER trg_invoices_freeze_fx BEFORE INSERT OR UPDATE OF amount_usd, exchange_rate, currency_local
  ON public.invoices FOR EACH ROW EXECUTE FUNCTION invoices_freeze_fx();
CREATE TRIGGER trg_receipts_inherit_fx BEFORE INSERT OR UPDATE OF amount, invoice_id
  ON public.receipts FOR EACH ROW EXECUTE FUNCTION receipts_inherit_fx();
CREATE TRIGGER trg_emit_inventory_low_stock AFTER UPDATE OF current_stock, min_stock
  ON public.inventory_items FOR EACH ROW EXECUTE FUNCTION emit_inventory_low_stock();
CREATE TRIGGER trg_shipment_autoexpense BEFORE INSERT OR UPDATE OF shipping_cost, cost_currency, is_billable, client_visible, courier_name, patient_id
  ON public.shipments FOR EACH ROW EXECUTE FUNCTION tg_shipment_autoexpense();
CREATE TRIGGER trg_vendor_order_autoexpense BEFORE INSERT OR UPDATE OF cost_amount, cost_currency, is_billable, client_visible, vendor_name
  ON public.vendor_orders FOR EACH ROW EXECUTE FUNCTION tg_vendor_order_autoexpense();

CREATE VIEW public.v_lot_financials WITH (security_invoker = true) AS
 SELECT dl.id AS lot_id,
    'device_lot'::text AS lot_kind,
    dl.patient_id,
    dl.device_type,
    dl.status AS lot_status,
    COALESCE(sum(vo.cost_amount) FILTER (WHERE vo.status <> 'cancelled'::text), 0::numeric) AS vendor_cost_total,
    COALESCE(s.shipping_cost, 0::numeric) AS shipping_cost_total,
    COALESCE(inv.invoice_total, 0::numeric) AS invoice_revenue_total,
    COALESCE(inv.invoice_total, 0::numeric) - COALESCE(sum(vo.cost_amount) FILTER (WHERE vo.status <> 'cancelled'::text), 0::numeric) - COALESCE(s.shipping_cost, 0::numeric) AS margin
   FROM device_lots dl
     LEFT JOIN vendor_orders vo ON vo.lot_kind = 'device_lot'::text AND vo.lot_id = dl.id
     LEFT JOIN shipments s ON s.id = dl.shipment_id
     LEFT JOIN LATERAL ( SELECT sum(i.amount_usd) AS invoice_total
           FROM invoices i
          WHERE i.patient_id = dl.patient_id AND i.is_deleted = false) inv ON true
  GROUP BY dl.id, s.shipping_cost, inv.invoice_total;

GRANT SELECT ON public.v_lot_financials TO anon, authenticated;
GRANT ALL ON public.v_lot_financials TO service_role;

CREATE VIEW public.v_vendor_performance WITH (security_invoker = true) AS
 SELECT vendor_entity_id,
    COALESCE(vendor_name, 'External Lab'::text) AS vendor_name,
    count(*) FILTER (WHERE status <> 'cancelled'::text) AS total_orders,
    count(*) FILTER (WHERE status = 'received'::text) AS received_orders,
    count(*) FILTER (WHERE status = 'cancelled'::text) AS cancelled_orders,
    count(*) FILTER (WHERE ack_received_at IS NOT NULL) AS acknowledged_orders,
    round(avg(EXTRACT(epoch FROM ack_received_at - created_at) / 3600.0) FILTER (WHERE ack_received_at IS NOT NULL), 1) AS avg_ack_hours,
    round(100.0 * count(*) FILTER (WHERE status = 'received'::text AND expected_arrival_date IS NOT NULL AND received_at::date <= expected_arrival_date)::numeric / NULLIF(count(*) FILTER (WHERE status = 'received'::text AND expected_arrival_date IS NOT NULL), 0)::numeric, 1) AS on_time_pct,
    COALESCE(sum(cost_amount) FILTER (WHERE status <> 'cancelled'::text), 0::numeric) AS total_spend,
    max(created_at) AS last_order_at
   FROM vendor_orders vo
  GROUP BY vendor_entity_id, vendor_name;

GRANT SELECT ON public.v_vendor_performance TO anon, authenticated;
GRANT ALL ON public.v_vendor_performance TO service_role;