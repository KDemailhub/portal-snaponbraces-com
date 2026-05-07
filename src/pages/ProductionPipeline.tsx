import { useEffect, useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ScrollArea } from '@/components/ui/scroll-area';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { useRole } from '@/hooks/useRole';
import { useModuleAccess } from '@/hooks/useModuleAccess';
import { usePermissions } from '@/hooks/usePermissions';
import { format } from 'date-fns';
import { ArrowLeft, Package, Clock, AlertTriangle, Search } from 'lucide-react';
import { toast } from 'sonner';
import { logAction } from '@/lib/audit';
import { sendNotification } from '@/lib/notifications';
import StageTransitionDialog from '@/components/StageTransitionDialog';
import ReAuthDialog, { requiresReAuth } from '@/components/ReAuthDialog';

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
  { key: 'scan_received', label: 'Scan Received', color: 'bg-slate-100 dark:bg-slate-800', group: 'pre' },
  { key: 'design', label: 'Design', color: 'bg-blue-50 dark:bg-blue-900/20', group: 'design' },
  { key: 'design_approval', label: 'Design Approval', color: 'bg-indigo-50 dark:bg-indigo-900/20', group: 'design' },
  { key: 'printing', label: 'Printing', color: 'bg-purple-50 dark:bg-purple-900/20', group: 'production' },
  { key: 'thermoforming', label: 'Thermoforming', color: 'bg-pink-50 dark:bg-pink-900/20', group: 'production' },
  { key: 'trimming', label: 'Trimming', color: 'bg-amber-50 dark:bg-amber-900/20', group: 'production' },
  { key: 'qc', label: 'QC', color: 'bg-orange-50 dark:bg-orange-900/20', group: 'production' },
  { key: 'packing', label: 'Packing', color: 'bg-teal-50 dark:bg-teal-900/20', group: 'post' },
  { key: 'ready_dispatch', label: 'Ready', color: 'bg-green-50 dark:bg-green-900/20', group: 'post' },
];

const PRIORITY_COLORS: Record<string, string> = {
  normal: 'border-l-muted',
  rush: 'border-l-orange-500',
  urgent: 'border-l-destructive',
};

