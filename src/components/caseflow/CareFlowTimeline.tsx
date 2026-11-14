import { Stage, StageId } from '@/lib/careflow-stages';
import { Check, Circle, AlertTriangle, Clock } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';

interface Props {
  stages: Stage[];
  currentStageId: StageId;
  selectedStageId: StageId;
  onSelect: (id: StageId) => void;
}

const statusStyles: Record<string, string> = {
  done: 'bg-primary text-primary-foreground border-primary',
  current: 'bg-accent text-accent-foreground border-primary ring-2 ring-primary/40',
  blocked: 'bg-destructive text-destructive-foreground border-destructive',
  pending: 'bg-muted text-muted-foreground border-border',
};

export default function CareFlowTimeline({ stages, currentStageId, selectedStageId, onSelect }: Props) {
  return (
    <div className="h-full overflow-y-auto p-4">
      <div className="mb-3 flex items-center justify-between">
        <h3 className="text-sm font-semibold tracking-tight">Project Timeline</h3>
        <Badge variant="outline" className="text-[10px]">{stages.filter(s => s.status === 'done').length}/{stages.length}</Badge>
      </div>
      <ol className="relative space-y-1.5 border-l border-border ml-3">
        {stages.map((s) => {
          const isSelected = s.id === selectedStageId;
          const isCurrent = s.id === currentStageId;
          const Icon = s.status === 'done' ? Check : s.status === 'blocked' ? AlertTriangle : isCurrent ? Clock : Circle;
          const slaWarn = s.daysInStage !== undefined && s.slaTarget && s.daysInStage > s.slaTarget && s.status !== 'done';
          return (
            <li key={s.id} className="ml-4">
              <button
                onClick={() => onSelect(s.id)}
                className={cn(
                  'group w-full text-left rounded-md px-2 py-1.5 transition-colors',
                  isSelected ? 'bg-accent' : 'hover:bg-accent/50'
                )}
              >
                <span
                  className={cn(
                    'absolute -left-[9px] flex h-4 w-4 items-center justify-center rounded-full border',
                    statusStyles[s.status]
                  )}
                >
                  <Icon className="h-2.5 w-2.5" />
                </span>
                <div className="flex items-center justify-between gap-2">
                  <span className={cn('text-xs font-medium', isCurrent && 'text-primary')}>{s.label}</span>
                  {slaWarn && (
                    <span
                      className="text-[10px] text-destructive font-semibold"
                      title={`Past target time: ${s.daysInStage} days (target ${s.slaTarget} days)`}
                    >
                      ⚠ {s.daysInStage! - (s.slaTarget || 0)}d over
                    </span>
                  )}
                </div>
                {s.meta && <p className="text-[10px] text-muted-foreground truncate mt-0.5">{s.meta}</p>}
                {isCurrent && s.slaTarget && (
                  <p className="text-[9px] text-muted-foreground/70 mt-0.5">SLA: {s.slaTarget}d</p>
                )}
              </button>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
