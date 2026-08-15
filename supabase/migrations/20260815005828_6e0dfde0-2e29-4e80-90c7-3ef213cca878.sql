-- 1. Org resolution for finance RLS: recognise direct organisation memberships
CREATE OR REPLACE FUNCTION public.my_org_ids()
RETURNS SETOF uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT DISTINCT o FROM unnest(public.user_org_ids(auth.uid())) AS o WHERE o IS NOT NULL
$$;

-- 2. Manage authority for finance tables: org owner/admin alongside platform admin
CREATE OR REPLACE FUNCTION public.ledger_can_manage(_org uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT public.has_role(auth.uid(), 'admin')
      OR public.is_org_primary(_org)
      OR COALESCE(public.org_role_of(auth.uid(), _org), '') IN ('owner','admin')
$$;

-- 3. Narrow entity_users SELECT from "any authenticated user" to own-org + self + admin
DROP POLICY IF EXISTS "entity_users_read_authenticated" ON public.entity_users;

CREATE POLICY "entity_users_read_scoped"
ON public.entity_users
FOR SELECT
TO authenticated
USING (
  public.has_role(auth.uid(), 'admin')
  OR user_id = auth.uid()
  OR (org_id IS NOT NULL AND org_id = ANY (public.user_org_ids(auth.uid())))
  OR (entity_id IS NOT NULL AND entity_id = ANY (public.user_org_ids(auth.uid())))
  OR (entity_id IS NOT NULL AND EXISTS (
        SELECT 1 FROM public.settings_entities se
        WHERE se.id = public.entity_users.entity_id
          AND se.org_id = ANY (public.user_org_ids(auth.uid()))
     ))
);