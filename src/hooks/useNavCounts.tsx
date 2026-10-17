/**
 * useNavCounts — single shared badge contract for the whole app.
 * One supabase channel, 60s react-query cache. Sourced by Sidebar, BottomNav,
 * and (for parity) any other nav surface that needs counts.
 *
 * Returns:
 *  - messagesUnread     — communications addressed to me, not yet read
 *  - notificationsUnread — derived from <NotificationsProvider> (already shared)
 *  - capturesPending     — quick-captures pending triage (re-uses existing hook)
 *  - casesPending        — case_requests with status='pending'
 *  - inboxAllUnread      — admin-only: captures awaiting triage across all users
 *
 * De-duplication contract: every badge counts a row exactly once across the
 * whole navigation. Messages = conversations addressed to me; Notifications =
 * my unread notification rows; Inbox = my next actions + my pending captures;
 * Submitted Cases = pending case requests; Inbox — All Users = everyone's
 * pending captures. No row is represented in two badges.
 */
import { useEffect } from 'react';
import { EXCLUDE_ESTIMATES } from '@/lib/invoice-scope';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { useNotifications } from '@/hooks/useNotifications';
import { usePendingCaptureCount } from '@/hooks/useQuickCaptures';
import { useRole } from '@/hooks/useRole';
import { commKey, getAllReadMap, subscribeReadChanges } from '@/lib/comm-read-state';

export interface NavCounts {
  messagesUnread: number;
  notificationsUnread: number;
  capturesPending: number;
  casesPending: number;
  inboxAllUnread: number;
  nextActionsCount: number;
  apptInboxCount: number;
  billingOpenCount: number;
  /** Draft invoices flagged awaiting_reception=true — receptionist inbox. */
  awaitingReceptionCount: number;
  /** Inventory items where current_stock <= min_stock (and not deleted). */
  lowStockCount: number;
  /** Pending external signup requests — admin badge. */
  pendingSignupRequests: number;
  /** Open identity reviews — application administrator only. */
  identityReviewsOpen: number;
}