export default function ProductionPipeline() {
  const navigate = useNavigate();
  const { user, session } = useAuth();
  const { isAdmin, isDesigner, isProduction, role } = useRole();
  const { access } = useModuleAccess();
  const { can } = usePermissions();
  const [jobs, setJobs] = useState<ProductionJob[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterPriority, setFilterPriority] = useState<string>('all');
  const [filterType, setFilterType] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Transition dialog state
  const [transitionDialog, setTransitionDialog] = useState<{
    open: boolean;
    job: ProductionJob | null;
    fromStage: string;
    toStage: string;
    direction: 'forward' | 'backward';
  }>({ open: false, job: null, fromStage: '', toStage: '', direction: 'forward' });

  const [reAuthDialog, setReAuthDialog] = useState<{ open: boolean; pendingAction: (() => void) | null }>({ open: false, pendingAction: null });
  const [userName, setUserName] = useState('');

  // Role-based stage filtering
  const PIPELINE_STAGES = (() => {
    if (isAdmin) return ALL_PIPELINE_STAGES;
    if (isDesigner && access === 'domain') {
      // Designers only see pre-production + design stages
      return ALL_PIPELINE_STAGES.filter(s => s.group === 'pre' || s.group === 'design');
    }
    if (isProduction) {
      // Production sees post-design stages
      return ALL_PIPELINE_STAGES.filter(s => s.group === 'production' || s.group === 'post');
    }
    return ALL_PIPELINE_STAGES;
  })();

  const canMoveJobs = can('production', 'edit', 'job') || can('production', 'edit') || isAdmin || access === 'full';

  useEffect(() => {
    if (user?.id) {
      supabase.from('profiles').select('display_name').eq('user_id', user.id).single().then(({ data }) => {
        setUserName(data?.display_name || user.email || '');
      });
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
      .channel('production-pipeline')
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
      setReAuthDialog({
        open: true,
        pendingAction: () => setTransitionDialog({ open: true, job, fromStage: job.current_stage, toStage, direction }),
      });
    } else {
      setTransitionDialog({ open: true, job, fromStage: job.current_stage, toStage, direction });
    }
  };

  const handleTransitionConfirm = async (comment: string) => {
    const { job, toStage, direction } = transitionDialog;
    if (!job || !user) return;

    const stageKeys = ALL_PIPELINE_STAGES.map(s => s.key);
    const targetIdx = stageKeys.indexOf(toStage);

    const { error } = await supabase
      .from('production_jobs')
      .update({ current_stage: toStage, updated_at: new Date().toISOString() })
      .eq('id', job.id);

    if (error) {
      toast.error('Failed to move job');
      return;
    }

    await supabase.from('production_stages').insert({
      job_id: job.id,
      stage_name: toStage,
      stage_order: targetIdx,
      status: 'in_progress',
      started_at: new Date().toISOString(),
      notes: comment,
      completed_by: user.id,
    });

    const jobName = getJobDisplayName(job);
    const stageLabel = ALL_PIPELINE_STAGES[targetIdx]?.label || toStage;
    const isCritical = direction === 'backward';

    await logAction({
      action: isCritical ? 'Pipeline Rollback' : 'Stage Advanced',
      target_type: 'production_job',
      target_id: job.id,
      target_name: jobName,
      user_id: user.id,
      user_name: userName,
      details: comment,
      old_value: job.current_stage,
      new_value: toStage,
      severity: isCritical ? 'critical' : 'normal',
    });

    // Patient timeline integration — log every move so it shows on the
    // PatientDetail timeline (production tab) and feeds journey progress.
    try {
      const { logStateChange } = await import('@/lib/state-change');
      await logStateChange({
        entity_type: 'production_job',
        entity_id: job.id,
        patient_id: job.patient_id ?? null,
        action: ['completed', 'dispatched', 'delivered'].includes(toStage)
          ? `production.${toStage}`
          : 'production.stage_changed',
        reason: comment || `${job.current_stage} → ${toStage}`,
        old_value: job.current_stage,
        new_value: toStage,
        link: `/work-order/${job.case_request_id || job.id}`,
      });
    } catch (e) {
      console.warn('Failed to log production state change', e);
    }

    // Send notifications for stage transitions
    if (isCritical) {
      await sendNotification({
        eventType: 'stage_backward',
        placeholders: {
          job_id: job.display_id || job.id,
          user_name: userName,
          from_stage: job.current_stage,
          to_stage: toStage,
          reason: comment,
        },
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
    return (
      <div className="p-6 flex items-center justify-center min-h-[50vh]">
        <div className="animate-pulse text-muted-foreground">Loading pipeline...</div>
      </div>
    );
  }

  return (
    <div className="p-4 md:p-6 space-y-4 max-w-full">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="icon" onClick={() => navigate('/production')}>
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <h1 className="text-xl font-bold">Production Pipeline</h1>
          <Badge variant="secondary">{filteredJobs.length} jobs</Badge>
          {isDesigner && access === 'domain' && (
            <Badge variant="outline" className="text-xs">Design Stages Only</Badge>
          )}
          {isProduction && !isAdmin && (
            <Badge variant="outline" className="text-xs">Production Stages</Badge>
          )}
        </div>
        <div className="flex gap-2 flex-wrap">
          <div className="relative">
            <Search className="absolute left-2 top-2 h-3 w-3 text-muted-foreground" />
            <Input placeholder="Search jobs..." className="pl-7 h-8 text-xs w-48" value={searchQuery} onChange={e => setSearchQuery(e.target.value)} />
          </div>
          <Select value={filterPriority} onValueChange={setFilterPriority}>
            <SelectTrigger className="w-32 h-8 text-xs"><SelectValue placeholder="Priority" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Priority</SelectItem>
              <SelectItem value="urgent">Urgent</SelectItem>
              <SelectItem value="rush">Rush</SelectItem>
              <SelectItem value="normal">Normal</SelectItem>
            </SelectContent>
          </Select>
          <Select value={filterType} onValueChange={setFilterType}>
            <SelectTrigger className="w-32 h-8 text-xs"><SelectValue placeholder="Type" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Types</SelectItem>
              <SelectItem value="aligner">Aligner</SelectItem>
              <SelectItem value="retainer">Retainer</SelectItem>
              <SelectItem value="splint">Splint</SelectItem>
              <SelectItem value="model">Model</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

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
                    const isOverdue = job.expected_ship_date && new Date(job.expected_ship_date) < new Date();
                    const isFirstStage = stageIdx === 0;
                    const isLastStage = stageIdx === allStageKeys.length - 1;
                    return (
                      <Card key={job.id} className={`border-l-4 ${PRIORITY_COLORS[job.priority]} cursor-pointer hover:shadow-md transition-shadow ${isOverdue ? 'ring-2 ring-destructive/50' : ''}`}
                        onClick={() => navigate(`/production/${job.id}`)}>
                        <CardContent className="p-3 space-y-2">
                          <div className="flex items-start justify-between">
                            <span className="text-xs font-medium truncate flex-1">{getJobDisplayName(job)}</span>
                            {isOverdue && <AlertTriangle className="h-3 w-3 text-destructive shrink-0" />}
                          </div>
                          <div className="flex flex-wrap gap-1">
                            <Badge variant="outline" className="text-[9px]">{job.job_type}</Badge>
                            <Badge variant="outline" className="text-[9px]">{job.arch}</Badge>
                            {job.material && <Badge variant="outline" className="text-[9px]">{job.material}</Badge>}
                          </div>
                          <div className="flex items-center justify-between">
                            {job.expected_ship_date && (
                              <span className={`text-[10px] flex items-center gap-1 ${isOverdue ? 'text-destructive font-medium' : 'text-muted-foreground'}`}>
                                <Clock className="h-3 w-3" />
                                {format(new Date(job.expected_ship_date), 'dd MMM')}
                              </span>
                            )}
                            {canMoveJobs && (
                              <div className="flex gap-1 ml-auto">
                                {!isFirstStage && (
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    className="h-6 text-[10px] px-2 text-destructive hover:text-destructive"
                                    onClick={(e) => { e.stopPropagation(); openTransition(job, 'backward'); }}
                                  >
                                    ← Back
                                  </Button>
                                )}
                                {!isLastStage && (
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    className="h-6 text-[10px] px-2"
                                    onClick={(e) => { e.stopPropagation(); openTransition(job, 'forward'); }}
                                  >
                                    Next →
                                  </Button>
                                )}
                              </div>
                            )}
                          </div>
                        </CardContent>
                      </Card>
                    );
                  })}
                  {stageJobs.length === 0 && (
                    <p className="text-[10px] text-muted-foreground text-center py-4">No jobs</p>
                  )}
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
    </div>
  );
}
