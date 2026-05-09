/**
 * useFabRegistry — coordinates floating action buttons across modules.
 *
 * Many modules (clinical workflow, case submission order summary, etc.)
 * need a contextual FAB on mobile. The global `FloatingDock` also renders
 * its primary capture FAB at bottom-right. Without coordination they
 * overlap and the user can't reach one of them.
 *
 * Pattern:
 *  - Contextual FABs call `useRegisterFab(id)` on mount → registry tracks them.
 *  - The global `FloatingDock` reads `useFabRegistryState()` and lifts itself
 *    up by `--fab-stack-offset` when contextual FABs are present, so they
 *    visually stack instead of overlap.
 *
 * Mobile rule: at most one contextual FAB visible at a time on small screens.
 * If multiple register, the highest priority wins (others hide themselves
 * via the `visible` flag returned from `useRegisterFab`).
 */
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  ReactNode,
  useCallback,
} from 'react';

interface FabEntry {
  id: string;
  priority: number;
}

interface FabRegistryState {
  entries: FabEntry[];
  register: (entry: FabEntry) => void;
  unregister: (id: string) => void;
}

const FabRegistryContext = createContext<FabRegistryState>({
  entries: [],
  register: () => {},
  unregister: () => {},
});

export function FabRegistryProvider({ children }: { children: ReactNode }) {
  const [entries, setEntries] = useState<FabEntry[]>([]);

  const register = useCallback((entry: FabEntry) => {
    setEntries((prev) => {
      const without = prev.filter((e) => e.id !== entry.id);
      return [...without, entry].sort((a, b) => b.priority - a.priority);
    });
  }, []);

  const unregister = useCallback((id: string) => {
    setEntries((prev) => prev.filter((e) => e.id !== id));
  }, []);

  const value = useMemo(
    () => ({ entries, register, unregister }),
    [entries, register, unregister],
  );

  return (
    <FabRegistryContext.Provider value={value}>
      {children}
    </FabRegistryContext.Provider>
  );
}

/**
 * Register a contextual FAB. Returns `{ visible, isTopmost }`:
 *  - `visible`: false on mobile when a higher-priority FAB is registered.
 *  - `isTopmost`: true when this is the highest-priority entry.
 *
 * Default priority is 10. Higher wins.
 */
export function useRegisterFab(id: string, priority = 10) {
  const { entries, register, unregister } = useContext(FabRegistryContext);
  useEffect(() => {
    register({ id, priority });
    return () => unregister(id);
  }, [id, priority, register, unregister]);

  const top = entries[0];
  const isTopmost = top?.id === id;
  return { visible: isTopmost, isTopmost, hasOthers: entries.length > 1 };
}

/** Read-only state for renderers that need to know if any contextual FAB exists. */
export function useFabRegistryState() {
  const { entries } = useContext(FabRegistryContext);
  return { count: entries.length, hasContextual: entries.length > 0 };
}
