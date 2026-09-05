-- 1. snapshot before
SELECT public.access_parity_take('pre_deleted_entity_gap');

-- 2. project access: a deleted record grants nothing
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
            (ua.assignment_entity_id IS NOT NULL
             AND EXISTS (
               SELECT 1 FROM public.settings_entities ae
                WHERE ae.id = ua.assignment_entity_id
                  AND COALESCE(ae.is_deleted, false) = false
             )
             AND (
                  (ua.assignment_type = 'clinic'  AND ua.assignment_entity_id = p.clinic_id)
               OR (ua.assignment_type = 'lab'     AND ua.assignment_entity_id = p.lab_id)
               OR (ua.assignment_type = 'company' AND ua.assignment_entity_id = p.company_id)
               OR (ua.assignment_type = 'doctor'  AND ua.assignment_entity_id = p.doctor_id)
            ))
            OR (ua.assignment_type = 'patient' AND ua.assignment_value = p.id::text)
          )
        )
        OR EXISTS (
          SELECT 1
            FROM public.circles c
            JOIN public.circle_members m ON m.circle_id = c.id
            JOIN public.settings_entities se ON se.id = c.source_entity_id
           WHERE c.is_deleted = false
             AND COALESCE(se.is_deleted, false) = false
             AND c.source_entity_id IN (p.clinic_id, p.lab_id, p.company_id, p.doctor_id)
             AND (
                  (m.member_type = 'user' AND m.member_id = _user_id)
               OR (m.member_type = 'entity' AND EXISTS (
                     SELECT 1 FROM public.entity_users eu
                      JOIN public.settings_entities me ON me.id = eu.entity_id
                      WHERE eu.user_id = _user_id
                        AND eu.entity_id = m.member_id
                        AND eu.removed_at IS NULL
                        AND COALESCE(me.is_deleted, false) = false))
             )
        )
      )
    )
  $function$;

-- 3. record visibility: deleted records are invisible, deleted memberships grant nothing
CREATE OR REPLACE FUNCTION public.can_read_entity(_user uuid, _entity uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT _user IS NOT NULL AND _entity IS NOT NULL AND (
    public.has_role(_user, 'admin')
    OR (
      EXISTS (
        SELECT 1 FROM public.settings_entities t
         WHERE t.id = _entity AND COALESCE(t.is_deleted, false) = false
      )
      AND (
        EXISTS (
          SELECT 1 FROM public.entity_users eu
          WHERE eu.user_id = _user AND eu.entity_id = _entity AND eu.removed_at IS NULL
        )
        OR EXISTS (
          SELECT 1 FROM public.user_assignments ua
          WHERE ua.user_id = _user
            AND ua.assignment_entity_id = _entity
            AND (ua.expires_at IS NULL OR ua.expires_at > now())
        )
        OR EXISTS (
          SELECT 1 FROM public.circle_resources cr
          JOIN public.circles c ON c.id = cr.circle_id AND COALESCE(c.is_deleted, false) = false
          WHERE cr.resource_type = 'entity' AND cr.resource_id = _entity
            AND public.circle_has_member(c.id, _user)
        )
        OR EXISTS (
          SELECT 1 FROM public.circles c
          WHERE c.source_entity_id = _entity AND COALESCE(c.is_deleted, false) = false
            AND public.circle_has_member(c.id, _user)
        )
        OR EXISTS (
          SELECT 1
          FROM public.settings_entities se
          JOIN public.entity_users eu
            ON eu.user_id = _user AND eu.removed_at IS NULL
          JOIN public.settings_entities mine ON mine.id = eu.entity_id
          WHERE se.id = _entity
            AND se.org_id IS NOT NULL
            AND mine.org_id = se.org_id
            AND COALESCE(mine.is_deleted, false) = false
        )
      )
    )
  )
$function$;

-- 4. snapshot after + assert direction: no cell may gain access
SELECT public.access_parity_take('post_deleted_entity_gap');

DO $$
DECLARE v_gained int; v_lost int;
BEGIN
  SELECT count(*) INTO v_gained
    FROM public.access_parity_snapshots a
    JOIN public.access_parity_snapshots b
      ON b.label = 'post_deleted_entity_gap'
     AND b.kind = a.kind
     AND b.user_id = a.user_id
     AND coalesce(b.patient_id::text,'') = coalesce(a.patient_id::text,'')
     AND coalesce(b.module,'') = coalesce(a.module,'')
     AND coalesce(b.action,'') = coalesce(a.action,'')
     AND coalesce(b.resource,'') = coalesce(a.resource,'')
   WHERE a.label = 'pre_deleted_entity_gap'
     AND a.granted IS NOT TRUE AND b.granted IS TRUE;

  SELECT count(*) INTO v_lost
    FROM public.access_parity_snapshots a
    JOIN public.access_parity_snapshots b
      ON b.label = 'post_deleted_entity_gap'
     AND b.kind = a.kind
     AND b.user_id = a.user_id
     AND coalesce(b.patient_id::text,'') = coalesce(a.patient_id::text,'')
     AND coalesce(b.module,'') = coalesce(a.module,'')
     AND coalesce(b.action,'') = coalesce(a.action,'')
     AND coalesce(b.resource,'') = coalesce(a.resource,'')
   WHERE a.label = 'pre_deleted_entity_gap'
     AND a.granted IS TRUE AND b.granted IS NOT TRUE;

  RAISE NOTICE 'deleted-entity gap fix: gained=%, lost=%', v_gained, v_lost;
  IF v_gained > 0 THEN
    RAISE EXCEPTION 'Refused: % access cells would be GAINED by this change', v_gained;
  END IF;
END $$;