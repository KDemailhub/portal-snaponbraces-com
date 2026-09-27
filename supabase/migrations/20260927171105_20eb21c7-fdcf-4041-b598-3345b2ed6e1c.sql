ALTER TABLE public.procedure_records
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

UPDATE public.procedure_records SET updated_at = created_at WHERE updated_at IS DISTINCT FROM created_at AND created_at IS NOT NULL;

CREATE OR REPLACE FUNCTION public.set_updated_at_stamp()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS procedure_records_set_updated_at ON public.procedure_records;
CREATE TRIGGER procedure_records_set_updated_at
  BEFORE UPDATE ON public.procedure_records
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at_stamp();