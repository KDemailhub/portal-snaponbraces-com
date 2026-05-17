/**
 * useOptimisticMutation — small wrapper to apply an optimistic local update,
 * fire the real mutation, and reconcile / rollback on echo or error.
 *
 * Intentionally lightweight (no react-query dependency) so it can be adopted
 * incrementally in places that already manage their own list state (calendar
 * drag-reschedule, kanban moves, aligner confirm, finding save, etc.).
 *
 * Typical use:
 *   const m = useOptimisticMutation<Appt>({
 *     apply: (next) => setAppts((cur) => cur.map(a => a.id === next.id ? next : a)),
 *     rollback: (prev) => setAppts((cur) => cur.map(a => a.id === prev.id ? prev : a)),
 *   });
 *   await m.run(optimistic, prev, () => supabase.from(...).update(...));
 */
import { useCallback, useState } from 'react';

interface Options<T> {
  apply: (optimistic: T) => void;
  rollback: (previous: T) => void;
  onError?: (err: unknown) => void;
}

export function useOptimisticMutation<T>({ apply, rollback, onError }: Options<T>) {
  const [pending, setPending] = useState(false);

  const run = useCallback(async (
    optimistic: T,
    previous: T,
    mutate: () => Promise<unknown>,
  ): Promise<boolean> => {
    setPending(true);
    apply(optimistic);
    try {
      await mutate();
      setPending(false);
      return true;
    } catch (err) {
      rollback(previous);
      setPending(false);
      onError?.(err);
      return false;
    }
  }, [apply, rollback, onError]);

  return { pending, run };
}
