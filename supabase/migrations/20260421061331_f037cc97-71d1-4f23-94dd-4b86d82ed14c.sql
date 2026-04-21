-- Wire auto_grant_root_admin as AFTER INSERT trigger on profiles
DROP TRIGGER IF EXISTS trg_auto_grant_root_admin ON public.profiles;
CREATE TRIGGER trg_auto_grant_root_admin
AFTER INSERT ON public.profiles
FOR EACH ROW
EXECUTE FUNCTION public.auto_grant_root_admin();

-- Also fire on UPDATE in case email is set later
DROP TRIGGER IF EXISTS trg_auto_grant_root_admin_upd ON public.profiles;
CREATE TRIGGER trg_auto_grant_root_admin_upd
AFTER UPDATE OF email ON public.profiles
FOR EACH ROW
WHEN (NEW.email IS DISTINCT FROM OLD.email)
EXECUTE FUNCTION public.auto_grant_root_admin();

-- Backfill: if the row already exists, grant admin now
INSERT INTO public.user_roles (user_id, role)
SELECT user_id, 'admin' FROM public.profiles
WHERE lower(email) = 'inkd@kdx.8shield.net'
ON CONFLICT (user_id, role) DO NOTHING;