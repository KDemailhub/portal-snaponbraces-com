CREATE OR REPLACE FUNCTION public.message_platform_admins(_subject text, _body text)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE v_recipients uuid[]; v_name text;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;
  IF coalesce(btrim(_body), '') = '' THEN RAISE EXCEPTION 'Message is empty'; END IF;

  -- Resolve every platform admin server-side. The sender never reads the
  -- directory, so this needs no change to profiles.is_internal and grants
  -- no new visibility anywhere else.
  SELECT array_agg(DISTINCT r.user_id) INTO v_recipients
    FROM public.user_roles r
    JOIN public.profiles p ON p.user_id = r.user_id
   WHERE r.role::text = 'admin'
     AND r.user_id <> auth.uid()
     AND coalesce(p.email, '') NOT LIKE '%@inkd-test.local';

  IF v_recipients IS NULL OR array_length(v_recipients, 1) = 0 THEN
    RAISE EXCEPTION 'No administrator is reachable';
  END IF;

  SELECT coalesce(display_name, 'A user') INTO v_name FROM public.profiles WHERE user_id = auth.uid();

  INSERT INTO public.communications (case_id, sender_id, sender_name, content, message, type, subject, recipient_ids, related_type)
  VALUES (NULL, auth.uid(), v_name, btrim(_body), btrim(_body), 'external',
          coalesce(nullif(btrim(_subject), ''), 'Access request'),
          to_jsonb(v_recipients), 'direct');

  RETURN array_length(v_recipients, 1);
END;
$function$;

REVOKE ALL ON FUNCTION public.message_platform_admins(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.message_platform_admins(text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.reachable_admin_count()
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT count(DISTINCT r.user_id)::int
    FROM public.user_roles r
    JOIN public.profiles p ON p.user_id = r.user_id
   WHERE r.role::text = 'admin'
     AND auth.uid() IS NOT NULL
     AND r.user_id <> auth.uid()
     AND coalesce(p.email, '') NOT LIKE '%@inkd-test.local';
$function$;

REVOKE ALL ON FUNCTION public.reachable_admin_count() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reachable_admin_count() TO authenticated;