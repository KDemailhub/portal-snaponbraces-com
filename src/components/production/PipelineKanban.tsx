/**
 * PipelineKanban — embeddable column-board over production_jobs.
 * Extracted from the legacy /production/pipeline page so the Dashboard can
 * render List ⇄ Kanban without a separate route.
 */
import { useEffect, useState, useMemo } from 'react';
import { useNavigate } from '@/lib/router-compat';
// Card primitive now lives inside ProductionJobCard
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { useRole } from '@/hooks/useRole';
import { useModuleAccess } from '@/hooks/useModuleAccess';
import { usePermissions } from '@/hooks/usePermissions';
import { toast } from 'sonner';
import { logAction } from '@/lib/audit';
import { sendNotification } from '@/lib/notifications';
import StageTransitionDialog from '@/components/StageTransitionDialog';
import ReAuthDialog, { requiresReAuth } from '@/components/ReAuthDialog';
import ProductionJobCard, { type ProductionJobCardData } from '@/components/production/ProductionJobCard';
import { guardedTransition } from '@/lib/guarded-transition';

interface ProductionJob {
  id: string;
  job_type: string;
  arch: string;
  stage_count: number;
  current_stage: string;
  priority: string;
  status: string;
  expected_ship_date: string | null;
  display_id: string | null;
  notes: string | null;
  created_at: string;
  material: string | null;
  patient_id: string | null;
  case_request_id: string | null;
  case_requests?: { patient_name: string } | null;
  patients?: { patient_name: string } | null;
}

const ALL_PIPELINE_STAGES = [
  { key: 'scan_received', label: 'Scan Received', color: 'bg-muted', group: 'pre' },
  { key: 'design', label: 'Design', color: 'bg-info/10', group: 'design' },
  { key: 'design_approval', label: 'Design Approval', color: 'bg-info/10', group: 'design' },
  { key: 'printing', label: 'Printing', color: 'bg-primary/10', group: 'production' },
  { key: 'thermoforming', label: 'Thermoforming', color: 'bg-destructive/10', group: 'production' },
  { key: 'trimming', label: 'Trimming', color: 'bg-warning/10', group: 'production' },
  { key: 'qc', label: 'QC', color: 'bg-warning/10', group: 'production' },
  { key: 'packing', label: 'Packing', color: 'bg-success/10', group: 'post' },
  { key: 'ready_dispatch', label: 'Ready', color: 'bg-success/10', group: 'post' },
];


interface Props {
  filterPriority?: string;
  filterType?: string;
  searchQuery?: string;
}

