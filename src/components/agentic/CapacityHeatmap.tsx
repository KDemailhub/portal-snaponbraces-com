/**
 * Living UI — production capacity heatmap.
 * data: array of { label, count, capacity }. Colors map to semantic tokens.
 */
import { cn } from '@/lib/utils';

interface Cell { label: string; count: number; capacity: number; }

export function CapacityHeatmap({ data, className }: { data: Cell[]; className?: string }) {
  if (!data?.length) {
    return <p className="text-sm text-muted-foreground">No team members assigned yet.</p>;
  }
  return (
    <div className={cn('grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 gap-2', className)}>
      {data.map((c) => {
        const ratio = c.capacity > 0 ? c.count / c.capacity : 0;
        const tone =
          ratio >= 1.25 ? 'bg-destructive/80 text-destructive-foreground'
          : ratio >= 1 ? 'bg-destructive/50 text-destructive-foreground'
          : ratio >= 0.75 ? 'bg-accent/70 text-accent-foreground'
          : 'bg-primary/15 text-foreground';
        return (
          <div key={c.label} className={cn('rounded-md p-2 text-center transition-colors', tone)} title={`${c.count}/${c.capacity}`}>
            <div className="text-xs truncate">{c.label}</div>
            <div className="text-base font-semibold tabular-nums">{c.count}</div>
            <div className="text-[10px] opacity-80">/ {c.capacity}</div>
          </div>
        );
      })}
    </div>
  );
}
