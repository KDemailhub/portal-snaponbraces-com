ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS is_internal boolean NOT NULL DEFAULT true;

-- Backfill: mark as external anyone who has no role AND is self-assigned as a patient
UPDATE public.profiles p
SET is_internal = false
WHERE NOT EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = p.user_id)
  AND EXISTS (
    SELECT 1 FROM public.user_assignments ua
    WHERE ua.user_id = p.user_id AND ua.assignment_type = 'patient'
  );