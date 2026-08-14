/**
 * Shared double-submit guard — the ONE mechanism every mutating action routes through.
 *
 * Why a ref and not just `useState(saving)`:
 *   React state updates are asynchronous. Two click events dispatched in the same
 *   tick both read `saving === false`, so `disabled={saving}` alone does not stop
 *   a double-submit (this is exactly how INV-2026-0027 got two receipts 154µs
 *   apart). The ref flips synchronously, so the second call is dropped before it
 *   can reach the network.
 *
 * Usage:
 *   const { busy, run } = useSubmitGuard();
 *   <Button disabled={busy} onClick={() => run(async () => { ... })}>
 *
 * For MONEY or STOCK writes, pair this with an idempotency key
 * (`useIdempotencyKey`) so the database refuses a duplicate even if the UI guard
 * is bypassed (double tab, replayed request, script).
 */
import { useCallback, useEffect, useRef, useState } from 'react';

export function useSubmitGuard() {
  const inFlight = useRef(false);
  const mounted = useRef(true);
  const [busy, setBusy] = useState(false);
  const [stage, setStage] = useState<string | null>(null);

  useEffect(() => () => { mounted.current = false; }, []);

  /**
   * `fn` optionally receives a `setStage` reporter. Long actions should call it
   * ("Saving case…", "Attaching files…", "Notifying lab") so the button shows
   * progress instead of an undifferentiated spinner — an unexplained spinner is
   * the single most common reason people click twice.
   */
  const run = useCallback(async <T,>(fn: (setStage: (s: string | null) => void) => Promise<T>): Promise<T | undefined> => {
    if (inFlight.current) return undefined; // second click of a double-submit
    inFlight.current = true;
    setBusy(true);
    try {
      return await fn((s) => { if (mounted.current) setStage(s); });
    } finally {
      inFlight.current = false;
      if (mounted.current) { setBusy(false); setStage(null); }
    }
  }, []);

  return { busy, stage, run, isInFlight: () => inFlight.current };
}

/** Fresh idempotency key, rotated after each successful commit. */
export function useIdempotencyKey(resetWhen?: unknown) {
  const [key, setKey] = useState(() => newIdempotencyKey());
  useEffect(() => { setKey(newIdempotencyKey()); }, [resetWhen]);
  return { key, rotate: () => setKey(newIdempotencyKey()) };
}

export function newIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return `idem-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

/**
 * Module-level guard for actions fired outside React state (service helpers,
 * imperative handlers). Same-key calls while one is in flight are dropped.
 */
const inFlightKeys = new Set<string>();

export async function runOnce<T>(key: string, fn: () => Promise<T>): Promise<T | undefined> {
  if (inFlightKeys.has(key)) return undefined;
  inFlightKeys.add(key);
  try {
    return await fn();
  } finally {
    inFlightKeys.delete(key);
  }
}

/** Turns a raw database duplicate error into copy a user can act on. */
export function friendlyDuplicateError(message?: string | null): string | null {
  if (!message) return null;
  if (message.includes('duplicate_receipt')) return 'That payment was already recorded moments ago — refresh to see it.';
  if (message.includes('duplicate_expense')) return 'That expense was already recorded moments ago — refresh to see it.';
  if (message.includes('duplicate_inventory_tx')) return 'That stock movement was already recorded moments ago — refresh to see it.';
  if (message.includes('receipts_idempotency_key_uidx')) return 'This payment was already submitted — refresh to see it.';
  return null;
}
