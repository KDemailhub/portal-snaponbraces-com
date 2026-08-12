import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation } from '@/lib/router-compat';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Monitor, Loader2 } from 'lucide-react';

/**
 * SessionGuard enforces single-session per user.
 *
 * Hardening (2026-08): presence-only enforcement was unreliable — it required
 * every device to hold a live realtime socket, so it worked "sometimes". The
 * source of truth is now the `active_sessions` row for the user:
 *   - whichever session_id is in that row owns the app
 *   - the owning session heartbeats `claimed_at` so a crashed/closed device
 *     goes stale and the next login can silently take over
 *   - any session that is not the owner shows the choice dialog
 *   - "Use this device" writes the claim; every other session sees the row
 *     change (realtime, plus a re-check on focus) and steps down
 * Public/unauthenticated routes are never guarded.
 */
/** A claim older than this is considered abandoned (closed tab, dead device). */
const STALE_MS = 90_000;
const HEARTBEAT_MS = 30_000;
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

/**
 * One claim per browser, not per tab: tabs of the same browser share this id
 * (persisted in localStorage) so opening a second tab never triggers the
 * "another session" dialog — only a genuinely different browser/device does.
 */
function browserSessionId(): string {
  const KEY = 'inkd.session-id';
  try {
    const existing = localStorage.getItem(KEY);
    if (existing) return existing;
    const fresh = crypto.randomUUID();
    localStorage.setItem(KEY, fresh);
    return fresh;
  } catch {
    return crypto.randomUUID();
  }
}

export default function SessionGuard({ children }: { children: React.ReactNode }) {
  const { user, signOut } = useAuth();
  const location = useLocation();
  const [showKicked, setShowKicked] = useState(false);
  const [claiming, setClaiming] = useState(false);
  const sessionId = useRef(typeof window === 'undefined' ? '' : browserSessionId());

  const publicRoute = isPublicRoute(location.pathname);

  const claim = useCallback(async () => {
    if (!user) return;
    if (!sessionId.current) sessionId.current = browserSessionId();
    await supabase.from('active_sessions').upsert({
      user_id: user.id,
      session_id: sessionId.current,
      claimed_at: new Date().toISOString(),
      user_agent: typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 200) : null,
    }, { onConflict: 'user_id' });
  }, [user?.id]);

  /** Read the owning session and decide whether this one may keep working. */
  const reconcile = useCallback(async () => {
    if (!user) return;
    if (!sessionId.current) sessionId.current = browserSessionId();
    const { data, error } = await supabase
      .from('active_sessions')
      .select('session_id, claimed_at')
      .eq('user_id', user.id)
      .maybeSingle();
    if (error) return; // never lock the user out because of a read failure
    if (!data) { await claim(); setShowKicked(false); return; }
    if (data.session_id === sessionId.current) { setShowKicked(false); return; }
    const age = Date.now() - new Date(data.claimed_at).getTime();
    if (age > STALE_MS) { await claim(); setShowKicked(false); return; }
    setShowKicked(true);
  }, [user?.id, claim]);

  useEffect(() => {
    if (!user || publicRoute) return;
    let cancelled = false;

    void reconcile();

    const channel = supabase
      .channel(`active-session:${user.id}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'active_sessions', filter: `user_id=eq.${user.id}` },
        (payload) => {
          if (cancelled) return;
          const next = (payload.new ?? {}) as { session_id?: string };
          if (!next.session_id) return;
          if (next.session_id === sessionId.current) { setShowKicked(false); setClaiming(false); }
          else { setClaiming(false); setShowKicked(true); }
        },
      )
      .subscribe();

    // Heartbeat keeps this claim fresh; focus/visibility re-checks cover
    // devices that were asleep or offline when the claim changed.
    const beat = window.setInterval(() => {
      if (cancelled) return;
      void (async () => {
        const { data } = await supabase
          .from('active_sessions')
          .select('session_id')
          .eq('user_id', user.id)
          .maybeSingle();
        if (cancelled) return;
        if (data?.session_id === sessionId.current) await claim();
        else if (data?.session_id) setShowKicked(true);
      })();
    }, HEARTBEAT_MS);

    const onFocus = () => { if (!cancelled) void reconcile(); };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);

    return () => {
      cancelled = true;
      window.clearInterval(beat);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
      supabase.removeChannel(channel);
    };
  }, [user?.id, publicRoute, reconcile, claim]);

  const handleSignOut = async () => {
    setShowKicked(false);
    // Release the claim so the next login on this account is not made to wait
    // for the stale window to elapse.
    try {
      if (user) await supabase.from('active_sessions').delete().eq('user_id', user.id).eq('session_id', sessionId.current);
    } catch { /* noop */ }
    await signOut();
  };

  /** Keep working here and sign every other device/tab out of the app. */
  const handleClaim = async () => {
    setClaiming(true);
    try { await claim(); } catch { /* noop */ }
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
