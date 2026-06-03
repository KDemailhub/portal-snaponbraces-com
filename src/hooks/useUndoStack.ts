import { useCallback, useRef, useState } from 'react';

/**
 * Lightweight ring-buffer undo stack for in-editor state.
 * Keeps the last `depth` snapshots (default 3). Call `push(snapshot)` BEFORE
 * mutating, then `undo()` restores the previous snapshot.
 */
export function useUndoStack<T>(depth = 3) {
  const stackRef = useRef<T[]>([]);
  const [size, setSize] = useState(0);

  const push = useCallback((snapshot: T) => {
    stackRef.current = [...stackRef.current.slice(-(depth - 1)), snapshot];
    setSize(stackRef.current.length);
  }, [depth]);

  const undo = useCallback((): T | null => {
    if (stackRef.current.length === 0) return null;
    const last = stackRef.current[stackRef.current.length - 1];
    stackRef.current = stackRef.current.slice(0, -1);
    setSize(stackRef.current.length);
    return last;
  }, []);

  const clear = useCallback(() => { stackRef.current = []; setSize(0); }, []);

  return { push, undo, clear, size };
}