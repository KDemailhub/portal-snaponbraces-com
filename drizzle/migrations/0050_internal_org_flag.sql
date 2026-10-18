ALTER TABLE public.organisations ADD COLUMN IF NOT EXISTS is_internal boolean NOT NULL DEFAULT false;
COMMENT ON COLUMN public.organisations.is_internal IS 'The platform operator''s own organisation. Every other organisation, whatever its kind, is an outside client.';
UPDATE public.organisations SET is_internal = true WHERE id = '41b8ea9c-22b5-4a26-a117-715f79726caa';

CREATE OR REPLACE FUNCTION public.is_client_org_member(_user uuid)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.entity_users eu JOIN public.organisations o ON o.id = eu.org_id
    WHERE eu.user_id = _user AND eu.removed_at IS NULL AND o.archived_at IS NULL AND o.is_internal IS NOT TRUE)
$function$;

CREATE OR REPLACE FUNCTION public.guard_internal_role_for_clients()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE _internal text[] := ARRAY['admin','coordinator','designer','production','dispatch','accounts','sales','customer_agent'];
BEGIN
  IF TG_TABLE_NAME = 'user_roles' THEN
    IF NEW.role::text = ANY(_internal) AND EXISTS (
      SELECT 1 FROM public.entity_users eu JOIN public.organisations o ON o.id = eu.org_id
      WHERE eu.user_id = NEW.user_id AND eu.removed_at IS NULL AND o.archived_at IS NULL AND o.is_internal IS NOT TRUE) THEN
      RAISE EXCEPTION 'The % role is for your internal team. This person belongs to a client organisation — give them Clinic or Doctor instead.', NEW.role;
    END IF;
  ELSE
    IF NEW.removed_at IS NULL AND NEW.org_id IS NOT NULL
       AND EXISTS (SELECT 1 FROM public.organisations o WHERE o.id = NEW.org_id AND o.is_internal IS NOT TRUE)
       AND EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = NEW.user_id AND ur.role::text = ANY(_internal)) THEN
      RAISE EXCEPTION 'This person holds an internal team role, so they cannot be added to a client organisation.';
    END IF;
  END IF;
  RETURN NEW;
END $function$;