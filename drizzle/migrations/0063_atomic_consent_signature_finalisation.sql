ALTER TABLE public.signed_consents ADD COLUMN IF NOT EXISTS consent_id uuid REFERENCES public.patient_consents(id), ADD COLUMN IF NOT EXISTS witness_name text;
CREATE UNIQUE INDEX IF NOT EXISTS signed_consents_one_per_draft ON public.signed_consents(consent_id) WHERE consent_id IS NOT NULL;
ALTER TABLE public.consent_otps ADD COLUMN IF NOT EXISTS created_by uuid, ADD COLUMN IF NOT EXISTS content_hash text, ADD COLUMN IF NOT EXISTS signer_name text;
CREATE OR REPLACE FUNCTION public.finalize_consent_signature(_payload jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $fn$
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
 IF NOT EXISTS(SELECT 1 FROM public.patients WHERE id=_patient AND is_deleted IS NOT TRUE) THEN RAISE EXCEPTION 'Project unavailable'; END IF;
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
 IF _cid IS NULL THEN
  INSERT INTO public.patient_consents(patient_id,template_id,generated_html,editable_html,author_id,status) VALUES(_patient,_tid,_html,_html,_uid,'draft') RETURNING id INTO _cid;
 END IF;
 INSERT INTO public.signed_consents(consent_id,patient_id,template_id,template_name,rendered_html,signature_image_url,signer_name,signed_by,signed_at,signed_ua,otp_method,otp_verified_at,signer_email,content_hash,signed_by_guardian,guardian_name,guardian_relationship,guardian_phone,guardian_id_proof,witness_name,tier)
 VALUES(_cid,_patient,_tid,_name,_html,_sig,_signer,_uid,_now,left(_payload->>'user_agent',240),_method,CASE WHEN _method='email' THEN _now END,CASE WHEN _method='email' THEN _otp.destination END,encode(extensions.digest(_html||E'\n--SIG--\n'||_sig||E'\n'||_signer||E'\n'||_now::text,'sha256'),'hex'),_guardian,nullif(btrim(_payload->>'guardian_name'),''),nullif(btrim(_payload->>'guardian_relationship'),''),nullif(btrim(_payload->>'guardian_phone'),''),nullif(btrim(_payload->>'guardian_id_proof'),''),CASE WHEN _method='none' THEN btrim(_payload->>'witness_name') END,1) RETURNING * INTO _row;
 IF _method='email' THEN UPDATE public.consent_otps SET used_at=_now WHERE id=_otp.id; END IF;
 UPDATE public.patient_consents SET status='signed',signed_at=_now,witness_name=_row.witness_name WHERE id=_cid;
 RETURN jsonb_build_object('id',_row.id,'consent_id',_cid,'replayed',false);
END $fn$;
REVOKE ALL ON FUNCTION public.finalize_consent_signature(jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.finalize_consent_signature(jsonb) TO authenticated;
GRANT SELECT ON public.signed_consents TO authenticated;
REVOKE INSERT,UPDATE,DELETE ON public.signed_consents FROM authenticated,anon;
GRANT ALL ON public.signed_consents,public.consent_otps TO service_role;
CREATE OR REPLACE FUNCTION public.guard_signed_patient_consent() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $fn$
BEGIN
 IF TG_OP='UPDATE' AND OLD.status='signed' AND NEW IS DISTINCT FROM OLD THEN RAISE EXCEPTION 'Signed consent is immutable'; END IF;
 IF NEW.status='signed' AND NOT EXISTS(SELECT 1 FROM public.signed_consents WHERE consent_id=NEW.id AND patient_id=NEW.patient_id) THEN RAISE EXCEPTION 'A persisted signature is required'; END IF;
 RETURN NEW;
END $fn$;
CREATE TRIGGER patient_consent_requires_signature BEFORE INSERT OR UPDATE ON public.patient_consents FOR EACH ROW EXECUTE FUNCTION public.guard_signed_patient_consent();
CREATE OR REPLACE FUNCTION public.verify_signed_consent(_id uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $fn$
 SELECT jsonb_build_object('id',s.id,'template_name',s.template_name,'signer_name',s.signer_name,'signed_at',s.signed_at,'content_hash',s.content_hash,'tier',s.tier,'otp_method',s.otp_method,'signed_by_guardian',s.signed_by_guardian,'guardian_relationship',s.guardian_relationship,'verified',true) FROM public.signed_consents s WHERE s.id=_id
$fn$;