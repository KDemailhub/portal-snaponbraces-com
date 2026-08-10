/**
 * useSavedViews — per-user, per-register saved filter sets.
 *
 * Stored locally per user (localStorage, namespaced by register + user id) so a
 * register remembers how that person likes to look at it. Filter logic itself is
 * untouched; this only persists and restores it.
 *
 * A per-role default is applied on the FIRST visit only, then the user's own
 * choice wins forever after.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '@/hooks/useAuth';
import { useRole } from '@/hooks/useRole';

export interface SavedView<T = Record<string, unknown>> {
  id: string;
  name: string;
  filters: T;
}

interface Store<T> {
  views: SavedView<T>[];
  activeId: string | null;
  seeded?: boolean;
}

const KEY = (register: string, userId: string) => `inkd_views_${register}_${userId}`;

function read<T>(key: string): Store<T> {
  try {
    const raw = typeof window !== 'undefined' ? window.localStorage.getItem(key) : null;
    const parsed = raw ? JSON.parse(raw) : null;
    if (parsed && Array.isArray(parsed.views)) return parsed as Store<T>;
  } catch { /* corrupt entry — fall through to a clean store */ }
  return { views: [], activeId: null };
}

function write<T>(key: string, store: Store<T>) {
  try { window.localStorage.setItem(key, JSON.stringify(store)); } catch { /* quota / private mode */ }
}

export function useSavedViews<T extends Record<string, unknown>>(
  register: string,
  /** Applied once, on the user's first visit to this register. */
  roleDefaults?: Record<string, T>,
) {
  const { user } = useAuth();
  const { role, isAdmin } = useRole();
  const key = useMemo(() => KEY(register, user?.id ?? 'anon'), [register, user?.id]);
  const [store, setStore] = useState<Store<T>>(() => read<T>(key));

  useEffect(() => { setStore(read<T>(key)); }, [key]);

  /** Role default for a first-time visitor; null once they've been here. */
  const initialFilters = useMemo<T | null>(() => {
    if (store.seeded) return null;
    if (isAdmin) return null;
    const def = role ? roleDefaults?.[role] : undefined;
    return def ?? null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store.seeded, role, isAdmin]);

  const markSeeded = useCallback(() => {
    setStore((s) => { const next = { ...s, seeded: true }; write(key, next); return next; });
  }, [key]);

  const saveView = useCallback((name: string, filters: T) => {
    const clean = name.trim().slice(0, 60);
    if (!clean) return;
    setStore((s) => {
      const id = `${Date.now()}`;
      const next: Store<T> = { ...s, views: [...s.views, { id, name: clean, filters }], activeId: id, seeded: true };
      write(key, next);
      return next;
    });
  }, [key]);

  const renameView = useCallback((id: string, name: string) => {
    const clean = name.trim().slice(0, 60);
    if (!clean) return;
    setStore((s) => {
      const next = { ...s, views: s.views.map((v) => (v.id === id ? { ...v, name: clean } : v)) };
      write(key, next); return next;
    });
  }, [key]);

  const deleteView = useCallback((id: string) => {
    setStore((s) => {
      const next = { ...s, views: s.views.filter((v) => v.id !== id), activeId: s.activeId === id ? null : s.activeId };
      write(key, next); return next;
    });
  }, [key]);

  const setActive = useCallback((id: string | null) => {
    setStore((s) => { const next = { ...s, activeId: id, seeded: true }; write(key, next); return next; });
  }, [key]);

  const activeView = store.views.find((v) => v.id === store.activeId) ?? null;

  return { views: store.views, activeView, initialFilters, markSeeded, saveView, renameView, deleteView, setActive };
}