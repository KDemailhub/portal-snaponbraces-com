
DROP FUNCTION IF EXISTS public.can_use_tool(uuid, text);

CREATE FUNCTION public.can_use_tool(_user_id uuid, _tool_slug text)
RETURNS boolean
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _cat text;
BEGIN
  IF _user_id IS NULL OR _tool_slug IS NULL THEN RETURN false; END IF;
  IF public.has_role(_user_id, 'admin') THEN RETURN true; END IF;

  SELECT category INTO _cat FROM public.tools WHERE slug = _tool_slug LIMIT 1;

  IF EXISTS (SELECT 1 FROM public.tool_assignments
             WHERE tool_code = _tool_slug AND scope = 'user' AND scope_id = _user_id::text) THEN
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
    WHERE ta.tool_code = _tool_slug AND ta.scope = 'role'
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

DROP POLICY IF EXISTS "Users read assigned tools" ON public.tools;
CREATE POLICY "Users read assigned tools"
  ON public.tools FOR SELECT
  TO authenticated
  USING (
    is_active = true
    AND is_deleted = false
    AND (
      has_role(auth.uid(), 'admin')
      OR visibility = 'everyone'
      OR (visibility = 'roles' AND user_has_any_role(auth.uid(), allowed_roles))
      OR (visibility = 'users' AND auth.uid() = ANY (allowed_user_ids))
      OR public.can_use_tool(auth.uid(), slug)
    )
  );
