CREATE OR REPLACE FUNCTION public.claim_pending_events(_limit integer DEFAULT 50)
RETURNS SETOF public.domain_events
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  RETURN QUERY
  WITH due AS (
    SELECT id FROM public.domain_events
    WHERE status IN ('pending','failed')
      AND (next_attempt_at IS NULL OR next_attempt_at <= now())
    ORDER BY occurred_at ASC
    LIMIT _limit
    FOR UPDATE SKIP LOCKED
  )
  UPDATE public.domain_events e
  SET status = 'processing'
  FROM due
  WHERE e.id = due.id
  RETURNING e.*;
END;
$$;
