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
import { toast } from 'sonner';
import { reportRequestOutcome } from '@/hooks/useConnectionStatus';
import { beginBusy, endBusy } from '@/lib/busy-signal';

/**
 * HARD TIMEOUT ON THE IN-FLIGHT WAIT (Tier C step 3).
 *
 * A dead socket rejects quickly. A HUNG request — the operatory case, where the
 * Wi-Fi is associated but nothing traverses — never rejects at all, so a button
 * that waits on the promise spins forever and the clinician clicks again. We cap
 * the UI wait instead: SOFT marks the connection degraded and says so in the
 * button, HARD stops waiting and tells the user the outcome is unknown.
 */
export const SOFT_WAIT_MS = 8_000;
export const HARD_WAIT_MS = 25_000;

export function useSubmitGuard(onHardTimeout?: () => void) {
  const inFlight = useRef(false);
  const mounted = useRef(true);
  const [busy, setBusy] = useState(false);
  const [stage, setStage] = useState<string | null>(null);

  /**
   * Effect SETUP must re-arm `mounted`, not only teardown disarm it.
   *
   * React's development remount check mounts, unmounts and remounts every
   * component. With teardown-only bookkeeping the flag stayed `false` for the
   * lifetime of the second mount, so a request that SUCCEEDED never cleared
   * `busy` — the create button sat spinning on a row that had already been
   * written. Re-arming on setup keeps the flag honest across remounts.
   */
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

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
    beginBusy();

    let soft: ReturnType<typeof setTimeout> | undefined;
    let hard: ReturnType<typeof setTimeout> | undefined;
    let gaveUpWaiting = false;

    soft = setTimeout(() => {
      // Evidence from a real request, not a probe: it has not completed in time.
      reportRequestOutcome('slow', 'submit-soft-timeout');
      if (mounted.current) setStage('Connection is slow — still trying…');
    }, SOFT_WAIT_MS);

    const capped = new Promise<undefined>((resolve) => {
      hard = setTimeout(() => {
        gaveUpWaiting = true;
        reportRequestOutcome('slow', 'submit-hard-timeout');
        resolve(undefined);
      }, HARD_WAIT_MS);
    });

    try {
      // The handler keeps running; we stop WAITING on it. Never leave a spinner
      // turning on a request the network will never answer.
      const result = await Promise.race([
        fn((s) => { if (mounted.current) setStage(s); }),
        capped,
      ]);
      if (gaveUpWaiting) {
        if (onHardTimeout) onHardTimeout();
        else toast.warning('Still no response from the server', {
          description: "We stopped waiting after 25 seconds. This may or may not have saved — check before trying again.",
        });
        return undefined;
      }
      reportRequestOutcome('ok', 'submit-completed');
      return result as T;
    } finally {
      if (soft) clearTimeout(soft);
      if (hard) clearTimeout(hard);
      inFlight.current = false;
      // Release the button on EVERY settled outcome — success, returned error
      // or thrown failure. A stale `mounted` flag must never be able to leave
      // a spinner turning on work that has finished.
      setBusy(false);
      setStage(null);
      endBusy();
    }
  }, [onHardTimeout]);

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
