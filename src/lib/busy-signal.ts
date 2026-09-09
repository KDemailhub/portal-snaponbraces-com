/**
 * Global "something is being saved right now" signal.
 *
 * Only one thing reads it today: nothing that interrupts the page — a notice, a
 * nudge, a takeover prompt — may appear while a save is in flight. A clinician
 * mid-form must never have a dialog land on top of the action they just fired.
 *
 * Every mutating action already routes through `useSubmitGuard` / `SubmitButton`,
 * so those two are the only writers.
 */
let depth = 0;
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((l) => {
    try { l(); } catch { /* a broken listener must not break a save */ }
  });
}

export function beginBusy(): void {
  depth += 1;
  if (depth === 1) emit();
}

export function endBusy(): void {
  depth = Math.max(0, depth - 1);
  if (depth === 0) emit();
}

export function isAppBusy(): boolean {
  return depth > 0;
}

/** Notified whenever the app goes from idle→busy or busy→idle. */
export function onBusyChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
