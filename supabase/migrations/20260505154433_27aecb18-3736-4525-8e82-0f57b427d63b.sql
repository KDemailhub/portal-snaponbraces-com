
ALTER TABLE public.device_lots REPLICA IDENTITY FULL;
ALTER TABLE public.vendor_orders REPLICA IDENTITY FULL;
DO $$
BEGIN
  BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.device_lots;
  EXCEPTION WHEN duplicate_object THEN NULL;
  END;
  BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.vendor_orders;
  EXCEPTION WHEN duplicate_object THEN NULL;
  END;
END$$;
