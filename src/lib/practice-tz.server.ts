/**
 * Resolve the practice timezone used to derive appointment wall-clock values.
 * Same precedence as the booking-link resolver: provider booking settings ->
 * provider profile -> global booking settings -> Asia/Kolkata.
 */
import { DEFAULT_PRACTICE_TZ } from '@/lib/appointment-time';

type Client = { from: (t: string) => any };

export async function getPracticeTz(admin: Client, providerUserId?: string | null): Promise<string> {
  try {
    if (providerUserId) {
      const { data: ps } = await admin.from('provider_booking_settings')
        .select('timezone').eq('user_id', providerUserId).maybeSingle();
      if (ps?.timezone) return ps.timezone as string;
      const { data: prof } = await admin.from('profiles')
        .select('timezone').eq('user_id', providerUserId).maybeSingle();
      if (prof?.timezone) return prof.timezone as string;
    }
    const { data: g } = await admin.from('booking_link_settings')
      .select('timezone').eq('id', true).maybeSingle();
    if (g?.timezone) return g.timezone as string;
  } catch { /* fall through to default */ }
  return DEFAULT_PRACTICE_TZ;
}
