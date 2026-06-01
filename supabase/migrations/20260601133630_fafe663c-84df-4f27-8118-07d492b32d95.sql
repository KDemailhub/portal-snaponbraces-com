
-- ============================================================
-- Phase A: AI cost guardrails
-- - ai_usage: per-user / per-day token + cost ledger
-- - ai_cache: response cache for deterministic AI calls
-- - ai_usage_caps: configurable per-user (and global) daily caps
-- - record_ai_usage(): atomic upsert/increment + cap check RPC
-- ============================================================

-- 1. AI USAGE LEDGER ------------------------------------------------
CREATE TABLE public.ai_usage (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID,                       -- nullable for system/cron calls
  day DATE NOT NULL DEFAULT (now() AT TIME ZONE 'UTC')::date,
  function_name TEXT NOT NULL,
  model TEXT NOT NULL,
  input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  total_tokens INTEGER NOT NULL DEFAULT 0,
  cost_cents NUMERIC(12,4) NOT NULL DEFAULT 0,
  call_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX ai_usage_unique_bucket
  ON public.ai_usage (COALESCE(user_id, '00000000-0000-0000-0000-000000000000'::uuid), day, function_name, model);
CREATE INDEX ai_usage_day_idx ON public.ai_usage (day DESC);
CREATE INDEX ai_usage_user_day_idx ON public.ai_usage (user_id, day DESC);

GRANT SELECT ON public.ai_usage TO authenticated;
GRANT ALL ON public.ai_usage TO service_role;

ALTER TABLE public.ai_usage ENABLE ROW LEVEL SECURITY;

-- Users see their own usage; admins see all
CREATE POLICY "Users view own ai_usage"
ON public.ai_usage FOR SELECT TO authenticated
USING (user_id = auth.uid() OR public.has_role(auth.uid(), 'admin'));

-- 2. AI RESPONSE CACHE ---------------------------------------------
CREATE TABLE public.ai_cache (
  cache_key TEXT NOT NULL PRIMARY KEY,   -- sha256(model + prompt)
  model TEXT NOT NULL,
  response JSONB NOT NULL,
  tokens INTEGER NOT NULL DEFAULT 0,
  hit_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (now() + interval '7 days'),
  last_hit_at TIMESTAMPTZ
);

CREATE INDEX ai_cache_expires_idx ON public.ai_cache (expires_at);

GRANT ALL ON public.ai_cache TO service_role;
-- intentionally NO grant to anon/authenticated — cache is server-side only

ALTER TABLE public.ai_cache ENABLE ROW LEVEL SECURITY;
-- no policies = no client access; service role bypasses RLS

-- 3. CAP CONFIGURATION ---------------------------------------------
CREATE TABLE public.ai_usage_caps (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID UNIQUE,                          -- NULL row = global default
  daily_token_cap INTEGER NOT NULL DEFAULT 50000,
  daily_cost_cents_cap NUMERIC(12,2),           -- optional hard $ ceiling
  enabled BOOLEAN NOT NULL DEFAULT true,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX ai_usage_caps_global_singleton
  ON public.ai_usage_caps ((user_id IS NULL)) WHERE user_id IS NULL;

GRANT SELECT ON public.ai_usage_caps TO authenticated;
GRANT ALL ON public.ai_usage_caps TO service_role;

ALTER TABLE public.ai_usage_caps ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone authenticated can read caps"
ON public.ai_usage_caps FOR SELECT TO authenticated
USING (true);

CREATE POLICY "Only admins manage caps"
ON public.ai_usage_caps FOR ALL TO authenticated
USING (public.has_role(auth.uid(), 'admin'))
WITH CHECK (public.has_role(auth.uid(), 'admin'));

-- Seed default global cap (50k tokens/user/day)
INSERT INTO public.ai_usage_caps (user_id, daily_token_cap, notes)
VALUES (NULL, 50000, 'Default global per-user daily token cap. Phase A guardrail.')
ON CONFLICT DO NOTHING;

-- 4. ATOMIC USAGE RECORD + CAP CHECK -------------------------------
-- Returns: { allowed: bool, used_tokens: int, cap: int, reason: text }
CREATE OR REPLACE FUNCTION public.record_ai_usage(
  _user_id UUID,
  _function_name TEXT,
  _model TEXT,
  _input_tokens INTEGER,
  _output_tokens INTEGER,
  _cost_cents NUMERIC DEFAULT 0
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_total INTEGER := COALESCE(_input_tokens, 0) + COALESCE(_output_tokens, 0);
  v_day DATE := (now() AT TIME ZONE 'UTC')::date;
  v_used INTEGER;
  v_cap INTEGER;
BEGIN
  -- record the usage (always; we log even over-cap calls so the dashboard sees them)
  INSERT INTO public.ai_usage
    (user_id, day, function_name, model, input_tokens, output_tokens, total_tokens, cost_cents, call_count)
  VALUES
    (_user_id, v_day, _function_name, _model,
     COALESCE(_input_tokens,0), COALESCE(_output_tokens,0), v_total, COALESCE(_cost_cents,0), 1)
  ON CONFLICT (COALESCE(user_id, '00000000-0000-0000-0000-000000000000'::uuid), day, function_name, model)
  DO UPDATE SET
    input_tokens = ai_usage.input_tokens + EXCLUDED.input_tokens,
    output_tokens = ai_usage.output_tokens + EXCLUDED.output_tokens,
    total_tokens = ai_usage.total_tokens + EXCLUDED.total_tokens,
    cost_cents = ai_usage.cost_cents + EXCLUDED.cost_cents,
    call_count = ai_usage.call_count + 1,
    updated_at = now();

  -- compute today's total across all functions/models for this user
  SELECT COALESCE(SUM(total_tokens), 0) INTO v_used
  FROM public.ai_usage
  WHERE day = v_day
    AND ((_user_id IS NULL AND user_id IS NULL) OR user_id = _user_id);

  -- resolve cap: user-specific override else global
  SELECT daily_token_cap INTO v_cap
  FROM public.ai_usage_caps
  WHERE enabled = true AND (user_id = _user_id)
  LIMIT 1;
  IF v_cap IS NULL THEN
    SELECT daily_token_cap INTO v_cap
    FROM public.ai_usage_caps
    WHERE enabled = true AND user_id IS NULL
    LIMIT 1;
  END IF;

  RETURN jsonb_build_object(
    'allowed', (v_cap IS NULL OR v_used <= v_cap),
    'used_tokens', v_used,
    'cap', v_cap,
    'over_by', GREATEST(0, v_used - COALESCE(v_cap, v_used))
  );
END;
$$;

-- 5. PRE-CHECK (without recording) ---------------------------------
-- Used by edge functions to bail early before spending tokens
CREATE OR REPLACE FUNCTION public.check_ai_usage_cap(_user_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
DECLARE
  v_day DATE := (now() AT TIME ZONE 'UTC')::date;
  v_used INTEGER;
  v_cap INTEGER;
BEGIN
  SELECT COALESCE(SUM(total_tokens), 0) INTO v_used
  FROM public.ai_usage
  WHERE day = v_day
    AND ((_user_id IS NULL AND user_id IS NULL) OR user_id = _user_id);

  SELECT daily_token_cap INTO v_cap
  FROM public.ai_usage_caps
  WHERE enabled = true AND (user_id = _user_id)
  LIMIT 1;
  IF v_cap IS NULL THEN
    SELECT daily_token_cap INTO v_cap
    FROM public.ai_usage_caps
    WHERE enabled = true AND user_id IS NULL
    LIMIT 1;
  END IF;

  RETURN jsonb_build_object(
    'allowed', (v_cap IS NULL OR v_used < v_cap),
    'used_tokens', v_used,
    'cap', v_cap
  );
END;
$$;

-- 6. CACHE CLEANUP HELPER ------------------------------------------
CREATE OR REPLACE FUNCTION public.prune_ai_cache()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE v_deleted INTEGER;
BEGIN
  DELETE FROM public.ai_cache WHERE expires_at < now();
  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  RETURN v_deleted;
END;
$$;

-- 7. UPDATED_AT TRIGGERS -------------------------------------------
CREATE TRIGGER trg_ai_usage_caps_updated_at
BEFORE UPDATE ON public.ai_usage_caps
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
