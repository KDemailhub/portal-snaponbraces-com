/**
 * SlaChip — at-a-glance time-to-start indicator for an appointment.
 * Pure-derived from `appointment_date` + `start_time`; ticks via the shared
 * useNow() hook so dozens of chips share one interval.
 *
 *  · green  — > 60 min away
 *  · amber  — 15–60 min
 *  · red    — < 15 min or already past start
 *  · grey   — terminal status (completed / cancelled / no_show / rejected)
 */
import { useMemo } from 'react';
import { Badge } from '@/components/ui/badge';
import { Clock } from 'lucide-react';
import { useNow } from '@/hooks/useNow';

interface Props {
  appointmentDate: string;
  startTime: string;
  status?: string;
  className?: string;
}

const TERMINAL = new Set(['completed', 'cancelled', 'no_show', 'rejected']);

export default function SlaChip({ appointmentDate, startTime, status, className }: Props) {
  const now = useNow(30_000);
  const { tone, label } = useMemo(() => {
    if (status && TERMINAL.has(status)) return { tone: 'bg-muted text-muted-foreground', label: '—' };
    const start = new Date(`${appointmentDate}T${(startTime || '00:00').slice(0, 5)}:00`);
    const diffMin = Math.round((start.getTime() - now.getTime()) / 60_000);
    if (Number.isNaN(diffMin)) return { tone: 'bg-muted text-muted-foreground', label: '—' };
    if (diffMin < -1) {
      const overdueMin = Math.abs(diffMin);
      const text = overdueMin >= 60 ? `${Math.floor(overdueMin / 60)}h late` : `${overdueMin}m late`;
      return { tone: 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-300 border-red-400/40', label: text };
    }
    if (diffMin <= 15) return { tone: 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-300 border-red-400/40', label: `in ${Math.max(diffMin, 0)}m` };
    if (diffMin <= 60) return { tone: 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300 border-amber-400/40', label: `in ${diffMin}m` };
    if (diffMin <= 60 * 24) {
      const h = Math.floor(diffMin / 60);
      const m = diffMin % 60;
      return { tone: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300 border-emerald-400/40', label: m ? `in ${h}h ${m}m` : `in ${h}h` };
    }
    const d = Math.floor(diffMin / (60 * 24));
    return { tone: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300 border-emerald-400/40', label: `in ${d}d` };
  }, [appointmentDate, startTime, status, now]);

  return (
    <Badge variant="outline" className={`gap-1 text-[10px] font-normal ${tone} ${className ?? ''}`}>
      <Clock className="h-2.5 w-2.5" /> {label}
    </Badge>
  );
}
