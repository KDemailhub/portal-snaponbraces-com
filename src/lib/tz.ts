/**
 * tz.ts — IANA-timezone-aware date helpers.
 *
 * Wraps `date-fns-tz` so application code never needs to import it directly.
 * All persisted timestamps remain UTC (Postgres timestamptz); these helpers
 * only affect *display* — formatting in a specific clinic/user TZ rather than
 * the visitor browser's TZ.
 *
 * Usage:
 *   import { formatInTz, nowInTz, toUtcFromTz } from '@/lib/tz';
 *   formatInTz(appointment.start_at, "dd/MM/yyyy HH:mm", clinicTz);
 */
import { format } from 'date-fns';
import { formatInTimeZone, fromZonedTime, toZonedTime } from 'date-fns-tz';

const DEFAULT_TZ = 'Asia/Kolkata';

/** Format an ISO/Date in the given IANA timezone. */
export function formatInTz(
  value: string | Date | null | undefined,
  pattern: string = 'dd/MM/yyyy HH:mm',
  tz: string | null | undefined = DEFAULT_TZ,
): string {
  if (!value) return '';
  try {
    return formatInTimeZone(value, tz || DEFAULT_TZ, pattern);
  } catch {
    try { return format(new Date(value), pattern); } catch { return ''; }
  }
}

/** Current Date object adjusted so wall-clock fields read in the given TZ. */
export function nowInTz(tz: string | null | undefined = DEFAULT_TZ): Date {
  return toZonedTime(new Date(), tz || DEFAULT_TZ);
}

/** Convert a wall-clock Date in the given TZ to a real UTC Date for persistence. */
export function toUtcFromTz(local: Date, tz: string | null | undefined = DEFAULT_TZ): Date {
  return fromZonedTime(local, tz || DEFAULT_TZ);
}

/** Return the YYYY-MM-DD slug for a date as observed in the given TZ. */
export function dayKeyInTz(value: string | Date, tz: string | null | undefined = DEFAULT_TZ): string {
  return formatInTz(value, 'yyyy-MM-dd', tz);
}