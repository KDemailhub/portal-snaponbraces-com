CREATE OR REPLACE FUNCTION public.ledger_can_see(_org uuid, _party uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT public.ledger_is_internal()
      OR (_org IS NOT NULL
          AND COALESCE(public.org_role_of(auth.uid(), _org), '') IN ('owner','admin','manager'))
      OR (_party IS NOT NULL AND _party IN (SELECT public.my_entity_ids()));
$$;