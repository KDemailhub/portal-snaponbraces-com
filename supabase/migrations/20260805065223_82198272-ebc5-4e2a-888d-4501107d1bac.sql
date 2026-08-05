ALTER TABLE public.invoices ADD COLUMN IF NOT EXISTS appointment_id uuid REFERENCES public.appointments(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_invoices_appointment_id ON public.invoices(appointment_id);
CREATE INDEX IF NOT EXISTS idx_procedure_records_appointment_id ON public.procedure_records(appointment_id);

-- visits has no appointment_id column, so no backfill is possible.