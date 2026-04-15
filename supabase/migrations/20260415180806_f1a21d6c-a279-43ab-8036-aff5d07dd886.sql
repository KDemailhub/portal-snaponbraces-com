
-- Function to return available slots for a provider on a given date (RBAC-safe, no patient data exposed)
CREATE OR REPLACE FUNCTION public.get_available_slots(
  _provider_id uuid,
  _date date,
  _slot_duration_minutes integer DEFAULT 30
)
RETURNS TABLE(slot_start time, slot_end time, is_available boolean)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  work_start time := '09:00'::time;
  work_end time := '18:00'::time;
  current_slot time;
BEGIN
  current_slot := work_start;
  WHILE current_slot + (_slot_duration_minutes * interval '1 minute') <= work_end LOOP
    slot_start := current_slot;
    slot_end := current_slot + (_slot_duration_minutes * interval '1 minute');
    is_available := NOT EXISTS (
      SELECT 1 FROM appointments a
      WHERE a.provider_id = _provider_id
        AND a.appointment_date = _date
        AND a.status NOT IN ('cancelled', 'rejected')
        AND a.is_deleted = false
        AND a.start_time < slot_end
        AND (a.end_time IS NULL OR a.end_time > slot_start)
        AND (a.end_time IS NOT NULL OR (a.start_time + (COALESCE(a.duration_minutes, 30) * interval '1 minute')) > slot_start)
    );
    RETURN NEXT;
    current_slot := current_slot + (_slot_duration_minutes * interval '1 minute');
  END LOOP;
END;
$$;

-- Allow patients to INSERT appointments with pending_confirmation status
CREATE POLICY "Patient can request appointments"
ON public.appointments
FOR INSERT
TO authenticated
WITH CHECK (
  has_role(auth.uid(), 'patient'::text)
  AND status = 'pending_confirmation'
);

-- Allow patients to update their own pending appointments (e.g. cancel)
CREATE POLICY "Patient can cancel own pending appointments"
ON public.appointments
FOR UPDATE
TO authenticated
USING (
  has_role(auth.uid(), 'patient'::text)
  AND status = 'pending_confirmation'
  AND EXISTS (
    SELECT 1 FROM patients p
    JOIN user_assignments ua ON ua.assignment_type = 'patient' AND ua.assignment_value = p.id::text AND ua.user_id = auth.uid()
    WHERE p.id = appointments.patient_id
  )
);
