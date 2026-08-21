import { useEffect, useRef, useState } from 'react';
import { Wifi, WifiOff, SignalLow } from 'lucide-react';
import { useConnectionState } from '@/hooks/useConnectionStatus';
import { cn } from '@/lib/utils';

/**
 * Connectivity indicator — THREE states (Tier C step 3).
 *
 * The service worker is the sensor, so this appears on the FIRST real failure
 * rather than after two 20s probes agreed. Sits at the TOP centre, is
 * click-through so it can never block toolbars or dialogs underneath.
 *
 *   offline  — reading works from the device copy, saving is refused
 *   degraded — the last real request did not complete in time; saving allowed,
 *              warned about, and the wait is capped
 *   online   — shown briefly on recovery, then dismissed
 */
export default function ConnectionPill() {
  const state = useConnectionState();
  const [visible, setVisible] = useState(false);
  const wasUnhealthyRef = useRef(false);

  useEffect(() => {
    if (state !== 'online') {
      wasUnhealthyRef.current = true;
      setVisible(true);
      // Offline/degraded are SUPPORTED states, so the indicator stays for the
      // whole stretch — it is the only cue that saves are refused or at risk.
      return;
    }
    if (wasUnhealthyRef.current) {
      setVisible(true);
      const t = setTimeout(() => setVisible(false), 2500);
      return () => clearTimeout(t);
    }
  }, [state]);

  if (!visible) return null;

  const text =
    state === 'offline' ? "Offline — you can read, but changes can't be saved"
    : state === 'degraded' ? 'Connection is slow — saving may not complete'
    : 'Back online';

  const title =
    state === 'offline' ? 'Offline — you can keep reading; saving is unavailable until you reconnect'
    : state === 'degraded' ? 'The last request did not complete in time. You can still save, but it may not go through; we stop waiting after 25 seconds.'
    : 'Back online';

  return (
    <div
      className={cn(
        'fixed top-2 left-1/2 -translate-x-1/2 z-[60] pointer-events-none',
        'flex items-center gap-1.5 rounded-full text-[11px] font-medium shadow-md border',
        'transition-all duration-300 px-2.5 py-1',
        state === 'online' && 'bg-primary/10 text-primary border-primary/30',
        state === 'degraded' && 'bg-amber-500/90 text-white border-amber-600',
        state === 'offline' && 'bg-destructive/90 text-destructive-foreground border-destructive',
      )}
      role="status"
      aria-live="polite"
      data-connection-state={state}
      title={title}
    >
      {state === 'online' ? <Wifi className="w-3 h-3" />
        : state === 'degraded' ? <SignalLow className="w-3 h-3" />
        : <WifiOff className="w-3 h-3" />}
      {text}
    </div>
  );
}
