/**
 * Shared Lovable AI Gateway helper — Phase A cost guardrails.
 * Node/TanStack Start port of supabase/functions/_shared/ai-gateway.ts.
 */
import type { SupabaseClient } from '@supabase/supabase-js';

const GATEWAY_URL = 'https://ai.gateway.lovable.dev/v1/chat/completions';
const MAX_INPUT_CHARS = 30_000;

export type AiIntent =
  | 'classify'
  | 'extract'
  | 'image'
  | 'voice'
  | 'chat'
  | 'clinical'
  | 'parser'
  | 'kb_ingest'
  | 'kb_query';

const MODEL_BY_INTENT: Record<AiIntent, string> = {
  classify: 'google/gemini-2.5-flash-lite',
  extract: 'google/gemini-2.5-flash-lite',
  image: 'google/gemini-2.5-flash-lite',
  voice: 'google/gemini-2.5-flash',
  chat: 'google/gemini-2.5-flash',
  clinical: 'google/gemini-2.5-flash',
  parser: 'google/gemini-2.5-pro',
  kb_ingest: 'google/gemini-2.5-flash',
  kb_query: 'google/gemini-2.5-flash',
};

export function pickModel(intent: AiIntent, override?: string): string {
  return override || MODEL_BY_INTENT[intent];
}

const COST_CENTS_PER_M_TOKENS: Record<string, { in: number; out: number }> = {
  'google/gemini-2.5-flash-lite': { in: 7.5, out: 30 },
  'google/gemini-2.5-flash': { in: 30, out: 250 },
  'google/gemini-2.5-pro': { in: 125, out: 1000 },
  'openai/gpt-5': { in: 125, out: 1000 },
  'openai/gpt-5-mini': { in: 25, out: 200 },
  'openai/gpt-5-nano': { in: 5, out: 40 },
};

function estimateCostCents(model: string, inTok: number, outTok: number): number {
  const rate = COST_CENTS_PER_M_TOKENS[model];
  if (!rate) return 0;
  return (inTok * rate.in + outTok * rate.out) / 1_000_000;
}

async function sha256(input: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export interface AiMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}
export interface AiCallParams {
  adminClient: SupabaseClient;
  userId: string | null;
  functionName: string;
  intent: AiIntent;
  modelOverride?: string;
  messages: AiMessage[];
  cacheable?: boolean;
  cacheTtlDays?: number;
  responseFormat?: { type: 'json_object' };
  temperature?: number;
}

export interface AiCallResult {
  ok: boolean;
  content: string;
  cached: boolean;
  capped: boolean;
  status: number;
  reason?: string;
  usage?: { input_tokens: number; output_tokens: number; total_tokens: number };
  model: string;
}

function truncateMessages(messages: AiMessage[]): AiMessage[] {
  const total = messages.reduce((s, m) => s + (m.content?.length || 0), 0);
  if (total <= MAX_INPUT_CHARS) return messages;
  const userIdx = messages
    .map((m, i) => ({ m, i }))
    .filter((x) => x.m.role === 'user')
    .sort((a, b) => b.m.content.length - a.m.content.length)[0]?.i;
  if (userIdx === undefined) return messages;
  const excess = total - MAX_INPUT_CHARS;
  const original = messages[userIdx].content;
  const truncated =
    original.slice(0, Math.max(0, original.length - excess - 50)) + '\n…[truncated for cost control]';
  const next = messages.slice();
  next[userIdx] = { ...next[userIdx], content: truncated };
  return next;
}

export async function callAi(params: AiCallParams): Promise<AiCallResult> {
  return callAiCached({ ...params, cacheable: false });
}

