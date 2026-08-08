/**
 * booking-link-resolve — public (verify_jwt=false). Token-gated.
 * POST { token, pin?, range_start?, range_end? } -> { provider, slots[], settings, valid }
 */
// deno-lint-ignore-file no-explicit-any
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

async function sha256(s: string) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2,'0')).join('');
}
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), {
  status: s, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
});

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  try {
    const body = await req.json().catch(() => ({}));
    const { token, pin, range_start, range_end } = body || {};
    if (!token || typeof token !== 'string') return json({ error: 'Missing token' }, 400);

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);
    const token_hash = await sha256(token);
    const { data: link } = await admin.from('booking_links')
      .select('id, provider_user_id, scope, patient_id, pin_hash, expires_at, max_uses, used_count, revoked_at, purpose')
      .eq('token_hash', token_hash).maybeSingle();
    if (!link) return json({ error: 'Invalid link' }, 404);
    if (link.revoked_at) return json({ error: 'Link revoked' }, 410);
    if (new Date(link.expires_at).getTime() < Date.now()) return json({ error: 'Link expired' }, 410);
    if (link.used_count >= link.max_uses) return json({ error: 'Link exhausted' }, 410);

    if (link.pin_hash) {
      if (!pin) return json({ pin_required: true }, 200);
      const ph = await sha256(String(pin));
      if (ph !== link.pin_hash) return json({ error: 'Invalid PIN' }, 401);
    }

    // Provider info
    const { data: provider } = await admin.from('profiles')
      .select('user_id, full_name, email').eq('user_id', link.provider_user_id).maybeSingle();

    // Settings — provider override merged on top of global singleton
    const { data: globalSettings } = await admin.from('booking_link_settings').select('*').eq('id', true).maybeSingle();
    const { data: providerSettings } = await admin.from('provider_booking_settings')
      .select('*').eq('user_id', link.provider_user_id).maybeSingle();
    // Look up provider profile timezone as the middle fallback.
    const { data: providerProfile } = await admin.from('profiles')
      .select('timezone').eq('user_id', link.provider_user_id).maybeSingle();
    const settings: any = { ...(globalSettings || {}), ...(providerSettings || {}) };
    const slot_minutes = settings?.slot_minutes ?? 30;
    const day_start = settings?.day_start_minute ?? 540;
    const day_end = settings?.day_end_minute ?? 1080;
    const lead = settings?.lead_time_minutes ?? 60;
    const horizon = settings?.horizon_days ?? 21;
    const weekdays: number[] = settings?.weekdays ?? [1,2,3,4,5,6];
    // Resolution order: provider_booking_settings.timezone -> provider profile -> global -> default.
    const timezone: string =
      (providerSettings as any)?.timezone
      || (providerProfile as any)?.timezone
      || (globalSettings as any)?.timezone
      || 'Asia/Kolkata';

    // Compute weekday (1=Mon..7=Sun) and minute-of-day in the clinic's local
    // timezone, not in the edge-runtime's UTC clock. Without this the slot
    // window (e.g. 09:00–18:00 local) gets compared against UTC hours and the
    // morning half disappears for any clinic east of UTC.
    const tzParts = (d: Date) => {
      const f = new Intl.DateTimeFormat('en-GB', {
        timeZone: timezone, hour12: false,
        weekday: 'short', hour: '2-digit', minute: '2-digit',
      }).formatToParts(d);
      const get = (t: string) => f.find(p => p.type === t)?.value || '';
      const wd = get('weekday'); // Mon, Tue, …
      const map: Record<string, number> = { Mon:1, Tue:2, Wed:3, Thu:4, Fri:5, Sat:6, Sun:7 };
      const h = parseInt(get('hour') || '0', 10);
      const m = parseInt(get('minute') || '0', 10);
      return { dow: map[wd] || 1, minOfDay: h * 60 + m };
    };

    // Convert a clinic-local "YYYY-MM-DD HH:MM" pair to a real UTC instant
    // using the configured timezone. Without this, existing appointments
    // stored as plain "09:00" would be misinterpreted as UTC and silently
    // fail to block the corresponding local-time slots.
    const tzOffsetMin = (d: Date): number => {
      const part = new Intl.DateTimeFormat('en-US', {
        timeZone: timezone, timeZoneName: 'shortOffset',
      }).formatToParts(d).find(p => p.type === 'timeZoneName')?.value || 'GMT+0';
      const m = part.match(/GMT([+-])(\d{1,2})(?::(\d{2}))?/);
      if (!m) return 0;
      return (m[1] === '+' ? 1 : -1) * (parseInt(m[2], 10) * 60 + parseInt(m[3] || '0', 10));
    };
    const localApptToUtc = (dateStr: string, timeStr: string): number => {
      const [y, mo, d] = dateStr.split('-').map(Number);
      const [hh, mm] = (timeStr || '00:00').split(':').map(Number);
      const guess = Date.UTC(y, (mo || 1) - 1, d || 1, hh || 0, mm || 0);
      return guess - tzOffsetMin(new Date(guess)) * 60_000;
    };

    const startTs = range_start ? new Date(range_start) : new Date(Date.now() + lead * 60_000);
    const endTs = range_end ? new Date(range_end) : new Date(Date.now() + horizon * 86_400_000);

    // Compute date bounds in the clinic's local timezone so an IST-evening
    // request doesn't silently drop today's existing appointments (a UTC
    // .toISOString().slice(0,10) would shift the date backward).
    const localDateStr = (d: Date): string => {
      const f = new Intl.DateTimeFormat('en-CA', {
        timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit',
      }).formatToParts(d);
      const get = (t: string) => f.find(p => p.type === t)?.value || '';
      return `${get('year')}-${get('month')}-${get('day')}`;
    };

    // Existing busy windows
    const { data: appts } = await admin.from('appointments')
      .select('appointment_date, start_time, duration_minutes, status')
      .eq('provider_id', link.provider_user_id)
      .gte('appointment_date', localDateStr(startTs))
      .lte('appointment_date', localDateStr(endTs))
      // Include every status that represents a real time slot already taken.
      // Staff-created appointments default to 'scheduled'; check-ins move to
      // 'checked_in'. Excluding these previously caused busy slots to keep
      // appearing as available in companion / public booking links.
      .in('status', ['pending','pending_confirmation','scheduled','confirmed','checked_in','in_progress']);

    const { data: blocks } = await admin.from('availability_blocks')
      .select('starts_at, ends_at')
      .eq('provider_user_id', link.provider_user_id)
      .gte('ends_at', startTs.toISOString())
      .lte('starts_at', endTs.toISOString());

    const { data: personal } = await admin.from('personal_blocks')
      .select('starts_at, ends_at')
      .eq('owner_user_id', link.provider_user_id)
      .gte('ends_at', startTs.toISOString())
      .lte('starts_at', endTs.toISOString());

    const busy: Array<[number, number]> = [];
    for (const a of appts || []) {
      const t = localApptToUtc((a as any).appointment_date, (a as any).start_time);
      busy.push([t, t + ((a as any).duration_minutes || slot_minutes) * 60_000]);
    }
    for (const b of [...(blocks || []), ...(personal || [])]) {
      busy.push([new Date((b as any).starts_at).getTime(), new Date((b as any).ends_at).getTime()]);
    }

    const overlaps = (s: number, e: number) => busy.some(([bs, be]) => s < be && e > bs);

    const slots: Array<{ start: string; end: string }> = [];
    const cursor = new Date(startTs);
    cursor.setSeconds(0,0);
    cursor.setMinutes(Math.ceil(cursor.getMinutes() / slot_minutes) * slot_minutes);

    while (cursor < endTs && slots.length < 500) {
      const { dow, minOfDay } = tzParts(cursor);
      if (weekdays.includes(dow) && minOfDay >= day_start && (minOfDay + slot_minutes) <= day_end) {
        const s = cursor.getTime();
        const e = s + slot_minutes * 60_000;
        if (!overlaps(s, e)) slots.push({ start: new Date(s).toISOString(), end: new Date(e).toISOString() });
      }
      cursor.setMinutes(cursor.getMinutes() + slot_minutes);
    }

    return json({
      valid: true,
      provider: { id: link.provider_user_id, name: provider?.full_name || 'Provider' },
      scope: link.scope,
      patient_id: link.patient_id,
      purpose: link.purpose,
      settings: { slot_minutes, day_start, day_end, weekdays, horizon_days: horizon, lead_time_minutes: lead },
      timezone,
      slots,
    });
  } catch (e) {
    return json({ error: (e as Error).message }, 500);
  }
});
