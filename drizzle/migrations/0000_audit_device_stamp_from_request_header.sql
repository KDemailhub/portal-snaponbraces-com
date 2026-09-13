-- Device stamp for DATABASE-SIDE audit rows.
--
-- App-side writes (src/lib/audit.ts) already set device_session_id. The 17
-- functions that insert into audit_logs themselves cannot see the browser, so
-- their rows were blank. Rather than change 17 signatures, read the device id
-- from the request header PostgREST exposes inside the same transaction.
-- Never overrides a value the caller already supplied.
CREATE OR REPLACE FUNCTION public.audit_fill_device_session()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  hdr text;
BEGIN
  IF NEW.device_session_id IS NULL THEN
    BEGIN
      hdr := nullif(btrim(coalesce(
        current_setting('request.headers', true)::json ->> 'x-device-session', '')), '');
    EXCEPTION WHEN others THEN
      hdr := NULL;
    END;
    -- Non-secret opaque id only; ignore anything that is not a plain token.
    IF hdr IS NOT NULL AND hdr ~ '^[A-Za-z0-9._-]{8,64}$' THEN
      NEW.device_session_id := hdr;
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS audit_logs_fill_device_session ON public.audit_logs;
CREATE TRIGGER audit_logs_fill_device_session
  BEFORE INSERT ON public.audit_logs
  FOR EACH ROW EXECUTE FUNCTION public.audit_fill_device_session();