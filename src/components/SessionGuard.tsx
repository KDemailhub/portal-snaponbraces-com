import { useEffect, useRef, useState } from 'react';
import { useLocation } from '@/lib/router-compat';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Monitor } from 'lucide-react';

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
  const sessionId = useRef(crypto.randomUUID());
  const tabId = useRef(crypto.randomUUID());
  const subscribedAtRef = useRef<number>(0);
  const channelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);

  const publicRoute = isPublicRoute(location.pathname);

  useEffect(() => {
    if (!user || publicRoute) return;

    // --- BroadcastChannel for same-browser tabs ---
    let bc: BroadcastChannel | null = null;
    try {
      bc = new BroadcastChannel(`session-guard-${user.id}`);
      bc.postMessage({ type: 'new_session', sessionId: sessionId.current, tabId: tabId.current });

      bc.onmessage = (event) => {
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
      .subscribe(async (status) => {
        if (status === 'SUBSCRIBED') {
          subscribedAtRef.current = Date.now();
          try { await channel.untrack(); } catch { /* noop */ }
          await channel.track({ session_id: sessionId.current, joined_at: new Date().toISOString() });
        }
      });

    channelRef.current = channel;

    return () => {
      bc?.close();
      try { channel.untrack(); } catch { /* noop */ }
      supabase.removeChannel(channel);
    };
  }, [user?.id, publicRoute]);

  const handleSignOut = async () => {
    setShowKicked(false);
    await signOut();
  };

  return (
    <>
      {children}
      <Dialog open={showKicked} onOpenChange={() => {}}>
        <DialogContent className="sm:max-w-sm" onInteractOutside={(e) => e.preventDefault()}>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-sm">
              <Monitor className="w-4 h-4" /> Session Expired
            </DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            Your account has been signed in from another device or tab. To protect your data, only one active session is allowed at a time.
          </p>
          <DialogFooter>
            <Button size="sm" onClick={handleSignOut}>Sign Out</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
