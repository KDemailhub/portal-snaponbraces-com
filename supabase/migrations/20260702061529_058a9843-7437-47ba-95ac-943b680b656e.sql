CREATE OR REPLACE FUNCTION public.can_access_storage_path(_user_id uuid, _path text)
RETURNS boolean
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _first text;
  _uid uuid;
  _patient_id uuid;
BEGIN
  IF _user_id IS NULL OR _path IS NULL THEN RETURN false; END IF;
  IF public.has_role(_user_id, 'admin') THEN RETURN true; END IF;

  _first := split_part(_path, '/', 1);

  -- Owner upload, patient id, or plan id in the first segment.
  IF _first ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    BEGIN _uid := _first::uuid; EXCEPTION WHEN OTHERS THEN _uid := NULL; END;
    IF _uid IS NOT NULL THEN
      IF _uid = _user_id THEN RETURN true; END IF;
      IF public.can_access_patient(_user_id, _uid) THEN RETURN true; END IF;
      IF public.can_access_plan_by_id(_user_id, _uid) THEN RETURN true; END IF;
    END IF;
  ELSE
    -- Prefix folder layouts such as quick-capture/<uid>/... and plans/<plan_id>/...
    _first := split_part(_path, '/', 2);
    IF _first ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
      BEGIN _uid := _first::uuid; EXCEPTION WHEN OTHERS THEN _uid := NULL; END;
      IF _uid IS NOT NULL THEN
        IF _uid = _user_id THEN RETURN true; END IF;
        IF public.can_access_patient(_user_id, _uid) THEN RETURN true; END IF;
        IF public.can_access_plan_by_id(_user_id, _uid) THEN RETURN true; END IF;
      END IF;
    END IF;
  END IF;

  -- Resolve the storage path to a project via assets. Supports rows storing
  -- a bare path, an old public URL, or an old signed URL with ?token=...
  SELECT a.case_id INTO _patient_id
    FROM public.assets a
   WHERE a.case_id IS NOT NULL
     AND (
       a.file_url = _path
       OR split_part(split_part(a.file_url, '/case-files/', 2), '?', 1) = _path
     )
   LIMIT 1;
  IF _patient_id IS NOT NULL AND public.can_access_patient(_user_id, _patient_id) THEN
    RETURN true;
  END IF;

  -- Resolve via case request attachments with the same URL/path normalization.
  SELECT cr.patient_id INTO _patient_id
    FROM public.case_requests cr
    CROSS JOIN LATERAL jsonb_array_elements(COALESCE(cr.attachments, '[]'::jsonb)) f
   WHERE cr.patient_id IS NOT NULL
     AND (
       f->>'url' = _path
       OR split_part(split_part(f->>'url', '/case-files/', 2), '?', 1) = _path
     )
   LIMIT 1;
  IF _patient_id IS NOT NULL AND public.can_access_patient(_user_id, _patient_id) THEN
    RETURN true;
  END IF;

  RETURN false;
END;
$$;