-- Generic rate-limit table and RPC for edge functions
CREATE TABLE IF NOT EXISTS public.edge_rate_limit_hits (
  id BIGSERIAL PRIMARY KEY,
  user_id UUID,
  bucket TEXT NOT NULL,
  hit_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_edge_rate_limit_hits_lookup
  ON public.edge_rate_limit_hits (bucket, user_id, hit_at DESC);

-- Auto-prune anything older than 1 hour on each insert (cheap; small table).
ALTER TABLE public.edge_rate_limit_hits ENABLE ROW LEVEL SECURITY;

-- Only service-role / SECURITY DEFINER funcs touch this table.
CREATE POLICY "no client access" ON public.edge_rate_limit_hits
  FOR ALL TO authenticated, anon USING (false) WITH CHECK (false);

CREATE OR REPLACE FUNCTION public.check_edge_rate_limit(
  _user_id UUID,
  _bucket TEXT,
  _limit INTEGER DEFAULT 10,
  _window_seconds INTEGER DEFAULT 60
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _count INTEGER;
BEGIN
  -- Best-effort prune
  DELETE FROM public.edge_rate_limit_hits
   WHERE hit_at < now() - interval '1 hour';

  SELECT count(*) INTO _count
    FROM public.edge_rate_limit_hits
   WHERE bucket = _bucket
     AND (_user_id IS NULL OR user_id = _user_id)
     AND hit_at > now() - (_window_seconds || ' seconds')::interval;

  IF _count >= _limit THEN
    RETURN jsonb_build_object('ok', false, 'count', _count, 'limit', _limit, 'window_seconds', _window_seconds);
  END IF;

  INSERT INTO public.edge_rate_limit_hits (user_id, bucket) VALUES (_user_id, _bucket);
  RETURN jsonb_build_object('ok', true, 'count', _count + 1, 'limit', _limit, 'window_seconds', _window_seconds);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.check_edge_rate_limit(UUID, TEXT, INTEGER, INTEGER) FROM PUBLIC, anon, authenticated;
-- Edge functions call with service-role key, so service_role keeps EXECUTE by default.