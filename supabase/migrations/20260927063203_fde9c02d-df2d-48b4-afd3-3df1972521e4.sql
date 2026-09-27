CREATE OR REPLACE FUNCTION public.verify_signed_consent(_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select jsonb_build_object(
    'id', s.id,
    'template_name', s.template_name,
    'signer_name', s.signer_name,
    'signed_at', s.signed_at,
    'content_hash', s.content_hash,
    'tier', s.tier,
    'signed_by_guardian', s.signed_by_guardian,
    'guardian_relationship', s.guardian_relationship,
    'verified', true
  )
  from public.signed_consents s
  where s.id = _id
$function$;