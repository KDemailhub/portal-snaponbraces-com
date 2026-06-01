/**
 * Shared Lovable AI Gateway helper — Phase A cost guardrails.
 *
 * Every edge function that calls Lovable AI MUST go through `callAiCached()`
 * (or `callAi()` when caching is unwanted) so we:
 *   1. Pick the right (cheap-by-default) model for the intent.
 *   2. Truncate oversized prompts before they hit the gateway.
 *   3. Check the per-user / per-day token cap BEFORE spending tokens.
 *   4. Re-use cached responses for deterministic prompts (7-day TTL).
 *   5. Record token usage + cost atomically against `ai_usage`.
 *
 * Usage:
 *   import { callAiCached, pickModel } from '../_shared/ai-gateway.ts';
 *   const { content, usage, cached, capped } = await callAiCached({
 *     adminClient, userId, functionName: 'ai-clinical-notes',
 *     intent: 'clinical', cacheable: false,
 *     messages: [{ role: 'system', ... }, { role: 'user', ... }],
 *   });
 */
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

const GATEWAY_URL = 'https://ai.gateway.lovable.dev/v1/chat/completions';
const MAX_INPUT_CHARS = 30_000; // truncate prompts above this

/** Intent → model mapping. Cheap by default; promote only where quality matters. */
export type AiIntent =
  | 'classify'        // intent classification, simple labels → cheapest
  | 'extract'         // structured extraction from short text
  | 'image'           // image tagging
  | 'voice'           // voice transcription post-processing
  | 'chat'            // general chat / agent
  | 'clinical'        // clinical SOAP notes — needs decent quality
  | 'parser'          // PDF / form parsing — needs best quality
  | 'kb_ingest'       // knowledge base ingestion — quality matters
  | 'kb_query';       // KB Q&A — balanced

const MODEL_BY_INTENT: Record<AiIntent, string> = {
  classify:  'google/gemini-2.5-flash-lite',
  extract:   'google/gemini-2.5-flash-lite',
  image:     'google/gemini-2.5-flash-lite',
  voice:     'google/gemini-2.5-flash',
  chat:      'google/gemini-2.5-flash',
  clinical:  'google/gemini-2.5-flash',
  parser:    'google/gemini-2.5-pro',
  kb_ingest: 'google/gemini-2.5-flash',
  kb_query:  'google/gemini-2.5-flash',
};

export function pickModel(intent: AiIntent, override?: string): string {
  return override || MODEL_BY_INTENT[intent];
}

/** Approximate cost per 1M tokens in cents — rough Lovable AI passthrough. */
const COST_CENTS_PER_M_TOKENS: Record<string, { in: number; out: number }> = {
  'google/gemini-2.5-flash-lite': { in: 7.5,  out: 30 },
  'google/gemini-2.5-flash':      { in: 30,   out: 250 },
  'google/gemini-2.5-pro':        { in: 125,  out: 1000 },
  'openai/gpt-5':                 { in: 125,  out: 1000 },
  'openai/gpt-5-mini':            { in: 25,   out: 200 },
  'openai/gpt-5-nano':            { in: 5,    out: 40 },
};

function estimateCostCents(model: string, inTok: number, outTok: number): number {
  const rate = COST_CENTS_PER_M_TOKENS[model];
  if (!rate) return 0;
  return ((inTok * rate.in) + (outTok * rate.out)) / 1_000_000;
}

/** Hash a string with SHA-256 → hex. */
async function sha256(input: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
}

export interface AiMessage { role: 'system' | 'user' | 'assistant'; content: string }
export interface AiCallParams {
  adminClient: SupabaseClient;
  userId: string | null;
  functionName: string;
  intent: AiIntent;
  modelOverride?: string;
  messages: AiMessage[];
  cacheable?: boolean;          // default false
  cacheTtlDays?: number;        // default 7
  responseFormat?: { type: 'json_object' };
  temperature?: number;
}

export interface AiCallResult {
  ok: boolean;
  content: string;
  cached: boolean;
  capped: boolean;              // true if request refused due to daily cap
  status: number;
  reason?: string;
  usage?: { input_tokens: number; output_tokens: number; total_tokens: number };
  model: string;
}

/** Truncate the longest user message if total chars exceed MAX_INPUT_CHARS. */
function truncateMessages(messages: AiMessage[]): AiMessage[] {
  const total = messages.reduce((s, m) => s + (m.content?.length || 0), 0);
  if (total <= MAX_INPUT_CHARS) return messages;
  const userIdx = messages.map((m, i) => ({ m, i })).filter(x => x.m.role === 'user').sort((a, b) => b.m.content.length - a.m.content.length)[0]?.i;
  if (userIdx === undefined) return messages;
  const excess = total - MAX_INPUT_CHARS;
  const original = messages[userIdx].content;
  const truncated = original.slice(0, Math.max(0, original.length - excess - 50)) + '\n…[truncated for cost control]';
  const next = messages.slice();
  next[userIdx] = { ...next[userIdx], content: truncated };
  return next;
}

export async function callAi(params: AiCallParams): Promise<AiCallResult> {
  return callAiCached({ ...params, cacheable: false });
}

