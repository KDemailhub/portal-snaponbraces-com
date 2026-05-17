/**
 * ProcedureStopwatch — live elapsed-time chip for an in-progress procedure.
 * Derives elapsed from `start_time` (set when status flipped to in_progress).
 * Updates every second via shared useNow tick.
 */
import { useNow } from '@/hooks/useNow';
import { Badge } from '@/components/ui/badge';
import { Timer } from 'lucide-react';

export default function ProcedureStopwatch({ startTime }: { startTime: string | null | undefined }) {
  const now = useNow(1000);
  if (!startTime) return null;
  const startMs = new Date(startTime).getTime();
  if (Number.isNaN(startMs)) return null;
  const elapsed = Math.max(0, Math.floor((now.getTime() - startMs) / 1000));
  const mm = String(Math.floor(elapsed / 60)).padStart(2, '0');
  const ss = String(elapsed % 60).padStart(2, '0');
  const hh = Math.floor(elapsed / 3600);
  const label = hh > 0 ? `${hh}:${mm}:${ss}` : `${mm}:${ss}`;
  return (
    <Badge variant="outline" className="gap-1 font-mono text-[10px] bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30">
      <Timer className="h-3 w-3 animate-pulse" /> {label}
    </Badge>
  );
}
