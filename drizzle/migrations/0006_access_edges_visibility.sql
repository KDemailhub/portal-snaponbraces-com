-- One read-only source for "who can reach which project, and by what route".
-- Mirrors public.can_access_patient EXACTLY; access_edges_selftest() proves it.
CREATE OR REPLACE FUNCTION public.access_edges(_patient uuid DEFAULT NULL, _user uuid DEFAULT NULL)
RETURNS TABLE(patient_id uuid, user_id uuid, route text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  WITH gate AS (
    SELECT
      auth.uid() AS me,
      COALESCE(public.has_role(auth.uid(), 'admin'), false) AS is_admin,
      EXISTS (SELECT 1 FROM public.organisations o WHERE public.org_lead_of(auth.uid(), o.id)) AS is_lead
  ),
  scope AS (
    SELECT p.id, p.clinic_id, p.doctor_id, p.lab_id, p.company_id,
           p.user_id AS owner_a, p.primary_user_id AS owner_b, p.secondary_user_id AS owner_c
      FROM public.patients p, gate g
     WHERE (_patient IS NULL OR p.id = _patient)
       AND (g.is_admin OR g.is_lead OR public.can_access_patient(g.me, p.id))
  ),
  owners AS (
    SELECT s.id, u, 'owner'::text AS route
      FROM scope s
      CROSS JOIN LATERAL (VALUES (s.owner_a), (s.owner_b), (s.owner_c)) AS v(u)
     WHERE v.u IS NOT NULL
  ),
  assigned AS (
    SELECT s.id, ua.user_id AS u, ('record:' || ua.assignment_type)::text AS route
      FROM scope s
      JOIN public.user_assignments ua
        ON (ua.expires_at IS NULL OR ua.expires_at > now())
       AND (
            (ua.assignment_entity_id IS NOT NULL
             AND EXISTS (SELECT 1 FROM public.settings_entities ae
                          WHERE ae.id = ua.assignment_entity_id
                            AND COALESCE(ae.is_deleted, false) = false)
             AND ( (ua.assignment_type = 'clinic'  AND ua.assignment_entity_id = s.clinic_id)
                OR (ua.assignment_type = 'lab'     AND ua.assignment_entity_id = s.lab_id)
                OR (ua.assignment_type = 'company' AND ua.assignment_entity_id = s.company_id)
                OR (ua.assignment_type = 'doctor'  AND ua.assignment_entity_id = s.doctor_id) ))
         OR (ua.assignment_type = 'patient' AND ua.assignment_value = s.id::text)
       )
  ),
  circled AS (
    SELECT s.id, m.member_id AS u, 'circle'::text AS route
      FROM scope s
      JOIN public.circles c ON c.is_deleted = false
       AND c.source_entity_id IN (s.clinic_id, s.lab_id, s.company_id, s.doctor_id)
      JOIN public.settings_entities se ON se.id = c.source_entity_id
       AND COALESCE(se.is_deleted, false) = false
      JOIN public.circle_members m ON m.circle_id = c.id AND m.member_type = 'user'
    UNION ALL
    SELECT s.id, eu.user_id AS u, 'circle'::text AS route
      FROM scope s
      JOIN public.circles c ON c.is_deleted = false
       AND c.source_entity_id IN (s.clinic_id, s.lab_id, s.company_id, s.doctor_id)
      JOIN public.settings_entities se ON se.id = c.source_entity_id
       AND COALESCE(se.is_deleted, false) = false
      JOIN public.circle_members m ON m.circle_id = c.id AND m.member_type = 'entity'
      JOIN public.entity_users eu ON eu.entity_id = m.member_id AND eu.removed_at IS NULL
      JOIN public.settings_entities me ON me.id = eu.entity_id
       AND COALESCE(me.is_deleted, false) = false
  ),
  all_edges AS (
    SELECT * FROM owners UNION ALL SELECT * FROM assigned UNION ALL SELECT * FROM circled
  )
  SELECT DISTINCT e.id, e.u, e.route
    FROM all_edges e
   WHERE (_user IS NULL OR e.u = _user)
     AND EXISTS (SELECT 1 FROM public.profiles pr WHERE pr.user_id = e.u)
$$;

-- Equality proof: every (project, person) pair must agree with the authority.
CREATE OR REPLACE FUNCTION public.access_edges_selftest()
RETURNS TABLE(check_name text, passed boolean, detail text)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE v_mismatch integer; v_pairs integer;
BEGIN
  IF COALESCE(public.has_role(auth.uid(), 'admin'), false) IS NOT TRUE THEN
    RAISE EXCEPTION 'Admin only';
  END IF;

  WITH pairs AS (
    SELECT p.id AS pid, pr.user_id AS uid FROM public.patients p CROSS JOIN public.profiles pr
  ), cmp AS (
    SELECT pairs.pid, pairs.uid,
           public.can_access_patient(pairs.uid, pairs.pid) AS authority,
           EXISTS (SELECT 1 FROM public.access_edges(pairs.pid, pairs.uid)) AS displayed
      FROM pairs
  )
  SELECT count(*), count(*) FILTER (WHERE authority IS DISTINCT FROM displayed)
    INTO v_pairs, v_mismatch FROM cmp;

  RETURN QUERY SELECT 'edges match can_access_patient'::text,
                      v_mismatch = 0,
                      v_pairs || ' pairs checked, ' || v_mismatch || ' mismatched';
END;
$$;

-- Coverage map: one row per record — projects held, people who can reach them.
CREATE OR REPLACE FUNCTION public.entity_access_coverage()
RETURNS TABLE(entity_id uuid, entity_name text, entity_type text,
              projects integer, people integer, routes text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  WITH held AS (
    SELECT e.id, e.entity_name, e.entity_type,
           (SELECT count(*) FROM public.patients p
             WHERE p.archived_at IS NULL
               AND e.id IN (p.clinic_id, p.doctor_id, p.lab_id, p.company_id)) AS projects
      FROM public.settings_entities e
     WHERE COALESCE(e.is_deleted, false) = false
       AND COALESCE(public.has_role(auth.uid(), 'admin'), false)
  ),
  reach AS (
    SELECT h.id,
           count(DISTINCT x.user_id) AS people,
           string_agg(DISTINCT x.route, ', ' ORDER BY x.route) AS routes
      FROM held h
      LEFT JOIN LATERAL (
        SELECT ae.user_id, ae.route
          FROM public.patients p
          JOIN public.access_edges(p.id, NULL) ae ON true
         WHERE p.archived_at IS NULL
           AND h.id IN (p.clinic_id, p.doctor_id, p.lab_id, p.company_id)
      ) x ON true
     GROUP BY h.id
  )
  SELECT h.id, h.entity_name, h.entity_type, h.projects::int,
         COALESCE(r.people, 0)::int, COALESCE(r.routes, '')
    FROM held h LEFT JOIN reach r ON r.id = h.id
   ORDER BY COALESCE(r.people, 0) ASC, h.projects DESC, h.entity_name
$$;

-- Link-integrity register: the four ways a project goes quietly invisible.
CREATE OR REPLACE FUNCTION public.access_integrity_register()
RETURNS TABLE(kind text, subject_id uuid, subject text, detail text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT 'project_admin_only'::text, p.id, p.patient_name,
         'No one but a platform administrator can reach this project'
    FROM public.patients p
   WHERE p.archived_at IS NULL
     AND COALESCE(public.has_role(auth.uid(), 'admin'), false)
     AND NOT EXISTS (
       SELECT 1 FROM public.access_edges(p.id, NULL) ae
        WHERE COALESCE(public.has_role(ae.user_id, 'admin'), false) = false)
  UNION ALL
  SELECT 'record_without_login'::text, e.id, e.entity_name,
         'Record holds projects but no login is attached to it'
    FROM public.settings_entities e
   WHERE COALESCE(e.is_deleted, false) = false
     AND COALESCE(public.has_role(auth.uid(), 'admin'), false)
     AND EXISTS (SELECT 1 FROM public.patients p WHERE p.archived_at IS NULL
                  AND e.id IN (p.clinic_id, p.doctor_id, p.lab_id, p.company_id))
     AND NOT EXISTS (SELECT 1 FROM public.entity_users eu WHERE eu.entity_id = e.id AND eu.removed_at IS NULL)
     AND NOT EXISTS (SELECT 1 FROM public.user_assignments ua WHERE ua.assignment_entity_id = e.id
                      AND (ua.expires_at IS NULL OR ua.expires_at > now()))
  UNION ALL
  SELECT 'project_unlinked_name'::text, p.id, p.patient_name,
         'Clinic/doctor/lab is written as a name with no record linked'
    FROM public.patients p
   WHERE p.archived_at IS NULL
     AND COALESCE(public.has_role(auth.uid(), 'admin'), false)
     AND p.clinic_id IS NULL AND p.doctor_id IS NULL AND p.lab_id IS NULL AND p.company_id IS NULL
     AND COALESCE(p.clinic_name, p.doctor_name, p.lab_name, p.company_name) IS NOT NULL
  UNION ALL
  SELECT 'circle_without_members'::text, c.id, c.name,
         'Circle has no members, so it grants nothing'
    FROM public.circles c
   WHERE c.is_deleted = false
     AND COALESCE(public.has_role(auth.uid(), 'admin'), false)
     AND NOT EXISTS (SELECT 1 FROM public.circle_members m WHERE m.circle_id = c.id)
$$;

REVOKE ALL ON FUNCTION public.access_edges(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.access_edges_selftest() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.entity_access_coverage() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.access_integrity_register() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.access_edges(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.access_edges_selftest() TO authenticated;
GRANT EXECUTE ON FUNCTION public.entity_access_coverage() TO authenticated;
GRANT EXECUTE ON FUNCTION public.access_integrity_register() TO authenticated;