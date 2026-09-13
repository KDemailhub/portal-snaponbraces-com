import { useCallback, useEffect, useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { ReadFailure } from '@/components/ui/read-failure';
import { Monitor, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { describeDevice, deviceSessionId } from '@/lib/device-session';
import { listMyDevices, type DeviceRow } from '@/lib/device-sessions.functions';
import { signOutOtherDevices } from '@/lib/auth-sessions.functions';

/**
 * "Where you are signed in" — the person's own devices, with a way to end the
 * others themselves instead of waiting for the notice to offer it.
 *
 * Uses the same live-device rule as the notice (expiry in the future, decided
 * in the database), so this list and the notice can never disagree.
 */
function seenAgo(at: string | null): string {
  if (!at) return 'just now';
  const mins = Math.round((Date.now() - new Date(at).getTime()) / 60000);
  if (!Number.isFinite(mins) || mins < 2) return 'active now';
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} h ago`;
  return `${Math.round(hours / 24)} d ago`;
}

export default function DeviceSessionsCard() {
  const [devices, setDevices] = useState<DeviceRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [working, setWorking] = useState(false);
  const thisDevice = typeof window === 'undefined' ? '' : deviceSessionId();

  const load = useCallback(async () => {
    setError(null);
    try {
      const result = await listMyDevices();
      setDevices(result.devices);
    } catch (e) {
      setDevices(null);
      setError(e instanceof Error ? e.message : 'Could not read your devices');
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const others = (devices ?? []).filter((d) => d.session_id !== thisDevice);

  const signOutOthers = async () => {
    setWorking(true);
    try {
      await signOutOtherDevices({ data: { keepSessionId: thisDevice } });
      toast.success('Signed out everywhere else', {
        description: 'The other devices will need to sign in again. This one stays open.',
      });
      await load();
    } catch {
      toast.error("Couldn't sign the other devices out", {
        description: 'Nothing changed. Check your connection and try again.',
      });
    } finally {
      setWorking(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base"><Monitor className="h-4 w-4" />Where you are signed in</CardTitle>
        <CardDescription>
          You can be signed in on more than one device — an operatory machine and a laptop both work.
          Anything you change records the device it came from.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {error ? (
          <ReadFailure what="your devices" detail={error} onRetry={() => void load()} />
        ) : devices === null ? (
          <Skeleton className="h-16 w-full" />
        ) : (
          <>
            <ul className="divide-y rounded-md border text-sm">
              {devices.map((d) => (
                <li key={d.session_id} className="flex items-center justify-between gap-3 p-3">
                  <span>
                    {d.session_id === thisDevice ? 'This device' : describeDevice(d.user_agent)}
                    {d.session_id === thisDevice && <span className="text-muted-foreground"> — you are here</span>}
                  </span>
                  <span className="text-muted-foreground">{seenAgo(d.last_seen_at)}</span>
                </li>
              ))}
              {devices.length === 0 && <li className="p-3 text-muted-foreground">No active devices recorded yet.</li>}
            </ul>
            {others.length > 0 && (
              <Button size="sm" variant="outline" onClick={signOutOthers} disabled={working}>
                {working ? <><Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />Working…</> : `Sign out other ${others.length === 1 ? 'device' : 'devices'}`}
              </Button>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
