/**
 * PlanAlignerCTA — embedded in PlanEditor's feasibility section.
 * Resolves patient_id from phase_id, shows active tracking chips per arch,
 * and lets the user kick off tracking pre-filled from feasibility counts
 * without leaving the Plan Editor.
 */
import { useEffect, useState, useCallback } from 'react';
import { Link } from '@/lib/router-compat';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Activity, Plus } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import AlignerStartWidget from '@/components/hub/AlignerStartWidget';

type ActiveRow = {
  id: string;
  arch: 'upper' | 'lower' | 'both';
  current_aligner_number: number;
  total_aligners: number;
  plan_id: string | null;
};

interface Props {
  planId: string | null;
  phaseId: string | null;
  planStatus: string;
  upperCount?: string | number;
  lowerCount?: string | number;
}

export default function PlanAlignerCTA({ planId, phaseId, planStatus, upperCount, lowerCount }: Props) {
  const [patientId, setPatientId] = useState<string | null>(null);
  const [active, setActive] = useState<ActiveRow[]>([]);
  const [openArch, setOpenArch] = useState<'upper' | 'lower' | null>(null);

  const refresh = useCallback(async () => {
    if (!phaseId) return;
    const { data: ph } = await supabase.from('phases').select('patient_id').eq('id', phaseId).maybeSingle();
    const pid = ph?.patient_id ?? null;
    setPatientId(pid);
    if (!pid) return;
    const { data } = await supabase
      .from('aligner_treatments')
      .select('id, arch, current_aligner_number, total_aligners, plan_id')
      .eq('patient_id', pid)
      .eq('status', 'active');
    setActive((data ?? []) as ActiveRow[]);
  }, [phaseId]);

  useEffect(() => { refresh(); }, [refresh]);

  const upperN = Number(upperCount) || 0;
  const lowerN = Number(lowerCount) || 0;
  const ready = planStatus === 'approved' || planStatus === 'published' || planStatus === 'saved' || planStatus === 'ongoing';
  if (!patientId) return null;

  const upperActive = active.find(a => a.arch === 'upper' || a.arch === 'both');
  const lowerActive = active.find(a => a.arch === 'lower' || a.arch === 'both');

  const handleDone = async () => { setOpenArch(null); await refresh(); };

  const archCount = openArch === 'upper' ? upperN : lowerN;

  return (
    <div className="rounded-md border border-dashed border-primary/30 bg-primary/5 p-3 space-y-2">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div className="flex items-center gap-2 text-xs">
          <Activity className="h-3.5 w-3.5 text-primary" />
          <span className="font-semibold">Aligner tracking</span>
          {upperActive && (
            <Link to={`/patient/${patientId}?tab=aligners`}>
              <Badge variant="secondary" className="text-[10px] cursor-pointer hover:bg-secondary/80">
                U · {upperActive.current_aligner_number}/{upperActive.total_aligners}
                {upperActive.plan_id === planId && ' · this plan'}
              </Badge>
            </Link>
          )}
          {lowerActive && (
            <Link to={`/patient/${patientId}?tab=aligners`}>
              <Badge variant="secondary" className="text-[10px] cursor-pointer hover:bg-secondary/80">
                L · {lowerActive.current_aligner_number}/{lowerActive.total_aligners}
                {lowerActive.plan_id === planId && ' · this plan'}
              </Badge>
            </Link>
          )}
          {!upperActive && !lowerActive && (
            <span className="text-[11px] text-muted-foreground">No active tracking</span>
          )}
        </div>
        <div className="flex items-center gap-2">
          {ready && upperN > 0 && !upperActive && (
            <Button size="sm" variant="outline" className="h-7 text-[11px]" onClick={() => setOpenArch('upper')}>
              <Plus className="h-3 w-3 mr-1" /> Start · Upper · {upperN}
            </Button>
          )}
          {ready && lowerN > 0 && !lowerActive && (
            <Button size="sm" variant="outline" className="h-7 text-[11px]" onClick={() => setOpenArch('lower')}>
              <Plus className="h-3 w-3 mr-1" /> Start · Lower · {lowerN}
            </Button>
          )}
        </div>
      </div>

      <Dialog open={!!openArch} onOpenChange={(v) => !v && setOpenArch(null)}>
        <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Start aligner tracking · {openArch === 'upper' ? 'Upper' : 'Lower'} · {archCount} stages</DialogTitle>
            <DialogDescription>Pre-filled from this plan's feasibility. Adjust counts, team and notifications, then start the series.</DialogDescription>
          </DialogHeader>
          {openArch && (
            <AlignerStartWidget
              entities={{
                patient_id: patientId,
                plan_id: planId ?? undefined,
                arch: openArch,
                total_aligners: archCount,
              }}
              onDone={handleDone}
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
