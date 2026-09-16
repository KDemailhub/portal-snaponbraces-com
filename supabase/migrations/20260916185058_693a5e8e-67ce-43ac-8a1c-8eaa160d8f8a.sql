REVOKE ALL ON FUNCTION public.can_manage_stock_takes(uuid) FROM public;
REVOKE ALL ON FUNCTION public.can_manage_stock_takes(uuid) FROM anon;
REVOKE ALL ON FUNCTION public.apply_stock_take(uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.can_manage_stock_takes(uuid) TO authenticated;
