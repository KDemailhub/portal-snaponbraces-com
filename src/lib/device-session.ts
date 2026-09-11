/**
 * Device identity for the multi-device session notice (2026-09).
 *
 * A stable random id per BROWSER (not per tab), stored in localStorage. It is
 * not a credential: it identifies "this device" so the app can say "you are also
 * signed in somewhere else" and so an audit row can name the device that acted.
 *
 * Never send this anywhere as proof of identity — the bearer token does that.
 */
const DEVICE_KEY = 'inkd.session-id';

let memoryFallback: string | null = null;

export function deviceSessionId(): string {
  if (typeof window === 'undefined') return '';
  try {
    const existing = window.localStorage.getItem(DEVICE_KEY);
    if (existing) return existing;
    const fresh = crypto.randomUUID();
    window.localStorage.setItem(DEVICE_KEY, fresh);
    return fresh;
  } catch {
    // Private mode / storage disabled: keep one id for the page lifetime so the
    // notice does not fire against ourselves on every reconcile.
    if (!memoryFallback) memoryFallback = crypto.randomUUID();
    return memoryFallback;
  }
}

/** Short, human-readable device label for the notice. Best-effort only. */
export function describeDevice(userAgent?: string | null): string {
  const ua = (userAgent ?? '').toLowerCase();
  if (!ua) return 'another device';
  if (/ipad/.test(ua)) return 'an iPad';
  if (/iphone/.test(ua)) return 'an iPhone';
  if (/android/.test(ua)) return 'an Android device';
  if (/macintosh|mac os x/.test(ua)) return 'a Mac';
  if (/windows/.test(ua)) return 'a Windows computer';
  if (/linux/.test(ua)) return 'a Linux computer';
  return 'another device';
}

/**
 * A device row only counts while it is live. Expiry is set by the database on
 * every heartbeat, so an abandoned laptop stops being "another device" on its
 * own — no client clock is trusted for the decision.
 */
export function isLiveDeviceRow(row: { expires_at: string }, now: number = Date.now()): boolean {
  const at = new Date(row.expires_at).getTime();
  return Number.isFinite(at) && at > now;
}

/** Other live devices, excluding this one. */
export function otherLiveDevices<T extends { session_id: string; expires_at: string }>(
  rows: T[] | null | undefined,
  thisDeviceId: string,
  now: number = Date.now(),
): T[] {
  if (!rows) return [];
  return rows.filter((r) => r.session_id !== thisDeviceId && isLiveDeviceRow(r, now));
}
