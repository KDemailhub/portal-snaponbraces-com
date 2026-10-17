/**
 * booking-link-resolve — public. Token-gated.
 * POST { token, pin?, range_start?, range_end? } -> { provider, slots[], settings, valid }
 */
import { z } from 'zod';
import { requireCompanionBookingAccess } from '@/lib/companion-access.server';
import { OPEN_STATUSES } from '@/lib/appointment-status';
import { supabaseAdmin } from '@/integrations/supabase/client.server';
import { guardPublicToken, registerFailedPin } from '@/lib/rate-limit.server';

const BodySchema = z.object({
  token: z.string().min(1),
  pin: z.union([z.string(), z.number()]).optional().nullable(),
  range_start: z.string().optional().nullable(),
  range_end: z.string().optional().nullable(),
});

export function validateBookingLinkResolve(data: unknown) {
  return BodySchema.parse(data ?? {});
}

async function sha256(s: string) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function handleBookingLinkResolve(body: z.infer<typeof BodySchema>) {
  const { token, pin, range_start, range_end } = body;
  const admin = supabaseAdmin;
  await guardPublicToken(admin, 'booking-resolve', token, { ipLimit: 30, tokenLimit: 120 });
  const token_hash = await sha256(token);
  const { data: link } = await admin
    .from('booking_links')
    .select('id, provider_user_id, scope, patient_id, pin_hash, expires_at, max_uses, used_count, revoked_at, purpose, parent_companion_token_hash')
    .eq('token_hash', token_hash)
    .maybeSingle();
  if (!link) throw new Error('Invalid link');
  if (link.revoked_at) throw new Error('Link revoked');
  if (new Date(link.expires_at).getTime() <= Date.now()) throw new Error('Link expired');
  if (link.used_count >= link.max_uses) throw new Error('Link exhausted');

  await requireCompanionBookingAccess(link, pin);

  if (link.pin_hash) {
    if (!pin) return { pin_required: true };
    const ph = await sha256(String(pin));
    if (ph !== link.pin_hash) {
      await registerFailedPin(admin, 'booking-resolve', token);
      throw new Error('Invalid PIN');
    }
  }

  const { data: provider } = await admin
    .from('profiles')
    .select('user_id, display_name, email')
    .eq('user_id', link.provider_user_id)
    .maybeSingle();

  const { data: globalSettings } = await admin.from('booking_link_settings').select('*').eq('id', true).maybeSingle();
  const { data: providerSettings } = await admin
    .from('provider_booking_settings')
    .select('*')
    .eq('user_id', link.provider_user_id)
    .maybeSingle();
  const { data: providerProfile } = await admin
    .from('profiles')
    .select('timezone')
    .eq('user_id', link.provider_user_id)
    .maybeSingle();
  const settings: Record<string, unknown> = { ...(globalSettings || {}), ...(providerSettings || {}) };
  const slot_minutes = (settings?.slot_minutes as number) ?? 30;
  const day_start = (settings?.day_start_minute as number) ?? 540;
  const day_end = (settings?.day_end_minute as number) ?? 1080;
  const lead = (settings?.lead_time_minutes as number) ?? 60;
  const horizon = (settings?.horizon_days as number) ?? 21;
  const weekdays: number[] = (settings?.weekdays as number[]) ?? [1, 2, 3, 4, 5, 6];
  const timezone: string =
    (providerSettings as Record<string, unknown> | null)?.timezone as string
    || (providerProfile as Record<string, unknown> | null)?.timezone as string
    || (globalSettings as Record<string, unknown> | null)?.timezone as string
    || 'Asia/Kolkata';

  const tzParts = (d: Date) => {
    const f = new Intl.DateTimeFormat('en-GB', {
      timeZone: timezone,
      hour12: false,
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
    }).formatToParts(d);
    const get = (t: string) => f.find((p) => p.type === t)?.value || '';
    const wd = get('weekday');
    const map: Record<string, number> = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };
    const h = parseInt(get('hour') || '0', 10);
    const m = parseInt(get('minute') || '0', 10);
    return { dow: map[wd] || 1, minOfDay: h * 60 + m };
  };

  const tzOffsetMin = (d: Date): number => {
    const part = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      timeZoneName: 'shortOffset',
    }).formatToParts(d).find((p) => p.type === 'timeZoneName')?.value || 'GMT+0';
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

  const localDateStr = (d: Date): string => {
    const f = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(d);
    const get = (t: string) => f.find((p) => p.type === t)?.value || '';
    return `${get('year')}-${get('month')}-${get('day')}`;
  };

  const { data: appts } = await admin
    .from('appointments')
    .select('appointment_date, start_time, duration_minutes, status')
    .eq('provider_id', link.provider_user_id)
    .gte('appointment_date', localDateStr(startTs))
    .lte('appointment_date', localDateStr(endTs))
    // Every non-terminal status occupies the slot. ('pending' used to be listed
    // here and has never existed — see src/lib/appointment-status.ts.)
    .in('status', OPEN_STATUSES);

  const { data: blocks } = await admin
    .from('availability_blocks')
    .select('starts_at, ends_at')
    .eq('provider_user_id', link.provider_user_id)
    .gte('ends_at', startTs.toISOString())
    .lte('starts_at', endTs.toISOString());

  const { data: personal } = await admin
    .from('personal_blocks')
    .select('starts_at, ends_at')
    .eq('owner_user_id', link.provider_user_id)
    .gte('ends_at', startTs.toISOString())
    .lte('starts_at', endTs.toISOString());

  const busy: Array<[number, number]> = [];
  for (const a of appts || []) {
    const t = localApptToUtc(a.appointment_date as string, a.start_time as string);
    busy.push([t, t + ((a.duration_minutes as number) || slot_minutes) * 60_000]);
  }
  for (const b of [...(blocks || []), ...(personal || [])]) {
    busy.push([new Date(b.starts_at as string).getTime(), new Date(b.ends_at as string).getTime()]);
  }

  const overlaps = (s: number, e: number) => busy.some(([bs, be]) => s < be && e > bs);

  const slots: Array<{ start: string; end: string }> = [];
  const cursor = new Date(startTs);
  cursor.setSeconds(0, 0);
  cursor.setMinutes(Math.ceil(cursor.getMinutes() / slot_minutes) * slot_minutes);

  while (cursor < endTs && slots.length < 500) {
    const { dow, minOfDay } = tzParts(cursor);
    if (weekdays.includes(dow) && minOfDay >= day_start && minOfDay + slot_minutes <= day_end) {
      const s = cursor.getTime();
      const e = s + slot_minutes * 60_000;
      if (!overlaps(s, e)) slots.push({ start: new Date(s).toISOString(), end: new Date(e).toISOString() });
    }
    cursor.setMinutes(cursor.getMinutes() + slot_minutes);
  }

  return {
    valid: true,
    provider: { id: link.provider_user_id, name: provider?.display_name || 'Provider' },
    scope: link.scope,
    patient_id: link.patient_id,
    purpose: link.purpose,
    settings: { slot_minutes, day_start, day_end, weekdays, horizon_days: horizon, lead_time_minutes: lead },
    timezone,
    slots,
  };
}
