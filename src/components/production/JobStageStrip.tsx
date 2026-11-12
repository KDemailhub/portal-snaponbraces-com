/**
 * JobStageStrip — mobile-first horizontal pill row of THIS job's stages.
 * Click a stage to advance/rollback (opens StageTransitionDialog).
 * Embedded inside ProductionJobEntry so users don't need to leave the
 * job page to see/move pipeline status.
 */
import { useState, useEffect } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { useRole } from '@/hooks/useRole';
import { useModuleAccess } from '@/hooks/useModuleAccess';
import { usePermissions } from '@/hooks/usePermissions';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ChevronRight, Check } from 'lucide-react';
import StageTransitionDialog from '@/components/StageTransitionDialog';
import ReAuthDialog, { requiresReAuth } from '@/components/ReAuthDialog';
import { logStateChange } from '@/lib/state-change';
import { logAction } from '@/lib/audit';
import { guardedTransition } from '@/lib/guarded-transition';
import { toast } from 'sonner';

const STAGES = [
  { key: 'scan_received', label: 'Scan' },
  { key: 'design', label: 'Design' },
  { key: 'design_approval', label: 'Approval' },
  { key: 'printing', label: 'Print' },
  { key: 'thermoforming', label: 'Form' },
  { key: 'trimming', label: 'Trim' },
  { key: 'qc', label: 'Quality check' },
  { key: 'packing', label: 'Pack' },
  { key: 'ready_dispatch', label: 'Ready' },
  { key: 'dispatched', label: 'Dispatched' },
  { key: 'delivered', label: 'Delivered' },
];

interface Props {
  jobId: string;
  patientId?: string | null;
  caseRequestId?: string | null;
  currentStage: string;
  jobDisplayId?: string;
  onChanged?: (newStage: string) => void;
}

