/**
 * readErrorMessage — one normaliser for read failures across the app.
 *
 * Supabase returns `{ data, error }` (it does not throw), so a read that
 * ignores `error` renders an empty list on failure. Use this to turn either
 * shape into a short, user-safe sentence.
 */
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
    return 'You do not have permission to read this data.';
  }
  return code ? `${text} (${code})` : text;
}

/** True when every supplied `{ error }` result succeeded. */
export function firstReadError(...results: Array<{ error?: unknown } | null | undefined>): string | null {
  for (const r of results) {
    if (r && r.error) return readErrorMessage(r.error);
  }
  return null;
}
