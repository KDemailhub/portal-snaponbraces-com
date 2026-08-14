import { useEffect } from 'react';

/**
 * Deep-link focus for child records that have no page of their own.
 *
 * Relational chips for findings, remarks, plan options, work orders and jobs
 * resolve to a PARENT page plus a focus query param (see
 * src/lib/relational-resolve.ts). Landing on the parent is only half the job —
 * this hook finds the row and makes it obvious.
 *
 * Usage:
 *   useFocusTarget('finding', rowsLoaded);         // reads ?finding=<id>
 *   <div data-focus-id={f.id}>…</div>
 */
export function useFocusTarget(param: string, ready: unknown = true) {
  useEffect(() => {
    if (!ready) return;
    if (typeof window === 'undefined') return;
    const id = new URLSearchParams(window.location.search).get(param);
    if (!id) return;
    let cancelled = false;
    // Two frames + a short retry window: lists often render after data lands.
    const attempt = (tries: number) => {
      if (cancelled) return;
      const el = document.querySelector<HTMLElement>(`[data-focus-id="${id}"]`);
      if (!el) {
        if (tries > 0) window.setTimeout(() => attempt(tries - 1), 250);
        return;
      }
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      el.classList.add('ring-2', 'ring-primary', 'ring-offset-2', 'rounded-md');
      window.setTimeout(() => {
        el.classList.remove('ring-2', 'ring-primary', 'ring-offset-2');
      }, 2600);
    };
    attempt(8);
    return () => {
      cancelled = true;
    };
  }, [param, ready]);
}
