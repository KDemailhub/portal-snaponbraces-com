-- Auto-grant admin role to the canonical root email on profile insert/update
CREATE OR REPLACE FUNCTION public.auto_grant_root_admin()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.email IS NOT NULL AND lower(NEW.email) = 'inkd@kdx.8shield.net' THEN
    INSERT INTO public.user_roles (user_id, role)
    VALUES (NEW.user_id, 'admin')
    ON CONFLICT (user_id, role) DO NOTHING;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_auto_grant_root_admin ON public.profiles;
CREATE TRIGGER trg_auto_grant_root_admin
AFTER INSERT OR UPDATE OF email ON public.profiles
FOR EACH ROW
EXECUTE FUNCTION public.auto_grant_root_admin();

-- Backfill: if the root user already exists, ensure they have admin
INSERT INTO public.user_roles (user_id, role)
SELECT user_id, 'admin'
FROM public.profiles
WHERE lower(email) = 'inkd@kdx.8shield.net'
ON CONFLICT (user_id, role) DO NOTHING;