/**
 * useInbox — unified next-actions feed across journey_steps, tasks,
 * agent_alerts, overdue invoices, and overdue aligner stages.
 * Backed by the SECURITY DEFINER RPC `get_my_inbox()` which respects
 * each user's RLS scope.
 */
import { useEffect, useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { useOfflineSnapshot } from '@/hooks/useOfflineSnapshot';
import { fetchInboxPayload } from '@/lib/offline-warmup-fetchers';

// The payload types and the query itself live in offline-warmup-fetchers so the
// sign-in warm-up and this screen persist byte-identical snapshots.
export type { InboxItem, InboxSource, InboxDirection } from '@/lib/offline-warmup-fetchers';
import type { InboxItem } from '@/lib/offline-warmup-fetchers';

export function useInbox(limit = 100) {
  const { user } = useAuth();
  // Offline snapshot of the caller's own inbox (allow-listed kind 'inbox').
  const offline = useOfflineSnapshot<InboxItem[]>('inbox', `limit-${limit}`);
  // Set when the rows currently on screen came from the device snapshot.
  const servedFromCacheRef = useRef(false);
  const qc = useQueryClient();
  // Unique per hook instance — two mounted consumers must not share one channel
  // name, otherwise the second .on() lands after .subscribe() and throws
  // "cannot add postgres_changes callbacks ... after subscribe()".
  const instanceIdRef = useRef<string>(Math.random().toString(36).slice(2, 10));

  // P1 (Audit 2.3): realtime on the upstream tables that feed get_my_inbox.
  // We piggyback invalidation onto react-query so the existing 60s poll stays
  // as a safety net but UI updates feel instant on multi-user activity.
  useEffect(() => {
    if (!user) return;
    let pending: ReturnType<typeof setTimeout> | null = null;
    const bump = () => {
      if (pending) clearTimeout(pending);
      pending = setTimeout(() => {
        qc.invalidateQueries({ queryKey: ['inbox', user.id] });
      }, 500);
    };
    const ch = supabase
      .channel(`inbox-stream-${user.id}-${instanceIdRef.current}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'notifications', filter: `user_id=eq.${user.id}` }, bump)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'tasks' }, bump)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'appointment_change_requests' }, bump)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'agent_alerts' }, bump)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'delegations' }, bump)
      .subscribe();
    return () => {
      if (pending) clearTimeout(pending);
      supabase.removeChannel(ch);
    };
  }, [user, qc]);

  const query = useQuery({
    queryKey: ['inbox', user?.id, limit],
    enabled: !!user,
    staleTime: 30_000,
    refetchInterval: 60_000,
    queryFn: async (): Promise<InboxItem[]> => {
      try {
        const rows = await fetchInboxPayload(limit);
        servedFromCacheRef.current = false;
        offline.remember(rows);
        return rows;
      } catch (error) {
        // Offline: fall back to the last snapshot rather than an empty inbox.
        if (offline.cached) { servedFromCacheRef.current = true; return offline.cached; }
        throw error;
      }
    },
  });

  return Object.assign(query, {
    offlineAsOf: offline.asOf,
    /** True when the rows on screen came from the device snapshot, not the wire. */
    isOfflineCopy: servedFromCacheRef.current && !query.isFetching,
  });
}
