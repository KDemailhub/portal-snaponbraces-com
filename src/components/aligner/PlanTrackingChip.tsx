/**
 * PlanTrackingChip — compact "Tracking: U·12/20  L·8/14" pill that appears
 * when one or more aligner_treatments are linked to a given plan.
 * Click → deep-links to the patient's Aligners workbench tab.
 *
 * Renders nothing if there is no plan id, no linked treatment, or while loading.
 */
import { useEffect, useState } from 'react';
import { useNavigate } from '@/lib/router-compat';
import { Activity } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { supabase } from '@/integrations/supabase/client';
import { cn } from '@/lib/utils';

interface Treatment {
  arch: string;
  status: string;
  current_aligner_number: number;
  total_aligners: number;
  patient_id: string;
}

export default function PlanTrackingChip({ planId, className }: { planId?: string | null; className?: string }) {
  const navigate = useNavigate();
  const [items, setItems] = useState<Treatment[]>([]);

  useEffect(() => {
    if (!planId) { setItems([]); return; }
    let cancelled = false;
    supabase
      .from('aligner_treatments')
      .select('arch,status,current_aligner_number,total_aligners,patient_id')
      .eq('plan_id', planId)
      .neq('status', 'superseded')
      .then(({ data }) => {
        if (!cancelled) setItems((data ?? []) as Treatment[]);
      });
    return () => { cancelled = true; };
  }, [planId]);

  if (!planId || items.length === 0) return null;

  const upper = items.find(i => i.arch === 'upper');
  const lower = items.find(i => i.arch === 'lower');
  const patientId = items[0]?.patient_id;

  return (
    <Badge
      variant="secondary"
      onClick={() => patientId && navigate(`/patient/${patientId}?tab=aligners`)}
      className={cn(
        'cursor-pointer gap-1.5 px-2.5 py-1 hover:bg-secondary/80 transition-colors',
        className,
      )}
      title="Open aligner tracking for this patient"
    >
      <Activity className="h-3 w-3" />
      <span className="text-[11px] font-medium">Tracking</span>
      {upper && (
        <span className="text-[11px] tabular-nums">
          U·{upper.current_aligner_number}/{upper.total_aligners}
        </span>
      )}
      {lower && (
        <span className="text-[11px] tabular-nums">
          L·{lower.current_aligner_number}/{lower.total_aligners}
        </span>
      )}
    </Badge>
  );
}
