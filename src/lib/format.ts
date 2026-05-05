/**
 * Shared formatters — single source of truth for human-facing values.
 * Date format is locked to DD/MM/YYYY HH:mm globally (see Core memory).
 * Currency defaults to INR (₹) since the deployment is India-only.
 */
import { format, isValid } from 'date-fns';

const DATE_TIME = 'dd/MM/yyyy HH:mm';
const DATE_ONLY = 'dd/MM/yyyy';

function toDate(input: Date | string | number | null | undefined): Date | null {
  if (input == null || input === '') return null;
  const d = input instanceof Date ? input : new Date(input);
  return isValid(d) ? d : null;
}

/** DD/MM/YYYY HH:mm — the project-wide default. Returns '—' for null. */
export function formatProjectDateTime(input: Date | string | number | null | undefined): string {
  const d = toDate(input);
  return d ? format(d, DATE_TIME) : '—';
}

/** DD/MM/YYYY — date only, no time. */
export function formatProjectDate(input: Date | string | number | null | undefined): string {
  const d = toDate(input);
  return d ? format(d, DATE_ONLY) : '—';
}

const INR = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 2,
});

/** ₹ formatted INR amount. Accepts paise-as-number or rupees; assumes rupees. */
export function formatINR(amount: number | string | null | undefined): string {
  if (amount == null || amount === '') return '—';
  const n = typeof amount === 'string' ? Number(amount) : amount;
  if (!Number.isFinite(n)) return '—';
  return INR.format(n);
}
