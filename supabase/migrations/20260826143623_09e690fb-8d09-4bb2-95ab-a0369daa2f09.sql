CREATE OR REPLACE FUNCTION public.can_use_tool(_user_id uuid, _tool_slug text)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _cat text;
  _active boolean;
BEGIN
  IF _user_id IS NULL OR _tool_slug IS NULL THEN RETURN false; END IF;
  IF public.has_role(_user_id, 'admin') THEN RETURN true; END IF;

  -- The library switch has to mean something: a tool that is off, or archived,
  -- is closed for every non-admin login regardless of assignments.
  SELECT (is_active IS TRUE AND is_deleted IS NOT TRUE), category
    INTO _active, _cat
    FROM public.tools WHERE slug = _tool_slug LIMIT 1;
  IF _active IS NOT TRUE THEN RETURN false; END IF;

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

  IF EXISTS (
    SELECT 1
      FROM public.tools t
      JOIN public.circle_resources cr
        ON cr.resource_type = 'tool' AND cr.resource_id = t.id
      JOIN public.circles c
        ON c.id = cr.circle_id AND c.is_deleted = false
     WHERE t.slug = _tool_slug
       AND t.is_deleted = false
       AND (t.org_id IS NULL OR t.org_id = c.org_id)
       AND public.circle_has_member(c.id, _user_id)
  ) THEN
    RETURN true;
  END IF;

  RETURN false;
END;
$function$;