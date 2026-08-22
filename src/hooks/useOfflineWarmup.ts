/**
 * useOfflineWarmup — fires the Tier C cache warm-up once per session per user.
 *
 * Mounted once by the authenticated shell (src/routes/_shell.tsx). The heavy
 * rules live in src/lib/offline-warmup.ts; this hook only decides WHEN:
 *  - a real (non-impersonated) user is signed in and scope has resolved,
 *  - the connection sensor says 'online' (an offline-at-sign-in device warms
 *    on the first transition back to online instead),
 *  - and the browser is idle — sign-in paint always wins over caching.
 */
import { useEffect } from 'react';
import { useAuth } from '@/hooks/useAuth';
import { useImpersonation } from '@/hooks/useImpersonation';
import { useUserScope } from '@/hooks/useUserScope';
import { useConnectionState } from '@/hooks/useConnectionStatus';
import { warmOfflineCache } from '@/lib/offline-warmup';

export function useOfflineWarmup() {
  const { user } = useAuth();
  const { isImpersonating } = useImpersonation();
  const { isAdmin, canAccessPatient, loading: scopeLoading } = useUserScope();
  const connection = useConnectionState();

  useEffect(() => {
    if (!user || isImpersonating || scopeLoading) return;
    if (connection !== 'online') return;

    let cancelled = false;
    const go = () => {
      if (!cancelled) void warmOfflineCache({ userId: user.id, isAdmin, canAccessPatient });
    };

    let idleId: number | null = null;
    let timerId: ReturnType<typeof setTimeout> | null = null;
    if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
      idleId = window.requestIdleCallback(go, { timeout: 5000 });
    } else {
      timerId = setTimeout(go, 2500);
    }
    return () => {
      cancelled = true;
      if (idleId !== null) window.cancelIdleCallback(idleId);
      if (timerId !== null) clearTimeout(timerId);
    };
  }, [user, isImpersonating, scopeLoading, connection, isAdmin, canAccessPatient]);
}
