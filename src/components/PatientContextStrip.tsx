/**
 * PatientContextStrip — shared context chip strip rendered above every workbench tab
 * (Plans, Notes, Aligners, Billing, Assets, Communications). Provides at-a-glance
 * relational orientation: Patient · Phase · Plan · Aligner tracking.
 *
 * Click chips to deep-link into the relevant workbench tab.
 */
import { useNavigate } from '@/lib/router-compat';
import { User, Layers, FileText, Activity } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import PlanTrackingChip from '@/components/aligner/PlanTrackingChip';

interface Props {
  patientId: string;
  patientName: string;
  phaseName?: string | null;
  planName?: string | null;
  planId?: string | null;
  className?: string;
}

export default function PatientContextStrip({
  patientId, patientName, phaseName, planName, planId, className,
}: Props) {
  const navigate = useNavigate();
  const go = (tab: string) => navigate(`/patient/${patientId}?tab=${tab}`);

  return (
    <div
      className={cn(
        'flex items-center gap-1.5 mb-3 pb-2 border-b border-border/50',
        'overflow-x-auto sm:flex-wrap sm:overflow-visible',
        '[scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden snap-x',
        className,
      )}
    >
      <Badge variant="outline" className="shrink-0 snap-start cursor-pointer gap-1 hover:bg-accent" onClick={() => go('overview')}>
        <User className="h-3 w-3" /> {patientName}
      </Badge>
      {phaseName && (
        <Badge variant="outline" className="shrink-0 snap-start cursor-pointer gap-1 hover:bg-accent" onClick={() => go('workbench')}>
          <Layers className="h-3 w-3" /> {phaseName}
        </Badge>
      )}
      {planName && (
        <Badge variant="outline" className="shrink-0 snap-start cursor-pointer gap-1 hover:bg-accent" onClick={() => go('workbench')}>
          <FileText className="h-3 w-3" /> {planName}
        </Badge>
      )}
      <PlanTrackingChip planId={planId ?? undefined} />
    </div>
  );
}
