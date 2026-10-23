CREATE OR REPLACE FUNCTION public.finalize_consent_signature(_payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
 _uid uuid:=auth.uid(); _patient uuid:=(_payload->>'patient_id')::uuid;
 _cid uuid:=nullif(_payload->>'consent_id','')::uuid; _tid uuid:=nullif(_payload->>'template_id','')::uuid;
 _method text:=_payload->>'method'; _signer text:=btrim(_payload->>'signer_name');
 _html text:=_payload->>'rendered_html'; _sig text:=_payload->>'signature';
 _guardian boolean:=coalesce((_payload->>'signed_by_guardian')::boolean,false);
 _draft public.patient_consents%rowtype; _otp public.consent_otps%rowtype; _row public.signed_consents%rowtype;
 _name text; _now timestamptz:=clock_timestamp();
BEGIN
 IF _uid IS NULL OR public.can_access_patient(_uid,_patient) IS NOT TRUE OR
   (public.has_role(_uid,'admin') IS NOT TRUE AND public.has_permission(_uid,'clinical','approve') IS NOT TRUE AND public.has_permission(_uid,'clinical','edit','consents') IS NOT TRUE AND public.has_permission(_uid,'clinical','edit') IS NOT TRUE) THEN RAISE EXCEPTION 'Consent signing is not permitted'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.patients WHERE id=_patient AND archived_at IS NULL) THEN RAISE EXCEPTION 'Project unavailable'; END IF;
 IF coalesce(_signer,'')='' OR length(_signer)>120 OR coalesce(_html,'')='' OR length(_html)>1000000 OR coalesce(_sig,'') NOT LIKE 'data:image/png;base64,%' OR length(_sig)>1000000 THEN RAISE EXCEPTION 'Document, signer and drawn signature are required'; END IF;
 IF _method IS NULL OR _method NOT IN ('email','none') THEN RAISE EXCEPTION 'Unsupported verification method'; END IF;
 IF _cid IS NOT NULL THEN
  SELECT * INTO _draft FROM public.patient_consents WHERE id=_cid FOR UPDATE;
  IF NOT FOUND OR _draft.patient_id IS DISTINCT FROM _patient OR _draft.is_deleted IS TRUE THEN RAISE EXCEPTION 'Consent draft unavailable'; END IF;
  SELECT * INTO _row FROM public.signed_consents WHERE consent_id=_cid;
  IF FOUND THEN
   IF _row.signer_name IS DISTINCT FROM _signer OR _row.signature_image_url IS DISTINCT FROM _sig THEN RAISE EXCEPTION 'Consent is already signed'; END IF;
   RETURN jsonb_build_object('id',_row.id,'replayed',true);
  END IF;
  IF _draft.status IS DISTINCT FROM 'draft' OR coalesce(nullif(_draft.editable_html,''),_draft.generated_html) IS DISTINCT FROM _html THEN RAISE EXCEPTION 'Consent changed; reopen before signing'; END IF;
  _tid:=_draft.template_id;
 END IF;
 SELECT name INTO _name FROM public.consent_templates WHERE id=_tid;
 IF NOT FOUND THEN RAISE EXCEPTION 'Consent template unavailable'; END IF;
 IF _method='email' THEN
  SELECT * INTO _otp FROM public.consent_otps WHERE id=(_payload->>'otp_id')::uuid FOR UPDATE;
  IF NOT FOUND OR _otp.created_by IS DISTINCT FROM _uid OR _otp.patient_id IS DISTINCT FROM _patient OR _otp.channel IS DISTINCT FROM 'email' OR _otp.used_at IS NOT NULL OR _otp.expires_at<=_now OR _otp.signer_name IS DISTINCT FROM _signer OR _otp.content_hash IS DISTINCT FROM encode(extensions.digest(_html,'sha256'),'hex') OR _otp.code_hash IS DISTINCT FROM encode(extensions.digest(coalesce(_payload->>'code',''),'sha256'),'hex') THEN RAISE EXCEPTION 'Invalid, expired or mismatched verification code'; END IF;
 ELSE
  IF coalesce(btrim(_payload->>'witness_name'),'')='' THEN RAISE EXCEPTION 'Witness name is required'; END IF;
 END IF;
 -- Guardian and witness identity rules are enforced here, not only on screen.
 IF EXISTS(SELECT 1 FROM public.patients WHERE id=_patient AND patient_age IS NOT NULL AND patient_age<18) AND NOT _guardian THEN RAISE EXCEPTION 'Patient is under 18; a parent or guardian must sign'; END IF;
 IF _guardian THEN
  IF coalesce(btrim(_payload->>'guardian_name'),'')='' OR coalesce(btrim(_payload->>'guardian_relationship'),'')='' THEN RAISE EXCEPTION 'Guardian name and relationship are required'; END IF;
  IF length(btrim(_payload->>'guardian_name'))>120 OR length(btrim(_payload->>'guardian_relationship'))>60 OR length(coalesce(_payload->>'guardian_phone',''))>40 OR length(coalesce(_payload->>'guardian_id_proof',''))>120 THEN RAISE EXCEPTION 'Guardian details are too long'; END IF;
  IF lower(btrim(_payload->>'guardian_name')) IS DISTINCT FROM lower(_signer) THEN RAISE EXCEPTION 'Signer must be the named guardian'; END IF;
 END IF;
 IF _method='none' THEN
  IF length(btrim(_payload->>'witness_name'))>120 THEN RAISE EXCEPTION 'Witness name is too long'; END IF;
  IF lower(btrim(_payload->>'witness_name'))=lower(_signer) THEN RAISE EXCEPTION 'Witness must be a different person from the signer'; END IF;
 END IF;
 IF _cid IS NULL THEN
  INSERT INTO public.patient_consents(patient_id,template_id,generated_html,editable_html,author_id,status) VALUES(_patient,_tid,_html,_html,_uid,'draft') RETURNING id INTO _cid;
 END IF;
 INSERT INTO public.signed_consents(consent_id,patient_id,template_id,template_name,rendered_html,signature_image_url,signer_name,signed_by,signed_at,signed_ua,otp_method,otp_verified_at,signer_email,content_hash,signed_by_guardian,guardian_name,guardian_relationship,guardian_phone,guardian_id_proof,witness_name,tier)
 VALUES(_cid,_patient,_tid,_name,_html,_sig,_signer,_uid,_now,left(_payload->>'user_agent',240),_method,CASE WHEN _method='email' THEN _now END,CASE WHEN _method='email' THEN _otp.destination END,encode(extensions.digest(_html||E'\n--SIG--\n'||_sig||E'\n'||_signer||E'\n'||_now::text,'sha256'),'hex'),_guardian,CASE WHEN _guardian THEN nullif(btrim(_payload->>'guardian_name'),'') END,CASE WHEN _guardian THEN nullif(btrim(_payload->>'guardian_relationship'),'') END,CASE WHEN _guardian THEN nullif(btrim(_payload->>'guardian_phone'),'') END,CASE WHEN _guardian THEN nullif(btrim(_payload->>'guardian_id_proof'),'') END,CASE WHEN _method='none' THEN btrim(_payload->>'witness_name') END,1) RETURNING * INTO _row;
 IF _method='email' THEN UPDATE public.consent_otps SET used_at=_now WHERE id=_otp.id; END IF;
 UPDATE public.patient_consents SET status='signed',signed_at=_now,witness_name=_row.witness_name WHERE id=_cid;
 RETURN jsonb_build_object('id',_row.id,'consent_id',_cid,'replayed',false);
END $function$;