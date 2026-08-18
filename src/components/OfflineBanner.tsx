import { WifiOff } from 'lucide-react';
import { useConnectionStatus } from '@/hooks/useConnectionStatus';

/**
 * Persistent, unmissable offline banner.
 *
 * Tier 0 honesty: the app shell loads from cache, but nothing is saved while
 * offline. The banner stays up for the whole offline stretch — it never
 * collapses — because a clinician must not mistake a cached screen for a live one.
 */
export default function OfflineBanner() {
  const online = useConnectionStatus();
  if (online) return null;

  return (
    <div
      role="status"
      aria-live="assertive"
      className="sticky top-0 z-[70] w-full border-b border-destructive bg-destructive px-3 py-2 text-destructive-foreground shadow-md pt-safe"
    >
      <div className="mx-auto flex max-w-5xl items-center gap-2 text-xs sm:text-sm">
        <WifiOff className="h-4 w-4 shrink-0" aria-hidden />
        <span className="font-medium">You're offline.</span>
        <span className="opacity-90">
          You can read pages you've already opened. Nothing can be saved until you reconnect.
        </span>
      </div>
    </div>
  );
}