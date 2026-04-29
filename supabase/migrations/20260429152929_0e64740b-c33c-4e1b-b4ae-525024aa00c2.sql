REVOKE EXECUTE ON FUNCTION public.tg_vendor_order_inbox_step() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.tg_vendor_order_close_step() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.bulk_update_device_lot_status(uuid[], text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bulk_update_device_lot_status(uuid[], text, text) TO authenticated;