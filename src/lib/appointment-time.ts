/**
 * appointment-time.ts — the single rule for appointments.appointment_date +
 * appointments.start_time.
 *
 * Those columns are `date` and `time without time zone`. They therefore carry
 * NO timezone and must always hold the PRACTICE-LOCAL WALL CLOCK. Converting a
 * timestamptz to UTC before splitting it (`iso.slice(0,10)` / `iso.slice(11,19)`)
 * shifts every booking by the practice offset — in Asia/Kolkata a patient's
 * 11:00 became 05:30 and rendered above the top of the day/week grid.
 *
 * Anything that starts from an instant (booking request, companion counter,
 * change request) must go through `wallClockInTz` before writing.
 */

export const DEFAULT_PRACTICE_TZ = 'Asia/Kolkata';

/** Split an instant into the practice-local date + time actually intended. */
export function wallClockInTz(
  instant: string | number | Date,
  tz: string = DEFAULT_PRACTICE_TZ,
): { date: string; time: string } {
  const d = instant instanceof Date ? instant : new Date(instant);
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: tz || DEFAULT_PRACTICE_TZ,
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
    hour12: false,
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value || '00';
  const hour = get('hour') === '24' ? '00' : get('hour');
  return {
    date: `${get('year')}-${get('month')}-${get('day')}`,
    time: `${hour}:${get('minute')}:${get('second')}`,
  };
}

/** "09:30:00" + 45 -> "10:15:00" (clamped inside the same day). */
export function addMinutesToTime(time: string, minutes: number): string {
  const [h, m, s] = (time || '00:00:00').split(':').map((n) => parseInt(n, 10) || 0);
  const total = Math.max(0, Math.min(24 * 60 - 1, h * 60 + m + (minutes || 0)));
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(Math.floor(total / 60))}:${pad(total % 60)}:${pad(s)}`;
}
