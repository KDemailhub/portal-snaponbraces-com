/**
 * Shared notifications context — one realtime channel + one fetch per session,
 * shared across NotificationBell, BottomNav, PatientPortal, etc.
 * Replaces 12+ duplicate `notifications` channel subscriptions.
 */
import { createContext, useContext, useEffect, useState, ReactNode, useCallback, useMemo } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from './useAuth';

export interface NotificationItem {
  id: string;
  title: string;
  body: string | null;
  is_read: boolean | null;
  link: string | null;
  created_at: string;
  user_id: string;
}

interface Ctx {
  notifications: NotificationItem[];
  unreadCount: number;
  loading: boolean;
  limit: number;
  hasMore: boolean;
  loadMore: () => void;
  markRead: (id: string) => Promise<void>;
  markAllRead: () => Promise<void>;
  refresh: () => Promise<void>;
}

const NotificationsContext = createContext<Ctx | null>(null);

const PAGE = 50;

export function NotificationsProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [limit, setLimit] = useState(PAGE);
  const [hasMore, setHasMore] = useState(false);

  const refresh = useCallback(async () => {
    if (!user) { setNotifications([]); setLoading(false); return; }
    const { data } = await supabase
      .from('notifications')
      .select('*')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(limit);
    const rows = (data || []) as NotificationItem[];
    setNotifications(rows);
    setHasMore(rows.length >= limit);
    setLoading(false);
  }, [user, limit]);

  const loadMore = useCallback(() => setLimit(l => l + PAGE), []);

  useEffect(() => {
    if (!user) { setNotifications([]); setLoading(false); return; }
    setLoading(true);
    refresh();

    const channel = supabase
      .channel(`notifications-shared-${user.id}`)
      .on('postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'notifications', filter: `user_id=eq.${user.id}` },
        (payload) => setNotifications(prev => [payload.new as NotificationItem, ...prev].slice(0, limit)))
      .on('postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'notifications', filter: `user_id=eq.${user.id}` },
        (payload) => {
          const u = payload.new as NotificationItem;
          setNotifications(prev => prev.map(n => n.id === u.id ? u : n));
        })
      .subscribe();

    return () => { supabase.removeChannel(channel); };
  }, [user, refresh, limit]);


  const markRead = useCallback(async (id: string) => {
    setNotifications(prev => prev.map(n => n.id === id ? { ...n, is_read: true } : n));
    await supabase.from('notifications').update({ is_read: true }).eq('id', id);
  }, []);

  const markAllRead = useCallback(async () => {
    if (!user) return;
    setNotifications(prev => prev.map(n => ({ ...n, is_read: true })));
    await supabase.from('notifications').update({ is_read: true }).eq('user_id', user.id).eq('is_read', false);
  }, [user]);

  const value = useMemo<Ctx>(() => ({
    notifications,
    unreadCount: notifications.filter(n => !n.is_read).length,
    loading,
    limit,
    hasMore,
    loadMore,
    markRead,
    markAllRead,
    refresh,
  }), [notifications, loading, limit, hasMore, loadMore, markRead, markAllRead, refresh]);


  return <NotificationsContext.Provider value={value}>{children}</NotificationsContext.Provider>;
}

export function useNotifications() {
  const ctx = useContext(NotificationsContext);
  if (!ctx) throw new Error('useNotifications must be used inside NotificationsProvider');
  return ctx;
}
