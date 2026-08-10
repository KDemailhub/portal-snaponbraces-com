/**
 * CaptureQueueBadge — shows captures parked on this device and replays them.
 *
 * Mounted once inside the signed-in shell. It flushes on mount, whenever the
 * browser reports it is back online, and when the user taps "Upload now".
 */
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { CloudUpload, Loader2 } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { flushCaptureQueue, subscribeQueueCount } from '@/lib/capture-offline';

export default function CaptureQueueBadge() {
  const [count, setCount] = useState(0);
  const [busy, setBusy] = useState(false);
  const qc = useQueryClient();

  useEffect(() => subscribeQueueCount(setCount), []);

  const run = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const saved = await flushCaptureQueue();
      if (saved > 0) {
        toast.success(`${saved} offline capture${saved > 1 ? 's' : ''} uploaded`);
        void qc.invalidateQueries({ queryKey: ['quick_captures'] });
      }
    } finally { setBusy(false); }
  };

  useEffect(() => {
    void run();
    const onOnline = () => { void run(); };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (count === 0) return null;

  return (
    <Button
      variant="outline" size="sm" onClick={run} disabled={busy}
      className="fixed bottom-3 left-3 z-40 h-8 gap-1.5 text-[11px] shadow-md"
    >
      {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CloudUpload className="h-3.5 w-3.5" />}
      {count} waiting to upload
    </Button>
  );
}