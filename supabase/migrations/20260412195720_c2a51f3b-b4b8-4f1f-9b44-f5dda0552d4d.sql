
-- 1. Install handle_new_user trigger on auth.users
CREATE OR REPLACE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_user();

-- 2. Add is_deleted to clinical_findings
ALTER TABLE public.clinical_findings ADD COLUMN IF NOT EXISTS is_deleted boolean DEFAULT false;

-- 3. Add is_deleted to procedure_records
ALTER TABLE public.procedure_records ADD COLUMN IF NOT EXISTS is_deleted boolean DEFAULT false;

-- 4. Add is_deleted to clinical_notes
ALTER TABLE public.clinical_notes ADD COLUMN IF NOT EXISTS is_deleted boolean DEFAULT false;

-- 5. Add is_deleted to patient_consents
ALTER TABLE public.patient_consents ADD COLUMN IF NOT EXISTS is_deleted boolean DEFAULT false;

-- 6. Add is_deleted to appointments
ALTER TABLE public.appointments ADD COLUMN IF NOT EXISTS is_deleted boolean DEFAULT false;

-- 7. Add is_deleted to communications
ALTER TABLE public.communications ADD COLUMN IF NOT EXISTS is_deleted boolean DEFAULT false;

-- 8. Add is_deleted to treatment_plan_options
ALTER TABLE public.treatment_plan_options ADD COLUMN IF NOT EXISTS is_deleted boolean DEFAULT false;
