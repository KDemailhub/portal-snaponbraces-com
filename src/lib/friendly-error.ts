/**
 * friendly-error — turns technical failure text (database, network, sign-in)
 * into a short plain sentence that says what happened and what to do next.
 *
 * Messages we write ourselves (for example "Inventory is not enabled for this
 * organisation") contain none of the technical patterns below and pass
 * through unchanged. Only the wording changes; the failure itself is never
 * hidden — the original text is kept in the browser console for support.
 */

type Rule = { test: RegExp; say: (match: RegExpMatchArray) => string };

const NEXT_ADMIN = 'Ask your administrator if you need access.';
const TRY_AGAIN = 'Please try again.';

/** "patient_id" → "patient", "doctor_entity_id" → "doctor". */
function humaniseColumn(col: string): string {
  return col
    .replace(/_(entity_)?id$/i, '')
    .replace(/_/g, ' ')
    .trim() || col;
}

const RULES: Rule[] = [
  { test: /invalid login credentials/i, say: () => 'The email or password is not correct.' },
  { test: /email not confirmed/i, say: () => 'Please confirm your email address first, then sign in.' },
  {
    test: /(jwt expired|invalid jwt|jwt malformed|refresh token not found|invalid refresh token|auth session missing)/i,
    say: () => 'Your sign-in has expired. Please sign in again.',
  },
  {
    test: /(row[- ]level security|permission denied for|insufficient[_ ]privilege|\b42501\b)/i,
    say: () => `You don't have permission to do this. ${NEXT_ADMIN}`,
  },
  {
    test: /null value in column "([^"]+)"[^]*?not-null constraint/i,
    say: (m) => `A required detail is missing (${humaniseColumn(m[1])}). Please fill it in and try again.`,
  },
  {
    test: /(duplicate key value violates unique constraint|\b23505\b)/i,
    say: () => 'This already exists, so it was not saved a second time.',
  },
  {
    test: /(violates foreign key constraint|\b23503\b)/i,
    say: () => 'This is linked to other records, so it cannot be changed or removed right now.',
  },
  {
    test: /(violates check constraint|\b23514\b)/i,
    say: () => "One of the details isn't allowed. Please check the form and try again.",
  },
  {
    test: /(invalid input syntax for( type)?|invalid input value for enum|\b22P02\b|date\/time field value out of range)/i,
    say: () => 'One of the details is in the wrong format. Please check it and try again.',
  },
  {
    test: /(JSON object requested, multiple \(or no\) rows returned|\bPGRST116\b)/i,
    say: () => 'We could not find that record. It may have been removed.',
  },
  {
    test: /(rate limit|too many requests|over_request_rate_limit|email rate limit)/i,
    say: () => 'Too many tries in a short time. Please wait a minute and try again.',
  },
  {
    test: /(payload too large|request entity too large|exceeded the maximum allowed size)/i,
    say: () => 'This file is too big. Please choose a smaller one.',
  },
  {
    test: /(failed to fetch|networkerror|network request failed|fetch failed|ERR_NETWORK|ERR_INTERNET_DISCONNECTED|^load failed$)/i,
    say: () => "Can't reach the server. Check your internet connection and try again.",
  },
  {
    test: /(statement timeout|canceling statement due to|\b57014\b|request timed out|gateway time-?out)/i,
    say: () => `This took too long to finish. ${TRY_AGAIN}`,
  },
  {
    test: /(column "?[\w.]+"? (of relation "?\w+"? )?does not exist|relation "?[\w.]+"? does not exist|could not find the '?\w+'? column|schema cache|function [\w.]+\(.*\) does not exist|\bPGRST\d{3}\b|non-2xx status code|internal server error|unexpected token .* in json|is not valid json)/i,
    say: () => `Something went wrong on our side. ${TRY_AGAIN} If it keeps happening, tell your administrator.`,
  },
];

/** Characters that only appear in machine text, never in a plain prefix. */
const TECHNICAL_PREFIX = /[{}"<>\[\]`]|\b\w+_\w+\b|\b\w*Error\b|\b(violates|new row|relation|constraint|policy|column|null value|exception|sqlstate|postgres)\b/i;

/**
 * Returns a plain sentence for `raw`. Text without technical patterns is
 * returned unchanged, so our own clear messages are never rewritten.
 */
export function friendlyErrorText(raw: string): string {
  if (!raw) return raw;
  for (const rule of RULES) {
    const m = raw.match(rule.test);
    if (!m) continue;
    const friendly = rule.say(m);
    // Keep a plain lead-in such as "Could not save invoice:" so people still
    // know which action failed.
    const idx = m.index ?? 0;
    const prefix = raw
      .slice(0, idx)
      .replace(/\b(error|code|details?|message)\s*$/i, '')
      .replace(/[\s:;,.\-—–(]+$/, '')
      .trim();
    if (prefix && prefix.length <= 80 && !TECHNICAL_PREFIX.test(prefix)) {
      return `${prefix}. ${friendly}`;
    }
    return friendly;
  }
  return raw;
}

/** Same as friendlyErrorText but accepts anything thrown or returned. */
export function friendlyError(err: unknown, fallback = `Something went wrong. ${TRY_AGAIN}`): string {
  if (!err) return fallback;
  if (typeof err === 'string') return friendlyErrorText(err) || fallback;
  const obj = err as { message?: unknown; details?: unknown; error_description?: unknown; code?: unknown };
  const text =
    (typeof obj.message === 'string' && obj.message) ||
    (typeof obj.error_description === 'string' && obj.error_description) ||
    (typeof obj.details === 'string' && obj.details) ||
    '';
  if (!text) {
    if (obj.code === '42501') return `You don't have permission to do this. ${NEXT_ADMIN}`;
    return fallback;
  }
  const withCode = typeof obj.code === 'string' && !text.includes(obj.code) ? `${text} (${obj.code})` : text;
  const friendly = friendlyErrorText(withCode);
  // Our own messages pass through without the appended code.
  return friendly === withCode ? text : friendly;
}

/** Maps a toast message/description only when it is plain text. */
export function friendlyToastText<T>(value: T): T {
  if (typeof value !== 'string') return value;
  const next = friendlyErrorText(value);
  if (next !== value && typeof console !== 'undefined') {
    console.warn('[friendly-error] original message:', value);
  }
  return next as unknown as T;
}

let installed = false;

/**
 * Wraps sonner's toast.error once so every error pop-up in the app reads in
 * plain words, including the many call sites that pass error.message as-is.
 */
export function installFriendlyErrorToasts(toast: { error: (...args: any[]) => any }): void {
  if (installed) return;
  installed = true;
  const original = toast.error.bind(toast);
  toast.error = (message: unknown, data?: unknown) => {
    const nextData =
      data && typeof data === 'object' && 'description' in (data as Record<string, unknown>)
        ? { ...(data as Record<string, unknown>), description: friendlyToastText((data as Record<string, unknown>).description) }
        : data;
    return original(friendlyToastText(message), nextData);
  };
}
