import { useEffect, useState, useCallback } from 'react';
import { supabase } from '@/integrations/supabase/client';

export interface RecentItem {
  id: string;
  label: string;
  path: string;
  type: 'patient' | 'invoice' | 'plan' | 'case' | 'job';
  visitedAt: number;
}

const KEY_BASE = 'lov:recent-views';
const MAX = 8;

/** Resolve the storage key for the currently-signed-in user. Falls back to a
 *  "guest" namespace when no session is present. This prevents the previous
 *  user's recent chips from leaking into the next user's session on the same
 *  browser. */
function keyForUser(userId: string | null | undefined): string {
  return userId ? `${KEY_BASE}:${userId}` : `${KEY_BASE}:guest`;
}

let cachedUserId: string | null = null;
function getCurrentUserIdSync(): string | null { return cachedUserId; }

// Keep a synchronous handle on the user id so module-level helpers (recordRecentView)
// can write to the right bucket without an async call on every navigation.
supabase.auth.getSession().then(({ data }) => { cachedUserId = data.session?.user?.id ?? null; });
supabase.auth.onAuthStateChange((_evt, session) => {
  cachedUserId = session?.user?.id ?? null;
  // Notify any listening hooks so they re-read from the correct bucket.
  window.dispatchEvent(new CustomEvent('lov:recent-views-updated'));
});

function read(userId?: string | null): RecentItem[] {
  try {
    const raw = localStorage.getItem(keyForUser(userId ?? getCurrentUserIdSync()));
    if (!raw) return [];
    const items = JSON.parse(raw) as RecentItem[];
    return Array.isArray(items) ? items : [];
  } catch {
    return [];
  }
}

function write(items: RecentItem[], userId?: string | null) {
  try { localStorage.setItem(keyForUser(userId ?? getCurrentUserIdSync()), JSON.stringify(items)); } catch { /* ignore */ }
}

export function recordRecentView(item: Omit<RecentItem, 'visitedAt'>) {
  const uid = getCurrentUserIdSync();
  const items = read(uid).filter(i => !(i.id === item.id && i.type === item.type));
  items.unshift({ ...item, visitedAt: Date.now() });
  write(items.slice(0, MAX), uid);
  window.dispatchEvent(new CustomEvent('lov:recent-views-updated'));
}

export function useRecentlyViewed() {
  const [items, setItems] = useState<RecentItem[]>(() => read());

  useEffect(() => {
    const refresh = () => setItems(read());
    window.addEventListener('lov:recent-views-updated', refresh);
    window.addEventListener('storage', refresh);
    return () => {
      window.removeEventListener('lov:recent-views-updated', refresh);
      window.removeEventListener('storage', refresh);
    };
  }, []);

  const clear = useCallback(() => {
    write([]);
    setItems([]);
  }, []);

  return { items, clear };
}
