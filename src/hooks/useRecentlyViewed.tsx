import { useEffect, useState, useCallback } from 'react';

export interface RecentItem {
  id: string;
  label: string;
  path: string;
  type: 'patient' | 'invoice' | 'plan' | 'case' | 'job';
  visitedAt: number;
}

const KEY = 'lov:recent-views';
const MAX = 8;

function read(): RecentItem[] {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return [];
    const items = JSON.parse(raw) as RecentItem[];
    return Array.isArray(items) ? items : [];
  } catch {
    return [];
  }
}

function write(items: RecentItem[]) {
  try { localStorage.setItem(KEY, JSON.stringify(items)); } catch { /* ignore */ }
}

export function recordRecentView(item: Omit<RecentItem, 'visitedAt'>) {
  const items = read().filter(i => !(i.id === item.id && i.type === item.type));
  items.unshift({ ...item, visitedAt: Date.now() });
  write(items.slice(0, MAX));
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
