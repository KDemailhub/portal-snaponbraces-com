-- =========================================================================
-- Round 7 / Batch 1: Privatize case-files bucket + access-gated policies
-- =========================================================================

-- 1) Flip bucket to private (no public-read).
UPDATE storage.buckets SET public = false WHERE id = 'case-files';

-- 2) Replace overly-permissive policies with access-helper-gated ones.
-- We derive the patient/plan/user owner from the first path segment.
-- Existing paths follow these conventions:
--   <user_id>/<plan_id>/...           (plan media, quick-capture, patient portal uploads)
--   <patient_id>/...                  (case submission attachments)
--   quick-capture/<user_id>/...       (quick-capture sheet)
-- The helper accepts a uuid in the first segment and grants access if:
--   - caller is admin, OR
--   - first segment is the caller's own user_id (their own uploads), OR
--   - first segment is a patient_id the caller can access, OR
--   - first segment is a plan_id whose patient the caller can access.

CREATE OR REPLACE FUNCTION public.can_access_storage_path(_user_id uuid, _path text)
RETURNS boolean
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _first text;
  _uid uuid;
BEGIN
  IF _user_id IS NULL OR _path IS NULL THEN RETURN false; END IF;
  IF public.has_role(_user_id, 'admin') THEN RETURN true; END IF;

  _first := split_part(_path, '/', 1);
  -- Non-uuid first segment (e.g. "quick-capture") => check second segment as user_id
  IF _first !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    _first := split_part(_path, '/', 2);
    IF _first !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
      RETURN false;
    END IF;
  END IF;

  BEGIN
    _uid := _first::uuid;
  EXCEPTION WHEN OTHERS THEN
    RETURN false;
  END;

  -- Owner upload (their own folder)
  IF _uid = _user_id THEN RETURN true; END IF;

  -- Patient access (segment is a patient_id)
  IF public.can_access_patient(_user_id, _uid) THEN RETURN true; END IF;

  -- Plan access (segment is a plan_id)
  IF public.can_access_plan_by_id(_user_id, _uid) THEN RETURN true; END IF;

  RETURN false;
END;
$$;

-- Drop legacy public policies on case-files objects (names vary; drop common ones safely).
DO $$
DECLARE p record;
BEGIN
  FOR p IN
    SELECT polname FROM pg_policy
    WHERE polrelid = 'storage.objects'::regclass
      AND polname ILIKE '%case-files%'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON storage.objects', p.polname);
  END LOOP;
END $$;

-- Authenticated SELECT gated by access helper
CREATE POLICY "case-files: authenticated read via access helper"
ON storage.objects FOR SELECT
TO authenticated
USING (
  bucket_id = 'case-files'
  AND public.can_access_storage_path(auth.uid(), name)
);

-- Authenticated INSERT — same gate (writers must have access to the target path)
CREATE POLICY "case-files: authenticated insert via access helper"
ON storage.objects FOR INSERT
TO authenticated
WITH CHECK (
  bucket_id = 'case-files'
  AND public.can_access_storage_path(auth.uid(), name)
);

-- Authenticated UPDATE — needed for upsert re-uploads
CREATE POLICY "case-files: authenticated update via access helper"
ON storage.objects FOR UPDATE
TO authenticated
USING (
  bucket_id = 'case-files'
  AND public.can_access_storage_path(auth.uid(), name)
)
WITH CHECK (
  bucket_id = 'case-files'
  AND public.can_access_storage_path(auth.uid(), name)
);

-- Authenticated DELETE — admin-only via helper
CREATE POLICY "case-files: authenticated delete via access helper"
ON storage.objects FOR DELETE
TO authenticated
USING (
  bucket_id = 'case-files'
  AND public.can_access_storage_path(auth.uid(), name)
);
