import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation } from '@/lib/router-compat';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Monitor, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { isAppBusy, onBusyChange } from '@/lib/busy-signal';
import { deviceSessionId, describeDevice, otherLiveDevices } from '@/lib/device-session';
import { signOutOtherDevices } from '@/lib/auth-sessions.functions';

/**
 * SessionGuard — a NOTICE about other devices, not a lock (2026-09).
 *
 * What it used to do: one browser "owned" the account and every other browser
 * got a non-dismissible dialog. Nothing in the product depends on a single
 * session — there is no seat or licence logic — so that lock cost clinicians
 * their work in order to protect only against a shared password. Worse, its
 * "sign out the other device" button merely rewrote our own row: the other
 * browser kept a valid login.
 *
 * What it does now:
 *   - each device keeps its OWN live record; a laptop and an operatory machine
 *     both work at the same time and neither is ever blocked
 *   - abandoned records expire in the database, so they stop being "a device"
 *   - the notice is dismissible (button, Escape, click away) and unmounted
 *     unless shown, so it can never swallow a click
 *   - it never appears while a save is in flight; it waits until the app is idle
 *   - it appears at most once per browser session per other device
 *   - "Sign out other devices" now really revokes the other logins server-side
 *
 * Public/unauthenticated routes are never touched.
 */
const HEARTBEAT_MS = 60_000;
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

/** Remember which other device we have already mentioned in this browser session. */
function alreadyTold(otherId: string): boolean {
  try { return sessionStorage.getItem('inkd.session-notice') === otherId; } catch { return false; }
}
function rememberTold(otherId: string) {
  try { sessionStorage.setItem('inkd.session-notice', otherId); } catch { /* noop */ }
}

interface OtherDevice { session_id: string; user_agent: string | null }

export default function SessionGuard({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const location = useLocation();
  const [other, setOther] = useState<OtherDevice | null>(null);
  const [working, setWorking] = useState(false);
  const deviceId = useRef(typeof window === 'undefined' ? '' : deviceSessionId());
  /** Set when a notice was due while a save was in flight; shown once idle. */
  const deferred = useRef<OtherDevice | null>(null);

  const publicRoute = isPublicRoute(location.pathname);

  /** Register/refresh THIS device. One row per device, never overwriting another. */
  const heartbeat = useCallback(async () => {
    if (!user) return;
    if (!deviceId.current) deviceId.current = deviceSessionId();
    await supabase.from('active_sessions').upsert({
      user_id: user.id,
      session_id: deviceId.current,
      user_agent: typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 200) : null,
    }, { onConflict: 'user_id,session_id' });
    // Tidy our own expired rows (an old private-mode id, a cleared browser).
    await supabase
      .from('active_sessions')
      .delete()
      .eq('user_id', user.id)
      .lt('expires_at', new Date().toISOString());
  }, [user?.id]);

  /** Queue the notice; hold it back until nothing is being saved. */
  const notice = useCallback((row: OtherDevice) => {
    if (alreadyTold(row.session_id)) return;
    if (isAppBusy()) { deferred.current = row; return; }
    rememberTold(row.session_id);
    setOther(row);
  }, []);

  /** Read the live device rows. Never blocks — it only decides whether to mention it. */
  const reconcile = useCallback(async () => {
    if (!user) return;
    if (!deviceId.current) deviceId.current = deviceSessionId();
    const { data, error } = await supabase
      .from('active_sessions')
      .select('session_id, user_agent, expires_at')
      .eq('user_id', user.id)
      .limit(50);
    if (error) return; // a failed read must never interrupt anyone
    const others = otherLiveDevices(data, deviceId.current);
    const first = others[0];
    if (first) notice({ session_id: first.session_id, user_agent: first.user_agent });
  }, [user?.id, notice]);

  useEffect(() => {
    if (!user || publicRoute) return;
    let cancelled = false;

    void heartbeat().then(() => { if (!cancelled) return reconcile(); });

    const channel = supabase
      .channel(`active-session:${user.id}`)
      // INSERT catches a brand-new device; UPDATE catches a device whose record
      // had expired and came back to life on its own heartbeat.
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'active_sessions', filter: `user_id=eq.${user.id}` },
        (payload) => {
          if (cancelled) return;
          if (payload.eventType !== 'INSERT' && payload.eventType !== 'UPDATE') return;
          const next = (payload.new ?? {}) as {
            session_id?: string;
            user_agent?: string | null;
            expires_at?: string;
          };
          if (!next.session_id || next.session_id === deviceId.current) return;
          if (next.expires_at && new Date(next.expires_at).getTime() <= Date.now()) return;
          notice({ session_id: next.session_id, user_agent: next.user_agent ?? null });
        },
      )
      .subscribe();

    // Keep our own record fresh so this device is not treated as abandoned.
    const beat = window.setInterval(() => { if (!cancelled) void heartbeat(); }, HEARTBEAT_MS);

    // A notice held back during a save is released the moment the app is idle.
    const offBusy = onBusyChange(() => {
      if (cancelled || isAppBusy()) return;
      const pending = deferred.current;
      if (!pending) return;
      deferred.current = null;
      notice(pending);
    });

    const onFocus = () => { if (!cancelled) void heartbeat(); };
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
  }, [user?.id, publicRoute, reconcile, heartbeat, notice]);

  /** Real revocation at the auth server — the other login stops working. */
  const handleSignOutOthers = async () => {
    setWorking(true);
    try {
      await signOutOtherDevices({ data: { keepSessionId: deviceId.current } });
      await heartbeat(); // re-register this device straight away
      toast.success('Signed out everywhere else', {
        description: 'Other devices will need to sign in again. This one stays open.',
      });
      setOther(null);
    } catch {
      toast.error("Couldn't sign the other devices out", {
        description: 'Nothing changed. Check your connection and try again.',
      });
    } finally {
      setWorking(false);
    }
  };

  return (
    <>
      {children}
      {/* Unmounted unless shown: it can never sit invisibly over the page. */}
      {other && (
        <Dialog open onOpenChange={(v) => { if (!v && !working) setOther(null); }}>
          <DialogContent className="sm:max-w-sm">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-sm">
                <Monitor className="w-4 h-4" /> Also open on another device
              </DialogTitle>
            </DialogHeader>
            <p className="text-sm text-muted-foreground">
              You&apos;re also signed in on {describeDevice(other.user_agent)}. Carry on here — both
              stay usable. If that wasn&apos;t you, sign the others out.
            </p>
            <DialogFooter className="flex-col gap-2 sm:flex-row">
              <Button size="sm" variant="outline" onClick={() => setOther(null)} disabled={working}>
                Dismiss
              </Button>
              <Button size="sm" onClick={handleSignOutOthers} disabled={working}>
                {working ? <><Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" /> Working…</> : 'Sign out other devices'}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
