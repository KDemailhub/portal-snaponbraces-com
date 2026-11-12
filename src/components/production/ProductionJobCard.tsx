/**
 * ProductionJobCard — single source of truth for how a production job is
 * rendered as a card across the app (Kanban columns, patient/project tabs,
 * global search results). Keeps styling + click-through behaviour identical
 * everywhere so badges/priority colours/overdue ring cannot drift.
 *
 * Stage-transition controls (← Back / Next →) are opt-in via `onMove`; pages
 * that don't manage stage transitions (patient ledger, search) simply omit it.
 */
import { memo } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Clock, AlertTriangle } from 'lucide-react';
import { format } from 'date-fns';
import RelationalChip from '@/components/RelationalChip';

export interface ProductionJobCardData {
  id: string;
  job_type: string;
  arch: string;
  current_stage: string;
  priority: string;
  status: string;
  expected_ship_date: string | null;
  display_id: string | null;
  material: string | null;
  patient_id: string | null;
  case_request_id: string | null;
  case_requests?: { patient_name: string } | null;
  patients?: { patient_name: string } | null;
}

const PRIORITY_COLORS: Record<string, string> = {
  normal: 'border-l-muted',
  rush: 'border-l-orange-500',
  urgent: 'border-l-destructive',
};

export function getJobDisplayName(job: ProductionJobCardData): string {
  return (
    (job as any).patients?.patient_name ||
    (job as any).case_requests?.patient_name ||
    job.display_id ||
    'Job'
  );
}

interface Props {
  job: ProductionJobCardData;
  onOpen?: (job: ProductionJobCardData) => void;
  onMove?: (job: ProductionJobCardData, direction: 'forward' | 'backward') => void;
  canMove?: boolean;
  isFirstStage?: boolean;
  isLastStage?: boolean;
  /** Optional density: kanban (default) is compact; ledger renders a slightly roomier line. */
  density?: 'kanban' | 'ledger';
}

function ProductionJobCardImpl({ job, onOpen, onMove, canMove, isFirstStage, isLastStage, density = 'kanban' }: Props) {
  const isOverdue =
    !!job.expected_ship_date &&
    new Date(job.expected_ship_date) < new Date() &&
    !['completed', 'cancelled'].includes(job.status);

  return (
    <Card
      className={`border-l-4 ${PRIORITY_COLORS[job.priority] ?? 'border-l-muted'} ${onOpen ? 'cursor-pointer hover:shadow-md' : ''} transition-shadow ${isOverdue ? 'ring-2 ring-destructive/50' : ''}`}
      onClick={onOpen ? () => onOpen(job) : undefined}
    >
      <CardContent className={density === 'ledger' ? 'p-3 sm:p-4 space-y-2' : 'p-3 space-y-2'}>
        <div className="flex items-start justify-between gap-2">
          {job.patient_id ? (
            <RelationalChip
              type="patient"
              id={job.patient_id}
              label={getJobDisplayName(job)}
              variant="secondary"
              className="text-[10px] h-5 max-w-full flex-1"
            />
          ) : (
            <span className="text-xs font-medium truncate flex-1">{getJobDisplayName(job)}</span>
          )}
          {isOverdue && <AlertTriangle className="h-3 w-3 text-destructive shrink-0" aria-label="Overdue" />}
        </div>
        <div className="flex flex-wrap gap-1">
          <RelationalChip
            type="production_job"
            id={job.id}
            label={job.display_id || 'Job'}
            className="text-[9px]"
          />
          <Badge variant="outline" className="text-[9px] capitalize">{job.job_type}</Badge>
          <Badge variant="outline" className="text-[9px] capitalize">{job.arch}</Badge>
          {job.material && <Badge variant="outline" className="text-[9px]">{job.material}</Badge>}
          {density === 'ledger' && (
            <Badge variant="secondary" className="text-[9px] capitalize">{String(job.status ?? '').replace(/_/g, ' ')}</Badge>
          )}
        </div>
        <div className="flex items-center justify-between gap-2">
          {job.expected_ship_date ? (
            <span className={`text-[10px] flex items-center gap-1 ${isOverdue ? 'text-destructive font-medium' : 'text-muted-foreground'}`}>
              <Clock className="h-3 w-3" />
              {format(new Date(job.expected_ship_date), 'dd MMM')}
            </span>
          ) : <span />}
          {canMove && onMove && (
            <div className="flex gap-1 ml-auto">
              {!isFirstStage && (
                <Button
                  variant="ghost" size="sm"
                  className="h-6 text-[10px] px-2 text-destructive hover:text-destructive"
                  onClick={(e) => { e.stopPropagation(); onMove(job, 'backward'); }}
                >← Back</Button>
              )}
              {!isLastStage && (
                <Button
                  variant="ghost" size="sm"
                  className="h-6 text-[10px] px-2"
                  onClick={(e) => { e.stopPropagation(); onMove(job, 'forward'); }}
                >Next →</Button>
              )}
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

const ProductionJobCard = memo(ProductionJobCardImpl);
export default ProductionJobCard;
