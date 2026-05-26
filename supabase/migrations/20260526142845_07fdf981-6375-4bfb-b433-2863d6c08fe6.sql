
-- Extend can_access_storage_path so non-admin viewers can read case-files
-- belonging to patients/projects they have access to, even when the file's
-- path starts with the uploader's user_id (the historical layout
-- "<uploader_uid>/case-requests/<file>" or "<uploader_uid>/<plan_id>/<file>").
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

  -- Owner upload (their own folder), or first-segment-is-uuid heuristics.
  IF _first ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    BEGIN _uid := _first::uuid; EXCEPTION WHEN OTHERS THEN _uid := NULL; END;
    IF _uid IS NOT NULL THEN
      IF _uid = _user_id THEN RETURN true; END IF;
      IF public.can_access_patient(_user_id, _uid) THEN RETURN true; END IF;
      IF public.can_access_plan_by_id(_user_id, _uid) THEN RETURN true; END IF;
    END IF;
  ELSE
    -- prefix folder (e.g. "quick-capture/<uid>/...") — second segment may be the uid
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

  -- NEW: resolve the file to a project via the assets table (assets.case_id IS patient_id).
  SELECT a.case_id INTO _patient_id
    FROM public.assets a
   WHERE a.case_id IS NOT NULL
     AND (a.file_url = _path OR a.file_url LIKE '%/case-files/' || _path)
   LIMIT 1;
  IF _patient_id IS NOT NULL AND public.can_access_patient(_user_id, _patient_id) THEN
    RETURN true;
  END IF;

  -- NEW: resolve via case_requests.attachments (JSONB array of {url,...}).
  SELECT cr.patient_id INTO _patient_id
    FROM public.case_requests cr
    CROSS JOIN LATERAL jsonb_array_elements(COALESCE(cr.attachments, '[]'::jsonb)) f
   WHERE cr.patient_id IS NOT NULL
     AND (f->>'url') LIKE '%/case-files/' || _path
   LIMIT 1;
  IF _patient_id IS NOT NULL AND public.can_access_patient(_user_id, _patient_id) THEN
    RETURN true;
  END IF;

  RETURN false;
END;
$$;

-- Supporting indexes for the new lookups. Use a trigram-friendly btree on the
-- suffix of file_url; for the common case the equality/LIKE prefix is bounded
-- enough that a plain functional index on the tail substring helps.
CREATE INDEX IF NOT EXISTS idx_assets_file_url ON public.assets (file_url);
CREATE INDEX IF NOT EXISTS idx_case_requests_patient_id ON public.case_requests (patient_id);
