ALTER TABLE public.booking_links ADD COLUMN parent_companion_token_hash text;
COMMENT ON COLUMN public.booking_links.parent_companion_token_hash IS 'SHA256 of the companion token at mint time; NULL legacy companion links fail closed and must be reissued from an active portal. No backfill.';

CREATE OR REPLACE FUNCTION public.companion_access(_token text, _pin text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO public, extensions AS $$
DECLARE p public.patients; clean_pin text;
BEGIN
  SELECT * INTO p FROM public.patients WHERE share_token = _token;
  IF p.id IS NULL THEN RETURN jsonb_build_object('error','not_found'); END IF;
  IF p.archived_at IS NOT NULL OR p.share_token_revoked_at IS NOT NULL THEN RETURN jsonb_build_object('error','revoked'); END IF;
  IF p.share_token_expires_at IS NOT NULL AND p.share_token_expires_at <= now() THEN RETURN jsonb_build_object('error','expired'); END IF;
  IF p.share_token_pin_hash IS NOT NULL THEN
    clean_pin := btrim(coalesce(_pin,''));
    IF clean_pin = '' THEN RETURN jsonb_build_object('error','pin_required'); END IF;
    IF public.hash_portal_pin(p.id,clean_pin) IS DISTINCT FROM p.share_token_pin_hash THEN RETURN jsonb_build_object('error','bad_pin'); END IF;
  END IF;
  RETURN jsonb_build_object('patient_id',p.id);
END $$;
REVOKE ALL ON FUNCTION public.companion_access(text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.companion_access(text,text) TO service_role;

CREATE OR REPLACE FUNCTION public.companion_booking_access(_patient_id uuid, _parent_hash text, _pin text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO public, extensions AS $$
DECLARE p public.patients; result jsonb;
BEGIN
  IF _patient_id IS NULL OR _parent_hash IS NULL THEN RETURN jsonb_build_object('error','revoked'); END IF;
  SELECT * INTO p FROM public.patients WHERE id=_patient_id;
  IF p.id IS NULL OR p.share_token IS NULL OR encode(extensions.digest(p.share_token,'sha256'),'hex') IS DISTINCT FROM _parent_hash THEN RETURN jsonb_build_object('error','revoked'); END IF;
  result := public.companion_access(p.share_token,_pin);
  IF result ? 'error' THEN RETURN result; END IF;
  IF p.share_token_allow_self_booking IS NOT TRUE THEN RETURN jsonb_build_object('error','self_booking_disabled'); END IF;
  RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.companion_booking_access(uuid,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.companion_booking_access(uuid,text,text) TO service_role;

DO $migration$
DECLARE fn regprocedure; definition text; guarded text; start_at int; end_at int; access_call text;
BEGIN
  FOREACH fn IN ARRAY ARRAY['public.get_patient_portal(uuid,text)'::regprocedure,'public.get_patient_portal_extras(text,text)'::regprocedure,'public.submit_patient_portal_action(uuid,text,jsonb)'::regprocedure] LOOP
    definition := pg_get_functiondef(fn);
    start_at := strpos(definition,'  SELECT id, share_token_revoked_at');
    IF fn = 'public.submit_patient_portal_action(uuid,text,jsonb)'::regprocedure THEN
      end_at := strpos(definition,'  INSERT INTO public.patient_portal_actions');
      access_call := 'public.companion_access(_token::text, _payload->>''_companion_pin'')';
      guarded := '  DECLARE access_result jsonb; BEGIN' || chr(10) || '    access_result := ' || access_call || ';' || chr(10) || '    IF access_result ? ''error'' THEN RETURN access_result; END IF;' || chr(10) || '    p_id := (access_result->>''patient_id'')::uuid;' || chr(10) || '  END;' || chr(10) || '  _payload := coalesce(_payload,''{}''::jsonb) - ''_companion_pin'';' || chr(10) || '  SELECT patient_name,user_id INTO p_name,p_user FROM public.patients WHERE id=p_id;' || chr(10);
    ELSE
      IF fn = 'public.get_patient_portal(uuid,text)'::regprocedure THEN
        end_at := strpos(definition,'  SELECT jsonb_build_object(');
        guarded := '  SELECT share_token_allow_self_booking,companion_sections INTO allow_self_book,sections FROM public.patients WHERE id=p_id;' || chr(10);
      ELSE
        end_at := strpos(definition,'  -- Both sections default OFF');
        guarded := '  SELECT companion_sections INTO sections FROM public.patients WHERE id=p_id;' || chr(10);
      END IF;
      guarded := '  DECLARE access_result jsonb; BEGIN' || chr(10) || '    access_result := public.companion_access(_token::text,_pin);' || chr(10) || '    IF access_result ? ''error'' THEN RETURN access_result; END IF;' || chr(10) || '    p_id := (access_result->>''patient_id'')::uuid;' || chr(10) || '  END;' || chr(10) || guarded;
    END IF;
    IF start_at=0 OR end_at<=start_at THEN RAISE EXCEPTION 'Unexpected live function shape: %',fn; END IF;
    definition := substring(definition FROM 1 FOR start_at-1) || guarded || substring(definition FROM end_at);
    EXECUTE definition;
    IF strpos(pg_get_functiondef(fn),'companion_access(')=0 THEN RAISE EXCEPTION 'Missing guard: %',fn; END IF;
  END LOOP;
END $migration$;