CREATE OR REPLACE FUNCTION public.is_share_token_valid(_revoked_at timestamptz, _expires_at timestamptz)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public'
AS $$
  SELECT _revoked_at IS NULL AND (_expires_at IS NULL OR _expires_at > now())
$$;