export default function PipelineKanban({ filterPriority = 'all', filterType = 'all', searchQuery = '' }: Props) {
  const navigate = useNavigate();
  const { user, session } = useAuth();
  const { isAdmin, isDesigner, isProduction } = useRole();
  const { access } = useModuleAccess();
  const { can } = usePermissions();
  const [jobs, setJobs] = useState<ProductionJob[]>([]);
  const [loading, setLoading] = useState(true);
  const [userName, setUserName] = useState('');

  const [transitionDialog, setTransitionDialog] = useState<{
    open: boolean; job: ProductionJob | null; fromStage: string; toStage: string; direction: 'forward' | 'backward';
  }>({ open: false, job: null, fromStage: '', toStage: '', direction: 'forward' });

  const [reAuthDialog, setReAuthDialog] = useState<{ open: boolean; pendingAction: (() => void) | null }>({ open: false, pendingAction: null });

  const PIPELINE_STAGES = (() => {
    if (isAdmin) return ALL_PIPELINE_STAGES;
    if (isDesigner && access === 'domain') return ALL_PIPELINE_STAGES.filter(s => s.group === 'pre' || s.group === 'design');
    if (isProduction) return ALL_PIPELINE_STAGES.filter(s => s.group === 'production' || s.group === 'post');
    return ALL_PIPELINE_STAGES;
  })();

  const canMoveJobs = can('production', 'edit', 'job') || can('production', 'edit') || isAdmin || access === 'full';

  useEffect(() => {
    if (user?.id) {
      supabase.from('profiles').select('display_name').eq('user_id', user.id).single()
        .then(({ data }) => setUserName(data?.display_name || user.email || ''));
    }
  }, [user]);

  const fetchJobs = async () => {
    const { data } = await supabase
      .from('production_jobs')
      .select('*, case_requests(patient_name), patients(patient_name)')
      .eq('is_deleted', false)
      .not('status', 'in', '("completed","cancelled")')
      .order('priority', { ascending: true })
      .order('expected_ship_date', { ascending: true });
    setJobs((data as any) || []);
    setLoading(false);
  };

  useEffect(() => { fetchJobs(); }, []);

  useEffect(() => {
    const channel = supabase
      .channel('production-pipeline-embed')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'production_jobs' }, () => fetchJobs())
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, []);

  const getJobDisplayName = (job: ProductionJob) =>
    (job as any).patients?.patient_name || (job as any).case_requests?.patient_name || job.display_id || 'Job';

  const openTransition = (job: ProductionJob, direction: 'forward' | 'backward') => {
    const stageKeys = ALL_PIPELINE_STAGES.map(s => s.key);
    const currentIdx = stageKeys.indexOf(job.current_stage);
    if (direction === 'forward' && (currentIdx < 0 || currentIdx >= stageKeys.length - 1)) return;
    if (direction === 'backward' && currentIdx <= 0) return;
    const targetIdx = direction === 'forward' ? currentIdx + 1 : currentIdx - 1;
    const toStage = stageKeys[targetIdx];
    if (direction === 'backward' && requiresReAuth(session)) {
      setReAuthDialog({ open: true, pendingAction: () => setTransitionDialog({ open: true, job, fromStage: job.current_stage, toStage, direction }) });
    } else {
      setTransitionDialog({ open: true, job, fromStage: job.current_stage, toStage, direction });
    }
  };

  const handleTransitionConfirm = async (comment: string) => {
    const { job, toStage, direction } = transitionDialog;
    if (!job || !user) return;
    const stageKeys = ALL_PIPELINE_STAGES.map(s => s.key);
    const targetIdx = stageKeys.indexOf(toStage);
    // Source-state guarded on current_stage: a stale card (or a doubled drop)
    // matches zero rows, so the stage row, audit log, event and notification
    // below cannot fire twice and cannot clobber another user's move.
    const moved = await guardedTransition({
      table: 'production_jobs', id: job.id, column: 'current_stage',
      from: job.current_stage, to: toStage,
    });
    if (!moved.ok) { toast.error(moved.message || 'Failed to move job'); fetchJobs(); return; }

    const { error: stageErr } = await supabase.from('production_stages').insert({
      job_id: job.id, stage_name: toStage, stage_order: targetIdx,
      status: 'in_progress', started_at: new Date().toISOString(),
      notes: comment, completed_by: user.id,
    } as never);
    if (stageErr) console.warn('Failed to record production stage row', stageErr);

    const jobName = getJobDisplayName(job);
    const stageLabel = ALL_PIPELINE_STAGES[targetIdx]?.label || toStage;
    const isCritical = direction === 'backward';

    await logAction({
      action: isCritical ? 'Pipeline Rollback' : 'Stage Advanced',
      target_type: 'production_job', target_id: job.id, target_name: jobName,
      user_id: user.id, user_name: userName, details: comment,
      old_value: job.current_stage, new_value: toStage,
      severity: isCritical ? 'critical' : 'normal',
    });

    try {
      const { logStateChange } = await import('@/lib/state-change');
      await logStateChange({
        entity_type: 'production_job', entity_id: job.id, patient_id: job.patient_id ?? null,
        action: ['completed', 'dispatched', 'delivered'].includes(toStage) ? `production.${toStage}` : 'production.stage_changed',
        reason: comment || `${job.current_stage} → ${toStage}`,
        old_value: job.current_stage, new_value: toStage,
        link: `/work-order/${job.case_request_id || job.id}`,
      });
    } catch (e) { console.warn('Failed to log production state change', e); }

    if (isCritical) {
      await sendNotification({
        eventType: 'stage_backward',
        placeholders: { job_id: job.display_id || job.id, user_name: userName, from_stage: job.current_stage, to_stage: toStage, reason: comment },
        patientId: job.patient_id || undefined,
      });
    }
    toast.success(`${isCritical ? 'Sent back' : 'Moved'} to ${stageLabel}`);
    fetchJobs();
  };

  const filteredJobs = useMemo(() => jobs.filter(j => {
    if (filterPriority !== 'all' && j.priority !== filterPriority) return false;
    if (filterType !== 'all' && j.job_type !== filterType) return false;
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      const name = getJobDisplayName(j).toLowerCase();
      const did = (j.display_id || '').toLowerCase();
      if (!name.includes(q) && !did.includes(q)) return false;
    }
    return true;
  }), [jobs, filterPriority, filterType, searchQuery]);

  if (loading) {
    return <div className="p-6 flex items-center justify-center"><div className="animate-pulse text-muted-foreground text-sm">Loading pipeline…</div></div>;
  }

  return (
    <>
      <ScrollArea className="w-full">
        <div className="flex gap-3 min-w-max pb-4">
          {PIPELINE_STAGES.map((stage) => {
            const stageJobs = filteredJobs.filter(j => j.current_stage === stage.key);
            const allStageKeys = ALL_PIPELINE_STAGES.map(s => s.key);
            const stageIdx = allStageKeys.indexOf(stage.key);
            return (
              <div key={stage.key} className={`w-64 shrink-0 rounded-lg ${stage.color} border`}>
                <div className="p-3 border-b flex items-center justify-between">
                  <span className="text-xs font-semibold">{stage.label}</span>
                  <Badge variant="secondary" className="text-[10px]">{stageJobs.length}</Badge>
                </div>
                <div className="p-2 space-y-2 min-h-[200px] max-h-[70vh] overflow-y-auto">
                  {stageJobs.map(job => {
                    const isFirstStage = stageIdx === 0;
                    const isLastStage = stageIdx === allStageKeys.length - 1;
                    return (
                      <ProductionJobCard
                        key={job.id}
                        job={job as ProductionJobCardData}
                        onOpen={(j) => navigate(`/production/${j.id}`)}
                        onMove={(j, dir) => openTransition(j as ProductionJob, dir)}
                        canMove={canMoveJobs}
                        isFirstStage={isFirstStage}
                        isLastStage={isLastStage}
                      />
                    );
                  })}
                  {stageJobs.length === 0 && (<p className="text-[10px] text-muted-foreground text-center py-4">No jobs</p>)}
                </div>
              </div>
            );
          })}
        </div>
      </ScrollArea>

      {transitionDialog.job && (
        <StageTransitionDialog
          open={transitionDialog.open}
          onOpenChange={(open) => setTransitionDialog(prev => ({ ...prev, open }))}
          fromStage={transitionDialog.fromStage}
          toStage={transitionDialog.toStage}
          direction={transitionDialog.direction}
          jobDisplayId={getJobDisplayName(transitionDialog.job)}
          onConfirm={handleTransitionConfirm}
        />
      )}
      <ReAuthDialog
        open={reAuthDialog.open}
        onOpenChange={(open) => setReAuthDialog(prev => ({ ...prev, open }))}
        onConfirmed={() => { reAuthDialog.pendingAction?.(); }}
        actionLabel="Confirm & Continue"
        description="Sending a job backward is a critical action. Please re-authenticate to continue."
      />
    </>
  );
}
