import { useEffect, useRef, useState } from 'react';
import { Wifi, WifiOff } from 'lucide-react';
import { useConnectionStatus } from '@/hooks/useConnectionStatus';
import { cn } from '@/lib/utils';

/**
 * Connectivity indicator. Sits at the TOP centre, is click-through so it can
 * never block toolbars or dialogs underneath, and collapses to a small icon
 * after a few seconds so a long offline stretch is not a permanent banner.
 */
export default function ConnectionPill() {
  const online = useConnectionStatus();
  const [visible, setVisible] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const wasOfflineRef = useRef(false);

  useEffect(() => {
    if (!online) {
      wasOfflineRef.current = true;
      setVisible(true);
      // Offline is now a SUPPORTED state (the app shell opens without signal),
      // so the indicator stays visible for the whole offline stretch rather
      // than collapsing away — it is the only cue that saves are refused.
      setCollapsed(false);
      return;
    }
    if (wasOfflineRef.current) {
      setVisible(true);
      setCollapsed(false);
      const t = setTimeout(() => setVisible(false), 2500);
      return () => clearTimeout(t);
    }
  }, [online]);

  if (!visible) return null;

  return (
    <div
      className={cn(
        'fixed top-2 left-1/2 -translate-x-1/2 z-[60] pointer-events-none',
        'flex items-center gap-1.5 rounded-full text-[11px] font-medium shadow-md border',
        'transition-all duration-300',
        collapsed ? 'px-2 py-1' : 'px-2.5 py-1',
        online
          ? 'bg-primary/10 text-primary border-primary/30'
          : 'bg-destructive/90 text-destructive-foreground border-destructive'
      )}
      role="status"
      aria-live="polite"
      title={
        online
          ? 'Back online'
          : 'Offline — you can keep reading; saving is unavailable until you reconnect'
      }
    >
      {online ? <Wifi className="w-3 h-3" /> : <WifiOff className="w-3 h-3" />}
      {!collapsed &&
        (online ? 'Back online' : "Offline — you can read, but changes can't be saved")}
    </div>
  );
}
