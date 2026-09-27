DROP TRIGGER IF EXISTS trg_invoices_require_nonunit_fx ON public.invoices;
DROP FUNCTION IF EXISTS public.invoices_require_nonunit_fx();