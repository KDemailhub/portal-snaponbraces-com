
ALTER TABLE public.patient_companion_records
  ADD COLUMN IF NOT EXISTS mime_type text,
  ADD COLUMN IF NOT EXISTS kind text;

UPDATE public.patient_companion_records
SET kind = CASE
  WHEN file_url ~* '\.(jpg|jpeg|png|gif|webp|heic|bmp|svg)(\?|$)' THEN 'image'
  WHEN file_url ~* '\.(mp4|mov|webm|m4v|avi)(\?|$)' THEN 'video'
  WHEN file_url ~* '\.(mp3|m4a|wav|ogg|aac|webm)(\?|$)' THEN 'audio'
  WHEN file_url ~* '\.(pdf)(\?|$)' THEN 'pdf'
  ELSE 'other'
END
WHERE kind IS NULL;

CREATE TABLE IF NOT EXISTS public.tool_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tool_code text NULL,
  category_code text NULL,
  scope text NOT NULL CHECK (scope IN ('role','user')),
  scope_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid NULL,
  CONSTRAINT tool_assignments_target_chk CHECK (
    (tool_code IS NOT NULL AND category_code IS NULL) OR
    (tool_code IS NULL AND category_code IS NOT NULL)
  )
);
CREATE UNIQUE INDEX IF NOT EXISTS tool_assignments_unique_tool
  ON public.tool_assignments(tool_code, scope, scope_id)
  WHERE tool_code IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS tool_assignments_unique_cat
  ON public.tool_assignments(category_code, scope, scope_id)
  WHERE category_code IS NOT NULL;
CREATE INDEX IF NOT EXISTS tool_assignments_scope_idx
  ON public.tool_assignments(scope, scope_id);

ALTER TABLE public.tool_assignments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "tool_assignments_read" ON public.tool_assignments;
CREATE POLICY "tool_assignments_read"
  ON public.tool_assignments FOR SELECT
  TO authenticated USING (true);

DROP POLICY IF EXISTS "tool_assignments_admin_write" ON public.tool_assignments;
CREATE POLICY "tool_assignments_admin_write"
  ON public.tool_assignments FOR ALL
  TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

CREATE OR REPLACE FUNCTION public.can_use_tool(_user_id uuid, _tool_code text)
RETURNS boolean
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _cat text;
BEGIN
  IF _user_id IS NULL OR _tool_code IS NULL THEN RETURN false; END IF;
  IF public.has_role(_user_id, 'admin') THEN RETURN true; END IF;

  SELECT category_code INTO _cat FROM public.tools WHERE code = _tool_code LIMIT 1;

  IF EXISTS (SELECT 1 FROM public.tool_assignments
             WHERE tool_code = _tool_code AND scope = 'user' AND scope_id = _user_id::text) THEN
    RETURN true;
  END IF;
  IF _cat IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.tool_assignments
    WHERE category_code = _cat AND scope = 'user' AND scope_id = _user_id::text) THEN
    RETURN true;
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.tool_assignments ta
    JOIN public.user_roles ur ON ur.user_id = _user_id AND ur.role = ta.scope_id
    WHERE ta.tool_code = _tool_code AND ta.scope = 'role'
  ) THEN
    RETURN true;
  END IF;
  IF _cat IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.tool_assignments ta
    JOIN public.user_roles ur ON ur.user_id = _user_id AND ur.role = ta.scope_id
    WHERE ta.category_code = _cat AND ta.scope = 'role'
  ) THEN
    RETURN true;
  END IF;

  RETURN false;
END;
$$;

REVOKE ALL ON FUNCTION public.can_use_tool(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.can_use_tool(uuid, text) TO authenticated;

CREATE INDEX IF NOT EXISTS patient_companion_records_patient_shared_idx
  ON public.patient_companion_records(patient_id, shared_at DESC);
CREATE INDEX IF NOT EXISTS assets_case_created_idx
  ON public.assets(case_id, created_at DESC);
CREATE INDEX IF NOT EXISTS communications_case_created_idx
  ON public.communications(case_id, created_at DESC);
