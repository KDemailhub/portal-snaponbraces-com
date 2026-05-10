CREATE OR REPLACE FUNCTION public.check_quick_capture_rate(_user_id uuid, _limit integer DEFAULT 20)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT _user_id IS NULL OR (
    SELECT count(*) FROM public.quick_captures
    WHERE user_id = _user_id AND created_at > now() - interval '60 seconds'
  ) < _limit;
$$;

REVOKE EXECUTE ON FUNCTION public.check_quick_capture_rate(uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.check_quick_capture_rate(uuid, integer) TO authenticated;

DROP POLICY IF EXISTS "Users manage own captures" ON public.quick_captures;

CREATE POLICY "Users read own captures" ON public.quick_captures
  FOR SELECT USING (user_id = auth.uid());

CREATE POLICY "Users insert own captures (rate-limited)" ON public.quick_captures
  FOR INSERT WITH CHECK (
    user_id = auth.uid()
    AND public.check_quick_capture_rate(auth.uid(), 20)
  );

CREATE POLICY "Users update own captures" ON public.quick_captures
  FOR UPDATE USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

CREATE POLICY "Users delete own captures" ON public.quick_captures
  FOR DELETE USING (user_id = auth.uid());