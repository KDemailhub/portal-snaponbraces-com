/**
 * useOfflineSnapshot — read-only offline replay for one allow-listed surface.
 *
 * Usage: pass the live data whenever a fetch succeeds; the hook persists it.
 * When the live fetch produced nothing (offline / failed) the hook hands back
 * the last snapshot plus `asOf`, so the screen can render with an age stamp.
 * The hook never merges and never writes to the server.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '@/hooks/useAuth';
import type { OfflineCacheKind } from '@/lib/offline-cache-registry';
import { readSnapshot, saveSnapshot, evictSnapshot } from '@/lib/offline-cache';

export interface OfflineSnapshotHandle<T> {
  /** Last persisted payload for this surface, or null. */
  cached: T | null;
  /** ISO timestamp the cached payload was written, or null. */
  asOf: string | null;
  /** Persist a fresh, server-returned payload. */
  remember: (payload: T) => void;
  /** Remove this surface's snapshot (server said gone / archived). */
  forget: () => void;
  /** True once the initial IndexedDB read has settled. */
  ready: boolean;
}

export function useOfflineSnapshot<T>(
  kind: OfflineCacheKind,
  param: string,
  opts: { enabled?: boolean } = {},
): OfflineSnapshotHandle<T> {
  const { user } = useAuth();
  const enabled = opts.enabled !== false && !!user && !!param;
  const [cached, setCached] = useState<T | null>(null);
  const [asOf, setAsOf] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const paramRef = useRef(param);
  paramRef.current = param;

  useEffect(() => {
    let alive = true;
    if (!enabled || !user) { setCached(null); setAsOf(null); setReady(true); return; }
    setReady(false);
    readSnapshot<T>(kind, param, user.id).then(row => {
      if (!alive) return;
      setCached(row ? row.payload : null);
      setAsOf(row ? row.savedAt : null);
      setReady(true);
    });
    return () => { alive = false; };
  }, [kind, param, enabled, user]);

  const remember = useCallback((payload: T) => {
    if (!enabled || !user) return;
    const now = new Date().toISOString();
    setCached(payload);
    setAsOf(now);
    void saveSnapshot(kind, paramRef.current, user.id, payload);
  }, [kind, enabled, user]);

  const forget = useCallback(() => {
    if (!user) return;
    setCached(null);
    setAsOf(null);
    void evictSnapshot(kind, paramRef.current, user.id);
  }, [kind, user]);

  return { cached, asOf, remember, forget, ready };
}