export async function callAiCached(params: AiCallParams): Promise<AiCallResult> {
  const {
    adminClient,
    userId,
    functionName,
    intent,
    modelOverride,
    messages,
    cacheable = false,
    responseFormat,
    temperature,
  } = params;

  const model = pickModel(intent, modelOverride);
  const apiKey = process.env['LOVABLE_API_KEY'];
  if (!apiKey) {
    return { ok: false, content: '', cached: false, capped: false, status: 500, reason: 'LOVABLE_API_KEY not configured', model };
  }

  // 1. Pre-check daily cap.
  try {
    const { data: cap } = await adminClient.rpc('check_ai_usage_cap', { _user_id: userId });
    if (cap && (cap as { allowed: boolean }).allowed === false) {
      return {
        ok: false,
        content: '',
        cached: false,
        capped: true,
        status: 429,
        reason: `Daily AI token cap reached (${(cap as { used_tokens: number }).used_tokens}/${(cap as { cap: number }).cap}). Try again tomorrow or contact an admin.`,
        model,
      };
    }
  } catch (e) {
    console.warn('[ai-gateway] cap pre-check failed (fail-open):', e);
  }

  // 2. Truncate oversized prompts.
  const safeMessages = truncateMessages(messages);

  // 3. Cache lookup for deterministic intents.
  let cacheKey: string | null = null;
  if (cacheable) {
    cacheKey = await sha256(JSON.stringify({ model, messages: safeMessages, responseFormat }));
    const { data: hit } = await adminClient
      .from('ai_cache')
      .select('response, tokens, hit_count')
      .eq('cache_key', cacheKey)
      .gt('expires_at', new Date().toISOString())
      .maybeSingle();
    if (hit) {
      await adminClient
        .from('ai_cache')
        .update({
          hit_count: ((hit as { hit_count?: number }).hit_count ?? 0) + 1,
          last_hit_at: new Date().toISOString(),
        })
        .eq('cache_key', cacheKey);
      return {
        ok: true,
        content: (hit.response as { content?: string })?.content ?? '',
        cached: true,
        capped: false,
        status: 200,
        model,
        usage: { input_tokens: 0, output_tokens: 0, total_tokens: 0 },
      };
    }
  }

  // 4. Call gateway.
  const body: Record<string, unknown> = { model, messages: safeMessages };
  if (responseFormat) body['response_format'] = responseFormat;
  if (typeof temperature === 'number') body['temperature'] = temperature;

  const res = await fetch(GATEWAY_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const text = await res.text().catch(() => res.statusText);
    return { ok: false, content: '', cached: false, capped: false, status: res.status, reason: text.slice(0, 300), model };
  }

  const json = (await res.json()) as {
    choices?: { message?: { content?: string } }[];
    usage?: { prompt_tokens?: number; completion_tokens?: number };
  };
  const content: string = json.choices?.[0]?.message?.content ?? '';
  const inTok: number = json.usage?.prompt_tokens ?? 0;
  const outTok: number = json.usage?.completion_tokens ?? 0;
  const totalTok = inTok + outTok;
  const costCents = estimateCostCents(model, inTok, outTok);

  // 5. Record usage (awaited in the Worker runtime — no floating promises after response).
  try {
    const { error } = await adminClient.rpc('record_ai_usage', {
      _user_id: userId,
      _function_name: functionName,
      _model: model,
      _input_tokens: inTok,
      _output_tokens: outTok,
      _cost_cents: costCents,
    });
    if (error) console.warn('[ai-gateway] record_ai_usage failed:', error);
  } catch (e) {
    console.warn('[ai-gateway] record_ai_usage failed:', e);
  }

  // 6. Persist cache for deterministic calls.
  if (cacheable && cacheKey) {
    const ttlDays = params.cacheTtlDays ?? 7;
    const expiresAt = new Date(Date.now() + ttlDays * 24 * 60 * 60 * 1000).toISOString();
    try {
      const { error } = await adminClient.from('ai_cache').upsert({
        cache_key: cacheKey,
        model,
        response: { content },
        tokens: totalTok,
        expires_at: expiresAt,
      });
      if (error) console.warn('[ai-gateway] cache upsert failed:', error);
    } catch (e) {
      console.warn('[ai-gateway] cache upsert failed:', e);
    }
  }

  return {
    ok: true,
    content,
    cached: false,
    capped: false,
    status: 200,
    model,
    usage: { input_tokens: inTok, output_tokens: outTok, total_tokens: totalTok },
  };
}

/** Error type carrying an HTTP-ish status for capped/failed AI calls. */
export class AiGatewayError extends Error {
  status: number;
  capped: boolean;
  constructor(result: AiCallResult) {
    super(result.reason || 'AI call failed');
    this.status = result.capped ? 429 : result.status >= 400 ? result.status : 502;
    this.capped = result.capped;
  }
}

/**
 * Lightweight cap pre-check for handlers that use custom payloads.
 * Throws AiGatewayError(429) when the daily cap is reached; resolves otherwise.
 */
export async function preCheckCapOrThrow(adminClient: SupabaseClient, userId: string | null): Promise<void> {
  try {
    const { data: cap } = await adminClient.rpc('check_ai_usage_cap', { _user_id: userId });
    const c = cap as { allowed?: boolean; used_tokens?: number; cap?: number } | null;
    if (c && c.allowed === false) {
      throw new AiGatewayError({
        ok: false,
        content: '',
        cached: false,
        capped: true,
        status: 429,
        reason: `Daily AI token cap reached (${c.used_tokens}/${c.cap}). Try again tomorrow or contact an admin.`,
        model: '',
      });
    }
  } catch (e) {
    if (e instanceof AiGatewayError) throw e;
    console.warn('[ai-gateway] preCheckCap failed (fail-open):', e);
  }
}

/** Record AI token usage from a raw gateway response JSON. */
export async function recordUsage(
  adminClient: SupabaseClient,
  params: {
    userId: string | null;
    functionName: string;
    model: string;
    responseJson: { usage?: { prompt_tokens?: number; completion_tokens?: number } };
  },
): Promise<void> {
  const inTok = params.responseJson?.usage?.prompt_tokens ?? 0;
  const outTok = params.responseJson?.usage?.completion_tokens ?? 0;
  const costCents = estimateCostCents(params.model, inTok, outTok);
  try {
    const { error } = await adminClient.rpc('record_ai_usage', {
      _user_id: params.userId,
      _function_name: params.functionName,
      _model: params.model,
      _input_tokens: inTok,
      _output_tokens: outTok,
      _cost_cents: costCents,
    });
    if (error) console.warn('[ai-gateway] record_ai_usage failed:', error);
  } catch (e) {
    console.warn('[ai-gateway] record_ai_usage failed:', e);
  }
}