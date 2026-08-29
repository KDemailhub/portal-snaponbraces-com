/**
 * guest-remark.server — lets a holder of a plan/phase share link post a remark
 * without an account. Identity is NOT verified (no OTP); we record the name,
 * contact details, IP and coarse location supplied by the edge so staff can
 * judge provenance. Text only in this pass — no attachments.
 */
import { getRequest } from '@tanstack/react-start/server';
import { supabaseAdmin } from '@/integrations/supabase/client.server';
import { checkRateLimit, RateLimitError } from '@/lib/rate-limit.server';
import { isTokenLive, pinGate, hashIp } from '@/lib/get-shared-report.server';

export interface GuestRemarkInput {
  token: string;
  type: 'report' | 'phase';
  plan_id?: string | null;
  pin?: string | null;
  name: string;
  phone?: string | null;
  email?: string | null;
  remark_text: string;
  consent: boolean;
}

export function validateGuestRemark(data: unknown): GuestRemarkInput {
  const d = (data ?? {}) as Partial<GuestRemarkInput>;
  if (!d.token) throw new Error('Missing link.');
  const type = d.type === 'phase' ? 'phase' : 'report';
  const name = String(d.name || '').trim();
  const text = String(d.remark_text || '').trim();
  if (name.length < 2) throw new Error('Please enter your name.');
  if (text.length < 2) throw new Error('Please write your remark.');
  if (!d.consent) throw new Error('Please accept the notice before sending.');
  return {
    token: String(d.token),
    type,
    plan_id: d.plan_id ? String(d.plan_id) : null,
    pin: typeof d.pin === 'string' ? d.pin.trim().slice(0, 32) : null,
    name: name.slice(0, 120),
    phone: d.phone ? String(d.phone).trim().slice(0, 40) : null,
    email: d.email ? String(d.email).trim().slice(0, 160) : null,
    remark_text: text.slice(0, 4000),
    consent: true,
  };
}

function requestMeta() {
  const req = getRequest();
  const ip = req?.headers.get('cf-connecting-ip')
    || req?.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
    || 'unknown';
  const city = req?.headers.get('cf-ipcity') || req?.headers.get('x-vercel-ip-city') || null;
  const region = req?.headers.get('cf-region') || req?.headers.get('x-vercel-ip-country-region') || null;
  const country = req?.headers.get('cf-ipcountry') || req?.headers.get('x-vercel-ip-country') || null;
  const location = [city, region, country].filter(Boolean).join(', ') || null;
  return { ip, location };
}

/** Plain-text escape — guest text is rendered through the rich-text viewer. */
function escapeText(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\n/g, '<br />');
}

export async function handleSubmitGuestRemark(input: GuestRemarkInput) {
  const supabase = supabaseAdmin as any;
  const { ip, location } = requestMeta();
  const ipHash = await hashIp(ip);

  // Burst protection: a handful of posts per viewer per hour, whatever the cap.
  const rl = await checkRateLimit(supabaseAdmin, null, `guest-remark:${ipHash}`, 6, 3600);
  if (!rl.ok) throw new RateLimitError(rl);

  // The row that owns the share token governs remarks: a plan link reads the
  // plan's settings, a phase link reads the phase's own settings.
  let planId: string | null = null;
  let settings: { guest_remarks_enabled?: boolean | null; guest_remark_cap?: number | null } | null = null;

  if (input.type === 'report') {
    const { data: plan } = await supabase
      .from('treatment_plans')
      .select('id, share_token_pin_hash, share_token_revoked_at, share_token_expires_at, guest_remarks_enabled, guest_remark_cap')
      .eq('share_token', input.token)
      .maybeSingle();
    if (!plan || !isTokenLive(plan)) return { ok: false, error: 'This link is no longer active.' };
    const gate = await pinGate(plan, input.pin);
    if (gate) return gate;
    planId = plan.id;
    settings = plan;
  } else {
    const { data: phase } = await supabase
      .from('phases')
      .select('id, share_token_pin_hash, share_token_revoked_at, share_token_expires_at, guest_remarks_enabled, guest_remark_cap')
      .eq('share_token', input.token)
      .maybeSingle();
    if (!phase || !isTokenLive(phase)) return { ok: false, error: 'This link is no longer active.' };
    const gate = await pinGate(phase, input.pin);
    if (gate) return gate;
    if (!input.plan_id) return { ok: false, error: 'Choose a plan to comment on.' };
    const { data: plan } = await supabase
      .from('treatment_plans')
      .select('id')
      .eq('id', input.plan_id)
      .eq('phase_id', phase.id)
      .maybeSingle();
    if (!plan) return { ok: false, error: 'This link is no longer active.' };
    planId = plan.id;
    settings = phase;
  }

  if (!planId || !settings) return { ok: false, error: 'This link is no longer active.' };
  if (settings.guest_remarks_enabled !== true) {
    return { ok: false, error: 'Remarks are turned off for this link.' };
  }

  const cap: number | null = settings.guest_remark_cap === null || settings.guest_remark_cap === undefined
    ? null
    : Number(settings.guest_remark_cap);
  if (cap !== null) {
    if (cap <= 0) return { ok: false, error: 'Remarks are turned off for this link.' };
    // The cap is per share link, so count every guest remark posted through
    // this token — for a phase link that spans all plans under the phase.
    const { count } = await supabase
      .from('plan_remarks')
      .select('id', { count: 'exact', head: true })
      .eq('is_guest', true)
      .eq('share_token', input.token);
    if ((count ?? 0) >= cap) {
      return { ok: false, error: `This link has reached its limit of ${cap} remark${cap === 1 ? '' : 's'}.` };
    }
  }

  const { error } = await supabase.from('plan_remarks').insert({
    plan_id: planId,
    user_id: null,
    is_guest: true,
    remark_text: escapeText(input.remark_text),
    guest_name: input.name,
    guest_phone: input.phone,
    guest_email: input.email,
    guest_ip: ip,
    guest_location: location,
    share_token: input.token,
  });
  if (error) return { ok: false, error: 'Could not send your remark. Please try again.' };

  return { ok: true as const };
}

/**
 * Remaining allowance for a share link, used to render the public form.
 * `row` is the token owner — a treatment plan for /report links, a phase for
 * /phase links.
 */
export async function guestRemarkStatus(
  row: { id: string; guest_remarks_enabled?: boolean | null; guest_remark_cap?: number | null },
  shareToken: string,
) {
  const enabled = row.guest_remarks_enabled === true;
  const cap = row.guest_remark_cap === null || row.guest_remark_cap === undefined
    ? null
    : Number(row.guest_remark_cap);
  if (!enabled || cap === 0) return { enabled: false, cap, used: 0, remaining: 0 };
  const { count } = await (supabaseAdmin as any)
    .from('plan_remarks')
    .select('id', { count: 'exact', head: true })
    .eq('is_guest', true)
    .eq('share_token', shareToken);
  const used = count ?? 0;
  return { enabled: true, cap, used, remaining: cap === null ? null : Math.max(0, cap - used) };
}

