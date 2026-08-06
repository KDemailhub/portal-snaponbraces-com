-- 1. Remove the blanket anonymous read of invoices.
DROP POLICY IF EXISTS "Public can read invoices via share_token" ON public.invoices;

-- 2. Lock search_path on the email queue helpers.
ALTER FUNCTION public.enqueue_email(text, jsonb) SET search_path = public;
ALTER FUNCTION public.read_email_batch(text, integer, integer) SET search_path = public;
ALTER FUNCTION public.delete_email(text, bigint) SET search_path = public;
ALTER FUNCTION public.move_to_dlq(text, text, bigint, jsonb) SET search_path = public;

-- 3. Withdraw anonymous EXECUTE from trusted helpers that no public page needs.
DO $$
DECLARE
  fn record;
  keep text[] := ARRAY[
    'create_public_booking',
    'get_public_booking_slots',
    'get_patient_portal',
    'submit_patient_portal_action',
    'resolve_capture_token',
    'verify_signed_consent',
    'get_effective_tz',
    'is_share_token_valid'
  ];
BEGIN
  FOR fn IN
    SELECT p.oid::regprocedure AS sig
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.prosecdef
      AND NOT (p.proname = ANY(keep))
      AND has_function_privilege('anon', p.oid, 'EXECUTE')
  LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM anon', fn.sig);
  END LOOP;
END $$;