export async function callAiCached(params: AiCallParams): Promise<AiCallResult> {
  const {
    adminClient, userId, functionName, intent, modelOverride,
    messages, cacheable = false, responseFormat, temperature,
  } = params;

  const model = pickModel(intent, modelOverride);
  const apiKey = Deno.env.get('LOVABLE_API_KEY');
  if (!apiKey) {
    return { ok: false, content: '', cached: false, capped: false, status: 500, reason: 'LOVABLE_API_KEY not configured', model };
  }

  // 1. Pre-check daily cap (fast bail-out before spending tokens).
  try {
    const { data: cap } = await adminClient.rpc('check_ai_usage_cap', { _user_id: userId });
    if (cap && (cap as { allowed: boolean }).allowed === false) {
      return {
        ok: false, content: '', cached: false, capped: true, status: 429,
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
      .select('response, tokens')
      .eq('cache_key', cacheKey)
      .gt('expires_at', new Date().toISOString())
      .maybeSingle();
    if (hit) {
      // bump hit_count async; ignore errors
      adminClient.from('ai_cache').update({
        hit_count: ((hit as { hit_count?: number }).hit_count ?? 0) + 1,
        last_hit_at: new Date().toISOString(),
      }).eq('cache_key', cacheKey).then(() => {});
      return {
        ok: true,
        content: (hit.response as { content?: string }).content ?? '',
        cached: true, capped: false, status: 200, model,
        usage: { input_tokens: 0, output_tokens: 0, total_tokens: 0 },
      };
    }
  }

  // 4. Call gateway.
  const body: Record<string, unknown> = { model, messages: safeMessages };
  if (responseFormat) body.response_format = responseFormat;
  if (typeof temperature === 'number') body.temperature = temperature;

  const res = await fetch(GATEWAY_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const text = await res.text().catch(() => res.statusText);
    return { ok: false, content: '', cached: false, capped: false, status: res.status, reason: text.slice(0, 300), model };
  }

  const json = await res.json();
  const content: string = json.choices?.[0]?.message?.content ?? '';
  const inTok: number = json.usage?.prompt_tokens ?? 0;
  const outTok: number = json.usage?.completion_tokens ?? 0;
  const totalTok = inTok + outTok;
  const costCents = estimateCostCents(model, inTok, outTok);

  // 5. Record usage (does NOT block return on failure).
  adminClient.rpc('record_ai_usage', {
    _user_id: userId,
    _function_name: functionName,
    _model: model,
    _input_tokens: inTok,
    _output_tokens: outTok,
    _cost_cents: costCents,
  }).then(({ error }: { error: unknown }) => {
    if (error) console.warn('[ai-gateway] record_ai_usage failed:', error);
  });

  // 6. Persist cache for deterministic calls.
  if (cacheable && cacheKey) {
    const ttlDays = params.cacheTtlDays ?? 7;
    const expiresAt = new Date(Date.now() + ttlDays * 24 * 60 * 60 * 1000).toISOString();
    adminClient.from('ai_cache').upsert({
      cache_key: cacheKey,
      model,
      response: { content },
      tokens: totalTok,
      expires_at: expiresAt,
    }).then(({ error }: { error: unknown }) => {
      if (error) console.warn('[ai-gateway] cache upsert failed:', error);
    });
  }

  return {
    ok: true, content, cached: false, capped: false, status: 200, model,
    usage: { input_tokens: inTok, output_tokens: outTok, total_tokens: totalTok },
  };
}

/** Standardised error response for capped/failed AI calls. */
export function aiErrorResponse(result: AiCallResult, corsHeaders: Record<string, string>): Response {
  const status = result.capped ? 429 : result.status >= 400 ? result.status : 502;
  return new Response(
    JSON.stringify({
      error: result.reason || 'AI call failed',
      capped: result.capped,
      cap_used: result.usage?.total_tokens,
    }),
    { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
  );
}

/**
 * Lightweight cap pre-check for functions that use custom payloads
 * (tools, vision, streaming) and can't use callAi() directly.
 * Returns null if allowed, or a 429 Response if capped.
 */
export async function preCheckCap(
  adminClient: SupabaseClient,
  userId: string | null,
  corsHeaders: Record<string, string>,
): Promise<Response | null> {
  try {
    const { data: cap } = await adminClient.rpc('check_ai_usage_cap', { _user_id: userId });
    const c = cap as { allowed?: boolean; used_tokens?: number; cap?: number } | null;
    if (c && c.allowed === false) {
      return new Response(
        JSON.stringify({
          error: `Daily AI token cap reached (${c.used_tokens}/${c.cap}). Try again tomorrow or contact an admin.`,
          capped: true,
        }),
        { status: 429, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
      );
    }
  } catch (e) {
    console.warn('[ai-gateway] preCheckCap failed (fail-open):', e);
  }
  return null;
}

/**
 * Record AI token usage from a gateway response.
 * Call this after a successful fetch to the Lovable AI Gateway with the parsed JSON.
 * Non-blocking; logs warnings on failure.
 */
export function recordUsage(
  adminClient: SupabaseClient,
  params: { userId: string | null; functionName: string; model: string; responseJson: { usage?: { prompt_tokens?: number; completion_tokens?: number } } },
): void {
  const inTok = params.responseJson?.usage?.prompt_tokens ?? 0;
  const outTok = params.responseJson?.usage?.completion_tokens ?? 0;
  const costCents = estimateCostCents(params.model, inTok, outTok);
  adminClient.rpc('record_ai_usage', {
    _user_id: params.userId,
    _function_name: params.functionName,
    _model: params.model,
    _input_tokens: inTok,
    _output_tokens: outTok,
    _cost_cents: costCents,
  }).then(({ error }: { error: unknown }) => {
    if (error) console.warn('[ai-gateway] record_ai_usage failed:', error);
  });
}

/** Picks a cheaper model for an intent — exported for direct fetch users. */
export { pickModel as pickModelForIntent };