export default function JobStageStrip({ jobId, patientId, caseRequestId, currentStage, jobDisplayId, onChanged }: Props) {
  const { user, session } = useAuth();
  const { isAdmin } = useRole();
  const { access } = useModuleAccess();
  const { can } = usePermissions();
  const [userName, setUserName] = useState('');
  const [dialog, setDialog] = useState<{ open: boolean; toStage: string; direction: 'forward' | 'backward' }>({
    open: false, toStage: '', direction: 'forward',
  });
  const [reAuth, setReAuth] = useState<{ open: boolean; pending: (() => void) | null }>({ open: false, pending: null });

  const canMove = isAdmin || access === 'full' || can('production', 'edit', 'job') || can('production', 'edit');
  const currentIdx = STAGES.findIndex(s => s.key === currentStage);

  useEffect(() => {
    if (user?.id) {
      supabase.from('profiles').select('display_name').eq('user_id', user.id).single()
        .then(({ data }) => setUserName(data?.display_name || user.email || ''));
    }
  }, [user]);

  const requestMove = (toIdx: number) => {
    if (!canMove || toIdx === currentIdx) return;
    const direction: 'forward' | 'backward' = toIdx > currentIdx ? 'forward' : 'backward';
    const toStage = STAGES[toIdx].key;
    if (direction === 'backward' && requiresReAuth(session)) {
      setReAuth({ open: true, pending: () => setDialog({ open: true, toStage, direction }) });
    } else {
      setDialog({ open: true, toStage, direction });
    }
  };

  const handleConfirm = async (comment: string) => {
    if (!user) return;
    const toIdx = STAGES.findIndex(s => s.key === dialog.toStage);
    // Guarded: a stale/duplicate move matches zero rows, and a row hidden by
    // row-level security (e.g. a designer who is not the named holder on this
    // job) also matches zero rows — both must refuse BEFORE the stage log,
    // audit entry and event fan-out below.
    const moved = await guardedTransition({
      table: 'production_jobs',
      id: jobId,
      from: currentStage,
      to: dialog.toStage,
      column: 'current_stage',
    });
    if (!moved.ok) {
      toast.error(
        moved.stale
          ? 'Could not move this job — either it changed already, or this job is not yours to move.'
          : moved.message || 'Failed to move stage'
      );
      return;
    }

    await supabase.from('production_stages').insert({
      job_id: jobId,
      stage_name: dialog.toStage,
      stage_order: toIdx,
      status: 'in_progress',
      started_at: new Date().toISOString(),
      notes: comment,
      completed_by: user.id,
    } as never);

    await logAction({
      action: dialog.direction === 'backward' ? 'Pipeline Rollback' : 'Stage Advanced',
      target_type: 'production_job',
      target_id: jobId,
      target_name: jobDisplayId || 'Job',
      user_id: user.id,
      user_name: userName,
      details: comment,
      old_value: currentStage,
      new_value: dialog.toStage,
      severity: dialog.direction === 'backward' ? 'critical' : 'normal',
    });

    try {
      await logStateChange({
        entity_type: 'production_job',
        entity_id: jobId,
        patient_id: patientId ?? null,
        action: ['completed', 'dispatched', 'delivered'].includes(dialog.toStage)
          ? `production.${dialog.toStage}`
          : 'production.stage_changed',
        reason: comment || `${currentStage} → ${dialog.toStage}`,
        old_value: currentStage,
        new_value: dialog.toStage,
        link: `/production/${jobId}`,
      });
    } catch (e) { console.warn('state change log failed', e); }

    toast.success(`Moved to ${STAGES[toIdx].label}`);
    onChanged?.(dialog.toStage);
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-1 overflow-x-auto pb-2 -mx-1 px-1 snap-x">
        {STAGES.map((s, i) => {
          const isCurrent = i === currentIdx;
          const isPast = i < currentIdx;
          return (
            <div key={s.key} className="flex items-center shrink-0 snap-start">
              <button
                type="button"
                disabled={!canMove}
                onClick={() => requestMove(i)}
                className={`px-2.5 py-1.5 rounded-full text-[11px] font-medium border transition-all whitespace-nowrap flex items-center gap-1
                  ${isCurrent ? 'bg-primary text-primary-foreground border-primary shadow-xs'
                    : isPast ? 'bg-muted text-muted-foreground border-muted'
                      : 'bg-background text-foreground border-border hover:bg-accent'}
                  ${!canMove ? 'cursor-default' : 'cursor-pointer'}`}
                title={canMove ? `Move to ${s.label}` : s.label}
              >
                {isPast && <Check className="h-3 w-3" />}
                {s.label}
              </button>
              {i < STAGES.length - 1 && <ChevronRight className="h-3 w-3 text-muted-foreground/50 shrink-0" />}
            </div>
          );
        })}
      </div>
      <div className="flex items-center justify-between flex-wrap gap-2">
        <Badge variant="outline" className="text-[10px]">
          Stage {currentIdx + 1} of {STAGES.length}
        </Badge>
        {canMove && currentIdx < STAGES.length - 1 && (
          <Button size="sm" variant="default" className="h-7 text-xs"
            onClick={() => requestMove(currentIdx + 1)}>
            Advance to {STAGES[currentIdx + 1].label} →
          </Button>
        )}
      </div>

      <StageTransitionDialog
        open={dialog.open}
        onOpenChange={(open) => setDialog(p => ({ ...p, open }))}
        fromStage={currentStage}
        toStage={dialog.toStage}
        direction={dialog.direction}
        jobDisplayId={jobDisplayId || 'Job'}
        onConfirm={handleConfirm}
      />
      <ReAuthDialog
        open={reAuth.open}
        onOpenChange={(open) => setReAuth(p => ({ ...p, open }))}
        onConfirmed={() => reAuth.pending?.()}
        actionLabel="Confirm & Continue"
        description="Please confirm your identity to move this job back a stage."
      />
    </div>
  );
}
