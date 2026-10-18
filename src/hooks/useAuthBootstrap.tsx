/**
 * Central auth/role/scope bootstrap.
 *
 * Resolves session → role → assignments ONCE per (real or impersonated) user
 * and exposes them through a single React context. Every component that
 * previously called useRole() or useUserScope() now reads from this shared
 * snapshot — eliminating dozens of duplicate user_roles / user_assignments
 * round-trips on every page load.
 *
 * Realtime listeners on user_roles + user_assignments keep the snapshot fresh
 * without polling.
 */
import { createContext, useContext, useEffect, useMemo, useRef, useState, ReactNode, useCallback } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from './useAuth';
import { useImpersonation } from './useImpersonation';
import type { AppRole } from './useRole';
import type { UserAssignment } from '@/lib/access-control';
import { revalidateAccessFingerprint, enforceCacheOwner, clearOfflineCache, sweepExpiredSnapshots } from '@/lib/offline-cache';

interface BootstrapState {
  role: AppRole | null;
  assignments: UserAssignment[];
  loading: boolean;
  expired: boolean;
  expiresAt: string | null;
}

interface BootstrapContextValue extends BootstrapState {
  refresh: () => Promise<void>;
}

const initialState: BootstrapState = {
  role: null,
  assignments: [],
  loading: true,
  expired: false,
  expiresAt: null,
};

const BootstrapContext = createContext<BootstrapContextValue>({
  ...initialState,
  refresh: async () => {},
});

export function AuthBootstrapProvider({ children }: { children: ReactNode }) {
  const { user, loading: authLoading } = useAuth();
  const { isImpersonating, impersonatedUserId, impersonatedRole } = useImpersonation();

  const effectiveUserId = isImpersonating ? impersonatedUserId : user?.id;
  const [state, setState] = useState<BootstrapState>(initialState);
  const fetchSeq = useRef(0);

  const load = useCallback(async () => {
    const seq = ++fetchSeq.current;

    if (!user) {
      setState({ ...initialState, loading: false });
      return;
    }

    // Impersonation: trust the chosen role, still fetch assignments for scoping.
    if (isImpersonating && impersonatedRole && effectiveUserId) {
      const { data: assignments } = await supabase
        .from('user_assignments')
        .select('id, user_id, assignment_type, assignment_value, expires_at')
        .eq('user_id', effectiveUserId);
      if (seq !== fetchSeq.current) return;
      setState({
        role: impersonatedRole as AppRole,
        assignments: (assignments as UserAssignment[]) || [],
        loading: false,
        expired: false,
        expiresAt: null,
      });
      return;
    }

    // Real user: fetch role + assignments in parallel.
    const [roleRes, assignRes] = await Promise.all([
      supabase.from('user_roles').select('role').eq('user_id', user.id).limit(20),
      supabase
        .from('user_assignments')
        .select('id, user_id, assignment_type, assignment_value, expires_at')
        .eq('user_id', user.id),
    ]);
    if (seq !== fetchSeq.current) return;

    // A person may hold several roles (e.g. coordinator + clinic). Pick the
    // most capable one as the primary role instead of failing to 'user'.
    const held = ((roleRes.data as Array<{ role: string }> | null) ?? []).map((r) => r.role);
    const RANK = ['admin', 'coordinator', 'designer', 'production', 'accounts', 'sales', 'customer_agent', 'dispatch', 'lab', 'doctor', 'receptionist', 'clinic', 'user'];
    const primary = [...held].sort((a, b) => {
      const ia = RANK.indexOf(a); const ib = RANK.indexOf(b);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
    })[0];
    const role = (primary as AppRole) || 'user';
    const assignments = (assignRes.data as UserAssignment[]) || [];

    let expired = false;
    let expiresAt: string | null = null;
    if (role !== 'admin' && assignments.length > 0) {
      const now = new Date();
      expired = assignments.every((a) => a.expires_at && new Date(a.expires_at) < now);
      const validExpiries = assignments
        .filter((a) => a.expires_at)
        .map((a) => a.expires_at!)
        .sort();
      if (validExpiries.length > 0) expiresAt = validExpiries[0];
    }

    setState({ role, assignments, loading: false, expired, expiresAt });
  }, [user, isImpersonating, impersonatedRole, effectiveUserId]);

  // Initial + identity-change loader
  useEffect(() => {
    if (authLoading) return;
    load();
  }, [authLoading, load]);

  // Offline read-cache teardown (Tier C step 2). Runs BEFORE any screen can
  // replay a snapshot: a different owner on this device, or any change to the
  // caller's role/assignment/Circle shape, wipes the cache outright.
  useEffect(() => {
    if (authLoading) return;
    const uid = user?.id;
    if (!uid) { void clearOfflineCache(); return; }
    const reconnect = () => { void sweepExpiredSnapshots().then(() => revalidateAccessFingerprint(uid)); };
    void (async () => {
      await enforceCacheOwner(uid);
      await sweepExpiredSnapshots();
      await revalidateAccessFingerprint(uid);
    })();
    window.addEventListener('online', reconnect);
    return () => window.removeEventListener('online', reconnect);
  }, [authLoading, user]);

  // Realtime: keep role/assignments fresh without polling.
  useEffect(() => {
    if (!effectiveUserId) return;
    const channel = supabase
      .channel(`bootstrap-${effectiveUserId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'user_roles', filter: `user_id=eq.${effectiveUserId}` },
        () => { void revalidateAccessFingerprint(effectiveUserId); load(); }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'user_assignments', filter: `user_id=eq.${effectiveUserId}` },
        () => { void revalidateAccessFingerprint(effectiveUserId); load(); }
      )
      .on(
        'postgres_changes',
        // circle_members is polymorphic — a user membership is member_id = user id.
        { event: '*', schema: 'public', table: 'circle_members', filter: `member_id=eq.${effectiveUserId}` },
        () => { void revalidateAccessFingerprint(effectiveUserId); load(); }
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [effectiveUserId, load]);

  const value = useMemo<BootstrapContextValue>(
    () => ({ ...state, refresh: load }),
    [state, load]
  );

  return <BootstrapContext.Provider value={value}>{children}</BootstrapContext.Provider>;
}

export function useAuthBootstrap() {
  return useContext(BootstrapContext);
}
