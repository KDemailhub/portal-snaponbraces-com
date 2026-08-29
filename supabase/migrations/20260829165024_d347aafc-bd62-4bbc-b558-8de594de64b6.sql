-- Guest remarks: safe-by-default and phase-level control.
ALTER TABLE public.treatment_plans ALTER COLUMN guest_remarks_enabled SET DEFAULT false;
UPDATE public.treatment_plans SET guest_remarks_enabled = false WHERE guest_remarks_enabled IS NOT FALSE;

ALTER TABLE public.phases
  ADD COLUMN IF NOT EXISTS guest_remarks_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS guest_remark_cap integer DEFAULT 3;

COMMENT ON COLUMN public.phases.guest_remarks_enabled IS 'Whether holders of this phase share link may post a remark. Off unless staff deliberately enable it.';
COMMENT ON COLUMN public.phases.guest_remark_cap IS 'Max guest remarks accepted on this phase share token. NULL = unlimited, 0 = closed.';