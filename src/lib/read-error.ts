/**
 * readErrorMessage — one normaliser for read failures across the app.
 *
 * Supabase returns `{ data, error }` (it does not throw), so a read that
 * ignores `error` renders an empty list on failure. Use this to turn either
 * shape into a short, user-safe sentence.
 */
import { friendlyErrorText } from './friendly-error';

export function readErrorMessage(e: unknown): string {
  if (!e) return 'read failed';
  if (typeof e === 'string') return e;
  if (e instanceof Error) return e.message;
  const obj = e as { message?: unknown; details?: unknown; code?: unknown };
  const msg = typeof obj.message === 'string' ? obj.message : null;
  const details = typeof obj.details === 'string' ? obj.details : null;
  const code = typeof obj.code === 'string' ? obj.code : null;
  const text = msg || details || 'read failed';
  // Permission refusals are common and confusing when shown raw.
  if (code === '42501' || /permission denied|row-level security/i.test(text)) {
    return "You don't have permission to see this. Ask your administrator if you need access.";
  }
  if (text === 'read failed') return 'This could not be loaded. Please try again.';
  // Technical database text becomes a plain sentence; our own messages stay.
  const friendly = friendlyErrorText(code ? `${text} (${code})` : text);
  return friendly === (code ? `${text} (${code})` : text) ? text : friendly;
}

/** True when every supplied `{ error }` result succeeded. */
export function firstReadError(...results: Array<{ error?: unknown } | null | undefined>): string | null {
  for (const r of results) {
    if (r && r.error) return readErrorMessage(r.error);
  }
  return null;
}
