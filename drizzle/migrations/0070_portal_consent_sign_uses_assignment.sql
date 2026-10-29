CREATE OR REPLACE FUNCTION public.patient_sign_own_consent(_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
 _uid uuid:=auth.uid(); _cid uuid:=nullif(_payload->>'consent_id','')::uuid;
 _signer text:=btrim(coalesce(_payload->>'signer_name',''));
 _sig text:=_payload->>'signature';
 _guardian boolean:=coalesce((_payload->>'signed_by_guardian')::boolean,false);
 _draft public.patient_consents%rowtype; _p public.patients%rowtype; _row public.signed_consents%rowtype;
 _html text; _name text; _now timestamptz:=clock_timestamp();
BEGIN
 IF _uid IS NULL OR _cid IS NULL THEN RAISE EXCEPTION 'Consent signing is not permitted'; END IF;
 SELECT * INTO _draft FROM public.patient_consents WHERE id=_cid FOR UPDATE;
 IF NOT FOUND OR _draft.is_deleted IS TRUE THEN RAISE EXCEPTION 'Consent unavailable'; END IF;
 SELECT * INTO _p FROM public.patients WHERE id=_draft.patient_id;
 -- Only the patient's own portal login (patient role + live patient assignment) may sign here.
 IF NOT FOUND OR _p.archived_at IS NOT NULL OR NOT public.has_role(_uid,'patient') OR NOT EXISTS (SELECT 1 FROM public.user_assignments ua WHERE ua.user_id=_uid AND ua.assignment_type='patient' AND ua.assignment_value=_p.id::text AND (ua.expires_at IS NULL OR ua.expires_at>now())) THEN RAISE EXCEPTION 'Consent signing is not permitted'; END IF;
 SELECT * INTO _row FROM public.signed_consents WHERE consent_id=_cid;
 IF FOUND THEN RETURN jsonb_build_object('id',_row.id,'replayed',true); END IF;
 IF _draft.status IS DISTINCT FROM 'draft' THEN RAISE EXCEPTION 'Consent is not awaiting signature'; END IF;
 _html:=coalesce(nullif(_draft.editable_html,''),_draft.generated_html);
 IF coalesce(_html,'')='' THEN RAISE EXCEPTION 'Consent has no content'; END IF;
 IF _signer='' OR length(_signer)>120 OR coalesce(_sig,'') NOT LIKE 'data:image/png;base64,%' OR length(_sig)>1000000 THEN RAISE EXCEPTION 'Name and drawn signature are required'; END IF;
 IF _p.patient_age IS NOT NULL AND _p.patient_age<18 AND NOT _guardian THEN RAISE EXCEPTION 'Patient is under 18; a parent or guardian must sign'; END IF;
 IF _guardian THEN
  IF coalesce(btrim(_payload->>'guardian_relationship'),'')='' OR length(btrim(_payload->>'guardian_relationship'))>60 THEN RAISE EXCEPTION 'Guardian relationship is required'; END IF;
 END IF;
 SELECT name INTO _name FROM public.consent_templates WHERE id=_draft.template_id;
 INSERT INTO public.signed_consents(consent_id,patient_id,template_id,template_name,rendered_html,signature_image_url,signer_name,signed_by,signed_at,signed_ua,otp_method,content_hash,signed_by_guardian,patient_is_minor,guardian_name,guardian_relationship,tier)
 VALUES(_cid,_p.id,_draft.template_id,coalesce(_name,'Consent'),_html,_sig,_signer,_uid,_now,left(_payload->>'user_agent',240),'portal',
  encode(extensions.digest(_html||E'\n--SIG--\n'||_sig||E'\n'||_signer||E'\n'||_now::text,'sha256'),'hex'),
  _guardian, coalesce(_p.patient_age<18,false), CASE WHEN _guardian THEN _signer END, CASE WHEN _guardian THEN btrim(_payload->>'guardian_relationship') END,1)
 RETURNING * INTO _row;
 UPDATE public.patient_consents SET status='signed',signed_at=_now WHERE id=_cid;
 RETURN jsonb_build_object('id',_row.id,'consent_id',_cid,'replayed',false);
END $$;
REVOKE ALL ON FUNCTION public.patient_sign_own_consent(jsonb) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.patient_sign_own_consent(jsonb) TO authenticated;