export function useNavCounts(): NavCounts {
  const { user } = useAuth();
  const { unreadCount: notificationsUnread } = useNotifications();
  const { data: capturesPending = 0 } = usePendingCaptureCount();
  const { isAdmin } = useRole();
  const qc = useQueryClient();

  const { data: identityReviewsOpen = 0 } = useQuery({
    queryKey: ['nav-counts', 'identity-reviews', user?.id],
    enabled: !!user && isAdmin,
    staleTime: 30_000,
    refetchInterval: 60_000,
    queryFn: async () => {
      const { count, error } = await supabase
        .from('identity_review_queue')
        .select('id', { count: 'exact', head: true })
        .eq('status', 'open');
      if (error) throw error;
      return count ?? 0;
    },
  });

  const { data: casesPending = 0 } = useQuery({
    queryKey: ['nav-counts', 'cases-pending'],
    enabled: !!user,
    staleTime: 60_000,
    queryFn: async () => {
      const { count } = await supabase
        .from('case_requests')
        .select('id', { count: 'exact', head: true })
        .eq('status', 'pending')
        .eq('is_deleted', false);
      return count || 0;
    },
  });

  // Open invoices needing attention (sent / partially_paid / overdue).
  // RLS scopes which rows the user sees, so the count is naturally per-user.
  const { data: billingOpenCount = 0 } = useQuery({
    queryKey: ['nav-counts', 'billing-open', user?.id],
    enabled: !!user,
    staleTime: 60_000,
    queryFn: async () => {
      const { count } = await supabase
        .from('invoices')
        .select('id', { count: 'exact', head: true })
        .in('status', ['sent', 'partially_paid', 'overdue'])
        .eq('is_deleted', false)
        .or(EXCLUDE_ESTIMATES);
      return count || 0;
    },
  });

  // Draft invoices forwarded from clinical execution that reception still
  // needs to finalise. Drives a dedicated nav badge for receptionists.
  const { data: awaitingReceptionCount = 0 } = useQuery({
    queryKey: ['nav-counts', 'awaiting-reception', user?.id],
    enabled: !!user,
    staleTime: 60_000,
    queryFn: async () => {
      const { count } = await supabase
        .from('invoices')
        .select('id', { count: 'exact', head: true })
        .eq('status', 'draft')
        .eq('awaiting_reception', true)
        .eq('is_deleted', false)
        .or(EXCLUDE_ESTIMATES);
      return count || 0;
    },
  });

  // Inventory items at or below their reorder threshold. Powers the
  // Inventory sidebar badge so stock-outs are visible at a glance.
  const { data: lowStockCount = 0 } = useQuery({
    queryKey: ['nav-counts', 'low-stock'],
    enabled: !!user,
    staleTime: 60_000,
    queryFn: async () => {
      // No native column-vs-column filter — pull the small projection and count client-side.
      const { data } = await supabase
        .from('inventory_items')
        .select('current_stock, min_stock, is_deleted')
        .eq('is_deleted', false)
        .limit(1000);
      if (!data) return 0;
      return (data as { current_stock: number; min_stock: number }[])
        .filter((r) => Number(r.current_stock) <= Number(r.min_stock)).length;
    },
  });

  const { data: messagesUnread = 0 } = useQuery({
    queryKey: ['nav-counts', 'messages-unread', user?.id],
    enabled: !!user,
    staleTime: 30_000,
    queryFn: async () => {
      if (!user) return 0;
      // Pull recent comms once; partition into direct + scoped, compare against
      // the unified read store.
      const { data } = await supabase
        .from('communications')
        .select('id, case_id, recipient_ids, sender_id, related_type, related_id, created_at, type')
        .neq('sender_id', user.id)
        .not('type', 'in', '(state_change,event,system,audit)')
        .order('created_at', { ascending: false })
        .limit(500);
      if (!data) return 0;
      const readMap = getAllReadMap(user.id);
      const seenKeys = new Set<string>();
      let unread = 0;
      for (const c of data as any[]) {
        const isDirect = !c.case_id;
        if (isDirect) {
          const recipients = Array.isArray(c.recipient_ids) ? c.recipient_ids : [];
          if (!recipients.includes(user.id)) continue;
        }
        const key = commKey({
          isDirect,
          caseId: c.case_id,
          relatedType: c.related_type,
          relatedId: c.related_id,
        });
        if (seenKeys.has(key)) continue; // count one per conversation
        seenKeys.add(key);
        const readAt = readMap[key];
        if (!readAt || new Date(c.created_at) > new Date(readAt)) unread += 1;
      }
      return unread;
    },
  });

  // Inbox — All Users: captures awaiting triage across EVERY user, which is
  // exactly what /inbox?view=all renders. It deliberately does NOT count
  // case_requests — those are already counted once on Submitted Cases.
  const { data: inboxAllUnread = 0 } = useQuery({
    queryKey: ['nav-counts', 'inbox-all'],
    enabled: !!user && isAdmin,
    staleTime: 60_000,
    queryFn: async () => {
      const { count } = await supabase
        .from('quick_captures')
        .select('id', { count: 'exact', head: true })
        .eq('status', 'pending');
      return count || 0;
    },
  });

  // Pending signup requests — admins only. Drives the badge on
  // /admin/signup-requests even when admin-notifications are muted.
  const { data: pendingSignupRequests = 0 } = useQuery({
    queryKey: ['nav-counts', 'pending-signup-requests'],
    enabled: !!user && isAdmin,
    staleTime: 60_000,
    queryFn: async () => {
      const { count } = await supabase
        .from('signup_requests')
        .select('id', { count: 'exact', head: true })
        .in('status', ['pending', 'info_requested']);
      return count || 0;
    },
  });

  // Appointments inbox count: pending_confirmation appointments + open
  // change-requests + open booking-requests. Drives the sidebar badge so
  // staff see at a glance that the appointments module needs attention.
  const { data: apptInboxCount = 0 } = useQuery({
    queryKey: ['nav-counts', 'appt-inbox'],
    enabled: !!user,
    staleTime: 30_000,
    queryFn: async () => {
      const [appts, changes, bookings] = await Promise.all([
        supabase
          .from('appointments')
          .select('id', { count: 'exact', head: true })
          .eq('status', 'pending_confirmation')
          .eq('is_deleted', false),
        supabase
          .from('appointment_change_requests')
          .select('id', { count: 'exact', head: true })
          .in('status', ['pending', 'counter_proposed']),
        supabase
          .from('booking_requests')
          .select('id', { count: 'exact', head: true })
          .eq('status', 'pending'),
      ]);
      return (appts.count || 0) + (changes.count || 0) + (bookings.count || 0);
    },
  });

  const { data: nextActionsCount = 0 } = useQuery({
    queryKey: ['nav-counts', 'next-actions', user?.id],
    enabled: !!user,
    staleTime: 60_000,
    queryFn: async () => {
      const { data } = await supabase.rpc('get_my_inbox', { _limit: 100 });
      return Array.isArray(data) ? data.length : 0;
    },
  });

  // Single combined channel — invalidates the related queries on writes.
  // Channel name includes a random suffix so multiple consumers (Sidebar + BottomNav + Bell)
  // don't share the same channel instance, which would trigger
  // "cannot add postgres_changes callbacks after subscribe()".
  useEffect(() => {
    if (!user) return;
    const channel = supabase
      .channel(`nav-counts-${user.id}-${Math.random().toString(36).slice(2, 10)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'case_requests' }, () => {
        qc.invalidateQueries({ queryKey: ['nav-counts', 'cases-pending'] });
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'quick_captures' }, () => {
        qc.invalidateQueries({ queryKey: ['nav-counts', 'inbox-all'] });
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'communications' }, () => {
        qc.invalidateQueries({ queryKey: ['nav-counts', 'messages-unread', user.id] });
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'tasks' }, () => {
        qc.invalidateQueries({ queryKey: ['nav-counts', 'next-actions', user.id] });
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'journey_steps' }, () => {
        qc.invalidateQueries({ queryKey: ['nav-counts', 'next-actions', user.id] });
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'appointments' }, () => {
        qc.invalidateQueries({ queryKey: ['nav-counts', 'appt-inbox'] });
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'appointment_change_requests' }, () => {
        qc.invalidateQueries({ queryKey: ['nav-counts', 'appt-inbox'] });
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'booking_requests' }, () => {
        qc.invalidateQueries({ queryKey: ['nav-counts', 'appt-inbox'] });
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'invoices' }, () => {
        qc.invalidateQueries({ queryKey: ['nav-counts', 'billing-open', user.id] });
        qc.invalidateQueries({ queryKey: ['nav-counts', 'awaiting-reception', user.id] });
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'receipts' }, () => {
        qc.invalidateQueries({ queryKey: ['nav-counts', 'billing-open', user.id] });
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'inventory_items' }, () => {
        qc.invalidateQueries({ queryKey: ['nav-counts', 'low-stock'] });
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'inventory_transactions' }, () => {
        qc.invalidateQueries({ queryKey: ['nav-counts', 'low-stock'] });
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'signup_requests' }, () => {
        qc.invalidateQueries({ queryKey: ['nav-counts', 'pending-signup-requests'] });
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'identity_review_queue' }, () => {
        qc.invalidateQueries({ queryKey: ['nav-counts', 'identity-reviews', user.id] });
      })
      .subscribe();
    return () => { supabase.removeChannel(channel); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  // Refresh when the user marks a conversation as read in Messages / Hub.
  useEffect(() => {
    if (!user) return;
    return subscribeReadChanges(() => {
      qc.invalidateQueries({ queryKey: ['nav-counts', 'messages-unread', user.id] });
    });
  }, [user?.id, qc]);

  return {
    messagesUnread,
    notificationsUnread,
    capturesPending,
    casesPending,
    inboxAllUnread,
    nextActionsCount,
    apptInboxCount,
    billingOpenCount,
    awaitingReceptionCount,
    lowStockCount,
    pendingSignupRequests,
    identityReviewsOpen: isAdmin ? identityReviewsOpen : 0,
  };
}
