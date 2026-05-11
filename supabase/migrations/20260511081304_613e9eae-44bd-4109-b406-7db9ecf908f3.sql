CREATE OR REPLACE FUNCTION public.tg_user_roles_emit_event()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM public.emit_event(
      'user.role_assigned',
      'user_role',
      NEW.id,
      NULL,
      jsonb_build_object('user_id', NEW.user_id, 'role', NEW.role::text, 'op', 'insert')
    );
  ELSIF TG_OP = 'UPDATE' AND NEW.role IS DISTINCT FROM OLD.role THEN
    PERFORM public.emit_event(
      'user.role_assigned',
      'user_role',
      NEW.id,
      NULL,
      jsonb_build_object('user_id', NEW.user_id, 'role', NEW.role::text, 'previous_role', OLD.role::text, 'op', 'update')
    );
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS user_roles_emit_event ON public.user_roles;
CREATE TRIGGER user_roles_emit_event
AFTER INSERT OR UPDATE ON public.user_roles
FOR EACH ROW
EXECUTE FUNCTION public.tg_user_roles_emit_event();