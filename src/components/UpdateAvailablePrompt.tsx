import { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { onUpdateAvailable, applyPendingUpdate, registerAppServiceWorker } from '@/lib/pwa';
import { installNetSensor } from '@/lib/net-sensor';

/**
 * Registers the offline shell worker and surfaces a new deploy as an explicit
 * prompt. The worker never swaps itself mid-session — the user chooses when to
 * reload, so a half-filled form is never thrown away.
 */
export default function UpdateAvailablePrompt() {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    // In-page half of the network sensor: hard timeouts + failure reporting
    // work even where the service worker refuses to register (dev, preview).
    installNetSensor();
    registerAppServiceWorker();
    return onUpdateAvailable(() => setReady(true));
  }, []);

  if (!ready) return null;

  return (
    <div className="fixed inset-x-2 bottom-2 z-[80] mx-auto max-w-sm rounded-xl border bg-card p-3 shadow-lg pb-safe">
      <div className="flex items-start gap-3">
        <div className="mt-0.5 rounded-lg bg-primary/10 p-2">
          <RefreshCw className="h-4 w-4 text-primary" aria-hidden />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium">Update available</p>
          <p className="text-xs text-muted-foreground">
            A newer version of the app is ready. Reload when you're at a safe point.
          </p>
          <div className="mt-2 flex gap-2">
            <Button size="sm" className="h-8 text-xs" onClick={() => void applyPendingUpdate()}>
              Reload now
            </Button>
            <Button size="sm" variant="ghost" className="h-8 text-xs" onClick={() => setReady(false)}>
              Later
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}