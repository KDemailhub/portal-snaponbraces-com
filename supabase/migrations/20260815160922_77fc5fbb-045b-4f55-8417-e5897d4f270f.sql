CREATE OR REPLACE FUNCTION public.can_access_patient(_user_id uuid, _patient_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM patients p
    WHERE p.id = _patient_id
    AND (
      p.user_id = _user_id
      OR p.primary_user_id = _user_id
      OR p.secondary_user_id = _user_id
      OR EXISTS (
        SELECT 1 FROM user_assignments ua
        WHERE ua.user_id = _user_id
        AND (ua.expires_at IS NULL OR ua.expires_at > now())
        AND (
          -- ID branch (canonical)
          (ua.assignment_entity_id IS NOT NULL AND (
               (ua.assignment_type = 'clinic'  AND ua.assignment_entity_id = p.clinic_id)
            OR (ua.assignment_type = 'lab'     AND ua.assignment_entity_id = p.lab_id)
            OR (ua.assignment_type = 'company' AND ua.assignment_entity_id = p.company_id)
            OR (ua.assignment_type = 'doctor'  AND ua.assignment_entity_id = p.doctor_id)
          ))
          OR (ua.assignment_type = 'patient' AND ua.assignment_value = p.id::text)
          -- NAME FALLBACK (transitional; disable via app_settings.identity_name_fallback = false)
          OR (public.identity_name_fallback_enabled() AND (
               (ua.assignment_type = 'clinic'  AND ua.assignment_value = p.clinic_name)
            OR (ua.assignment_type = 'lab'     AND ua.assignment_value = p.lab_name)
            OR (ua.assignment_type = 'company' AND ua.assignment_value = p.company_name)
            OR (ua.assignment_type = 'doctor'  AND ua.assignment_value = p.doctor_name)
          ))
        )
      )
      -- CIRCLE BRANCH (Turn 5, additive only). Membership of an entity's
      -- auto-Circle reaches that entity's projects. member_type = 'patient' is
      -- deliberately NOT read: patient membership grants nothing clinical.
      OR EXISTS (
        SELECT 1
          FROM public.circles c
          JOIN public.circle_members m ON m.circle_id = c.id
         WHERE c.is_deleted = false
           AND c.source_entity_id IS NOT NULL
           AND c.source_entity_id IN (p.clinic_id, p.lab_id, p.company_id, p.doctor_id)
           AND (
                (m.member_type = 'user' AND m.member_id = _user_id)
             OR (m.member_type = 'entity' AND EXISTS (
                   SELECT 1 FROM public.entity_users eu
                    WHERE eu.user_id = _user_id
                      AND eu.entity_id = m.member_id
                      AND eu.removed_at IS NULL))
           )
      )
    )
  )
$function$;