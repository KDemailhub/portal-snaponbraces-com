import { useEffect, useRef, useState } from 'react';
import { useLocation } from '@/lib/router-compat';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Monitor, Loader2 } from 'lucide-react';

/**
 * SessionGuard enforces single-session per user.
 * Uses BroadcastChannel (same browser) + Supabase Presence (cross-device).
 *
 * Hardening (2026-05): the previous version kicked itself on HMR / route
 * remounts because a new sessionId raced the lingering presence record from
 * the prior mount. We now:
 *   - skip guarding entirely on public/unauthenticated routes
 *   - apply a 2s grace window after subscribe before treating joins as a kick
 *   - ignore presence joins that occur while the tab is hidden
 *   - dedupe BroadcastChannel by tabId
 */
const PUBLIC_ROUTE_PREFIXES = [
  '/auth',
  '/reset-password',
  '/journey/',
  '/phase/',
  '/plan/',
  '/report/',
  '/book/',
  '/booking/',
  '/companion/',
  '/portal/',
  '/consent/',
  '/unsubscribe',
  '/email-unsubscribe',
  '/install',
  '/snap/',
  '/aligner/confirm',
];

function isPublicRoute(pathname: string): boolean {
  return PUBLIC_ROUTE_PREFIXES.some((p) => pathname === p.replace(/\/$/, '') || pathname.startsWith(p));
}

export default function SessionGuard({ children }: { children: React.ReactNode }) {
  const { user, signOut } = useAuth();
  const location = useLocation();
  const [showKicked, setShowKicked] = useState(false);
  const [claiming, setClaiming] = useState(false);
  const sessionId = useRef(crypto.randomUUID());
  const tabId = useRef(crypto.randomUUID());
  const subscribedAtRef = useRef<number>(0);
  const channelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const bcRef = useRef<BroadcastChannel | null>(null);

  const publicRoute = isPublicRoute(location.pathname);

  useEffect(() => {
    if (!user || publicRoute) return;

    let cancelled = false;

    // --- BroadcastChannel for same-browser tabs ---
    let bc: BroadcastChannel | null = null;
    try {
      bc = new BroadcastChannel(`session-guard-${user.id}`);
      bcRef.current = bc;
      bc.postMessage({ type: 'new_session', sessionId: sessionId.current, tabId: tabId.current });

      bc.onmessage = (event) => {
        // Another tab claimed the single active session — this one steps down.
        if (event.data?.type === 'claim' && event.data.tabId !== tabId.current) {
          setClaiming(false);
          setShowKicked(true);
          return;
        }
        if (
          event.data?.type === 'new_session' &&
          event.data.tabId !== tabId.current &&
          event.data.sessionId !== sessionId.current
        ) {
          // Ignore if this tab is hidden — likely a background reconciliation
          if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
          setShowKicked(true);
        }
      };
    } catch {
      // BroadcastChannel not supported
    }

    // --- Supabase Presence for cross-device ---
    const channel = supabase.channel(`session:${user.id}`, {
      config: { presence: { key: sessionId.current } },
    });

    channel
      .on('presence', { event: 'join' }, ({ key }) => {
        if (key === sessionId.current) return;
        // Grace window: ignore joins for first 2s — these are stale presence
        // records from a prior tab/HMR reconciliation, not real new logins.
        if (Date.now() - subscribedAtRef.current < 2000) return;
        if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
        setShowKicked(true);
      })
      // Cross-device claim: whichever session claims becomes the active one,
      // every other session for this user is asked to step down.
      .on('broadcast', { event: 'claim' }, ({ payload }) => {
        if (payload?.sessionId === sessionId.current) return;
        setClaiming(false);
        setShowKicked(true);
      })
      .subscribe(async (status) => {
        if (status === 'SUBSCRIBED') {
          subscribedAtRef.current = Date.now();
          try { await channel.untrack(); } catch { /* noop */ }
          await channel.track({ session_id: sessionId.current, joined_at: new Date().toISOString() });
          // The session that just arrived never receives a `join` event for
          // sessions that were already present — those come through the
          // initial presence sync, which lands inside the grace window. So we
          // explicitly inspect presence state once after tracking: if any
          // other session for this user is present, this new tab/device also
          // gets the choice dialog ("Use this device" / "Sign out here").
          window.setTimeout(() => {
            if (cancelled) return;
            try {
              const state = channel.presenceState() as Record<string, unknown>;
              const others = Object.keys(state).filter((k) => k !== sessionId.current);
              if (others.length > 0) setShowKicked(true);
            } catch { /* noop */ }
          }, 1200);
        }
      });

    channelRef.current = channel;

    return () => {
      cancelled = true;
      bc?.close();
      if (bcRef.current === bc) bcRef.current = null;
      try { channel.untrack(); } catch { /* noop */ }
      supabase.removeChannel(channel);
    };
  }, [user?.id, publicRoute]);

  const handleSignOut = async () => {
    setShowKicked(false);
    await signOut();
  };

  /** Keep working here and sign every other device/tab out of the app. */
  const handleClaim = async () => {
    setClaiming(true);
    const payload = { sessionId: sessionId.current, tabId: tabId.current, at: new Date().toISOString() };
    try { bcRef.current?.postMessage({ type: 'claim', ...payload }); } catch { /* noop */ }
    try {
      await channelRef.current?.send({ type: 'broadcast', event: 'claim', payload });
    } catch { /* noop */ }
    // Fresh grace window so the presence reconciliation that follows the
    // other sessions dropping does not immediately re-kick this tab.
    subscribedAtRef.current = Date.now();
    try { await channelRef.current?.track({ session_id: sessionId.current, joined_at: payload.at }); } catch { /* noop */ }
    setClaiming(false);
    setShowKicked(false);
  };

  return (
    <>
      {children}
      <Dialog open={showKicked} onOpenChange={() => {}}>
        <DialogContent className="sm:max-w-sm" onInteractOutside={(e) => e.preventDefault()}>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-sm">
              <Monitor className="w-4 h-4" /> Another session detected
            </DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            Your account is signed in on another device or tab. Only one session can be active at a time —
            keep working here (the other sessions will be asked to step down), or sign out of this one.
          </p>
          <DialogFooter className="flex-col gap-2 sm:flex-row">
            <Button size="sm" variant="outline" onClick={handleSignOut} disabled={claiming}>Sign out here</Button>
            <Button size="sm" onClick={handleClaim} disabled={claiming}>
              {claiming ? <><Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" /> Activating…</> : 'Use this device'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
