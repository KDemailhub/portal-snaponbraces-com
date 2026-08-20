import { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { registerAppServiceWorker } from '@/lib/sw-register';

/**
 * Registers the app-shell worker and, when a new version is waiting, offers an
 * explicit reload. Nothing swaps under a half-filled form: the worker is built
 * with skipWaiting false, so the new code only takes over when this is clicked.
 */
export default function ServiceWorkerUpdatePrompt() {
  const [reload, setReload] = useState<(() => void) | null>(null);

  useEffect(() => {
    void registerAppServiceWorker((doReload) => setReload(() => doReload));
  }, []);

  if (!reload) return null;

  return (
    <div className="fixed bottom-4 left-4 z-[70] flex items-center gap-3 rounded-lg border bg-card px-3 py-2 shadow-lg">
      <span className="text-xs text-muted-foreground">A new version is available.</span>
      <Button size="sm" className="h-7 text-xs" onClick={() => reload()}>
        <RefreshCw className="mr-1 h-3 w-3" /> Reload
      </Button>
      <button
        className="text-xs text-muted-foreground underline"
        onClick={() => setReload(null)}
      >
        Later
      </button>
    </div>
  );
}
