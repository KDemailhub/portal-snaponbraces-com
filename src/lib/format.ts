/**
 * Shared formatters — single source of truth for human-facing values.
 * Date format is locked to DD/MM/YYYY HH:mm globally (see Core memory).
 * Currency defaults to the app base currency (USD / $).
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


// Re-exported for convenience; canonical formatter lives in '@/lib/money'.
export { formatMoney, formatBase, currencySymbol, BASE_CURRENCY } from './money';
import { formatBase as _formatBase } from './money';

/**
 * @deprecated Use `formatMoney(amount, currency)` from '@/lib/money'.
 * Kept as a USD alias so legacy call-sites keep compiling. Despite the name
 * this now formats in the application's base currency (USD), not INR.
 */
export function formatINR(amount: number | string | null | undefined): string {
  return _formatBase(amount);
}

/**
 * Strip HTML tags from rich-text content and collapse whitespace, so it can
 * be shown safely inside list rows / subtitles where only plain text reads
 * well. Decodes the most common entities. Truncates to `max` chars with an
 * ellipsis. Returns '' for null/undefined/empty.
 */
export function htmlToPlainPreview(html: string | null | undefined, max = 140): string {
  if (!html) return '';
  let s = String(html);
  // Drop tags
  s = s.replace(/<\s*br\s*\/?\s*>/gi, ' ')
       .replace(/<\/(p|div|li|h[1-6])>/gi, ' ')
       .replace(/<[^>]+>/g, '');
  // Decode a handful of common entities
  s = s.replace(/&nbsp;/g, ' ')
       .replace(/&amp;/g, '&')
       .replace(/&lt;/g, '<')
       .replace(/&gt;/g, '>')
       .replace(/&quot;/g, '"')
       .replace(/&#39;/g, "'");
  s = s.replace(/\s+/g, ' ').trim();
  if (s.length <= max) return s;
  return s.slice(0, max - 1).trimEnd() + '…';
}
