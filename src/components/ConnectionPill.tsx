import { useEffect, useState } from 'react';
import { Wifi, WifiOff } from 'lucide-react';
import { useConnectionStatus } from '@/hooks/useConnectionStatus';
import { cn } from '@/lib/utils';

export default function ConnectionPill() {
  const online = useConnectionStatus();
  const [showOnline, setShowOnline] = useState(false);

  useEffect(() => {
    if (online) {
      // Briefly flash a "Reconnected" pill, then hide
      setShowOnline(true);
      const t = setTimeout(() => setShowOnline(false), 2500);
      return () => clearTimeout(t);
    }
    setShowOnline(true);
  }, [online]);

  if (online && !showOnline) return null;

  return (
    <div
      className={cn(
        'fixed bottom-20 md:bottom-4 left-1/2 -translate-x-1/2 z-[60]',
        'flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-medium shadow-lg border',
        'transition-all duration-300',
        online
          ? 'bg-primary/10 text-primary border-primary/30'
          : 'bg-destructive text-destructive-foreground border-destructive'
      )}
      role="status"
      aria-live="polite"
    >
      {online ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
      {online ? 'Back online' : 'Offline — changes will sync when reconnected'}
    </div>
  );
}
