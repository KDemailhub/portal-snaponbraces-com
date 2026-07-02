ALTER TABLE public.treatment_plans
ADD COLUMN IF NOT EXISTS plan_preset_id uuid;

COMMENT ON COLUMN public.treatment_plans.plan_preset_id IS 'Source plan preset used to resolve current builder section titles for plan rendering and shared links.';