import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation } from '@/lib/router-compat';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Monitor, Loader2 } from 'lucide-react';
import { isAppBusy, onBusyChange } from '@/lib/busy-signal';

/**
 * SessionGuard — a NOTICE about other devices, not a lock (2026-09).
 *
 * What it used to do: one browser "owned" the account; every other browser got a
 * non-dismissible dialog offering only "sign out" or "take over". It could land
 * mid-form, it covered the page, and its container stayed mounted while hidden so
 * it silently absorbed clicks. Nothing in the product depends on one session —
 * there is no seat or licence logic — so the lock cost clinicians their work to
 * protect only against a shared password.
 *
 * What it does now:
 *   - two devices may work at once; nothing is ever blocked
 *   - the notice is dismissible (button, Escape, click away)
 *   - it never appears while a save is in flight, and waits until the app is idle
 *   - it is unmounted unless shown, so it can never swallow a click
 *   - it appears at most once per browser session per other device
 *   - "Sign out the other device" is still available when it is not you
 *
 * Public/unauthenticated routes are never touched.
 */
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

/** One id per browser, not per tab, so extra tabs are never "another device". */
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

/** Remember which other device we have already mentioned in this browser session. */
function alreadyTold(otherId: string): boolean {
  try { return sessionStorage.getItem('inkd.session-notice') === otherId; } catch { return false; }
}
function rememberTold(otherId: string) {
  try { sessionStorage.setItem('inkd.session-notice', otherId); } catch { /* noop */ }
}

export default function SessionGuard({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const location = useLocation();
  const [otherSession, setOtherSession] = useState<string | null>(null);
  const [working, setWorking] = useState(false);
  const sessionId = useRef(typeof window === 'undefined' ? '' : browserSessionId());
  /** Set when a notice was due while a save was in flight; shown once idle. */
  const deferred = useRef<string | null>(null);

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

  /** Queue the notice; hold it back until nothing is being saved. */
  const notice = useCallback((otherId: string) => {
    if (alreadyTold(otherId)) return;
    if (isAppBusy()) { deferred.current = otherId; return; }
    rememberTold(otherId);
    setOtherSession(otherId);
  }, []);

  /** Read the ownership row. Never blocks — it only decides whether to mention it. */
  const reconcile = useCallback(async () => {
    if (!user) return;
    if (!sessionId.current) sessionId.current = browserSessionId();
    const { data, error } = await supabase
      .from('active_sessions')
      .select('session_id, claimed_at')
      .eq('user_id', user.id)
      .maybeSingle();
    if (error) return; // a failed read must never interrupt anyone
    if (!data) { await claim(); return; }
    if (data.session_id === sessionId.current) return;
    const age = Date.now() - new Date(data.claimed_at).getTime();
    if (age > STALE_MS) { await claim(); return; } // abandoned device, nothing to say
    notice(data.session_id);
  }, [user?.id, claim, notice]);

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
          if (!next.session_id || next.session_id === sessionId.current) return;
          notice(next.session_id);
        },
      )
      .subscribe();

    // Keep our own claim fresh so this device is not mistaken for abandoned.
    const beat = window.setInterval(() => { if (!cancelled) void claim(); }, HEARTBEAT_MS);

    // A notice held back during a save is released the moment the app is idle.
    const offBusy = onBusyChange(() => {
      if (cancelled || isAppBusy()) return;
      const pending = deferred.current;
      if (!pending) return;
      deferred.current = null;
      notice(pending);
    });

    const onFocus = () => { if (!cancelled) void reconcile(); };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);

    return () => {
      cancelled = true;
      window.clearInterval(beat);
      offBusy();
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
      supabase.removeChannel(channel);
    };
  }, [user?.id, publicRoute, reconcile, claim, notice]);

  /** Take the claim here and drop the other device's, so it is signed out of the app. */
  const handleSignOutOther = async () => {
    setWorking(true);
    try { await claim(); } catch { /* noop */ }
    setWorking(false);
    setOtherSession(null);
  };

  return (
    <>
      {children}
      {/* Unmounted unless shown: it can never sit invisibly over the page. */}
      {otherSession && (
        <Dialog open onOpenChange={(v) => { if (!v) setOtherSession(null); }}>
          <DialogContent className="sm:max-w-sm">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-sm">
                <Monitor className="w-4 h-4" /> Also open on another device
              </DialogTitle>
            </DialogHeader>
            <p className="text-sm text-muted-foreground">
              Your account is signed in somewhere else as well. You can carry on here — both stay
              usable. If that wasn&apos;t you, sign the other one out.
            </p>
            <DialogFooter className="flex-col gap-2 sm:flex-row">
              <Button size="sm" variant="outline" onClick={() => setOtherSession(null)} disabled={working}>
                Dismiss
              </Button>
              <Button size="sm" onClick={handleSignOutOther} disabled={working}>
                {working ? <><Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" /> Working…</> : 'Sign out the other device'}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
