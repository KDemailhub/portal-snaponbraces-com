import { useState, useEffect } from 'react';
import { useNavigate, useParams } from '@/lib/router-compat';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { Label } from '@/components/ui/label';
import { Separator } from '@/components/ui/separator';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { useRole } from '@/hooks/useRole';
import { useModuleAccess } from '@/hooks/useModuleAccess';
import { ArrowLeft, Save, MessageSquare, Activity } from 'lucide-react';
import { toast } from 'sonner';
import { logAction } from '@/lib/audit';
import JobStageStrip from '@/components/production/JobStageStrip';
import ExecutionLifecycle from '@/components/lifecycle/ExecutionLifecycle';
import CommunicationHub from '@/components/CommunicationHub';
import CreateInvoiceFromJobButton from '@/components/billing/CreateInvoiceFromJobButton';
import EntityRail from '@/components/EntityRail';
import RecordHistoryPanel from '@/components/RecordHistoryPanel';
import CancelExitButton from '@/components/CancelExitButton';

const JOB_TYPES = [
  'aligner', 'retainer', 'splint', 'model',
  'crown_bridge', 'veneer', 'denture', 'implant_guide',
  'surgical_guide', 'whitening_tray', 'night_guard',
  'space_maintainer', 'mouthguard', 'other',
];
const ARCH_OPTIONS = ['upper', 'lower', 'both'];
const PRIORITIES = ['normal', 'rush', 'urgent'];
const MATERIALS = ['PET-G', 'Zendura', 'Essix ACE', 'Duran', 'Biolon', 'Other'];

const STAGE_LABELS: Record<string, string> = {
  queued: 'Queued',
  in_progress: 'In Progress',
  qc: 'Quality Check',
  ready_dispatch: 'Ready for Dispatch',
  dispatched: 'Dispatched',
  delivered: 'Delivered',
};

export default function ProductionJobEntry() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { isAdmin, isDesigner, isProduction, isClient } = useRole();
  const { access } = useModuleAccess();
  const isEdit = !!id && id !== 'new';
  const isReadOnly = access === 'read' || isClient;
  const isExternalView = isClient || access === 'read';
  const showDesignFields = isAdmin || isDesigner || access === 'full';
  const showProductionFields = isAdmin || isProduction || access === 'full';

  const [form, setForm] = useState({
    job_type: 'aligner',
    arch: 'both',
    stage_count: 14,
    material: '',
    priority: 'normal',
    expected_ship_date: '',
    notes: '',
    case_request_id: '',
    display_id: '',
    current_stage: 'scan_received',
    assigned_designer: '',
    assigned_technician: '',
    upper_aligner_count: 0,
    lower_aligner_count: 0,
    treatment_plan_id: '' as string | null,
  });
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(isEdit);
  const [userName, setUserName] = useState('');

  const [patientName, setPatientName] = useState('');
  const [patientId, setPatientId] = useState('');
  const [caseDisplayId, setCaseDisplayId] = useState('');

  useEffect(() => {
    if (user?.id) {
      supabase.from('profiles').select('display_name').eq('user_id', user.id).single().then(({ data }) => {
        setUserName(data?.display_name || user.email || '');
      });
    }
  }, [user]);

  useEffect(() => {
    if (!isEdit) return;
    supabase.from('production_jobs').select('*, patients(patient_name), case_requests(display_id, patient_name)').eq('id', id).single().then(({ data }) => {
      if (data) {
        setForm({
          job_type: data.job_type,
          arch: data.arch,
          stage_count: data.stage_count,
          material: data.material || '',
          priority: data.priority,
          expected_ship_date: data.expected_ship_date || '',
          notes: data.notes || '',
          case_request_id: data.case_request_id || '',
          display_id: data.display_id || '',
          current_stage: data.current_stage || 'scan_received',
          assigned_designer: data.assigned_designer || '',
          assigned_technician: data.assigned_technician || '',
          upper_aligner_count: (data as any).upper_aligner_count ?? 0,
          lower_aligner_count: (data as any).lower_aligner_count ?? 0,
          treatment_plan_id: (data as any).treatment_plan_id ?? null,
        });
        setPatientName((data as any).patients?.patient_name || (data as any).case_requests?.patient_name || '');
        setPatientId(data.patient_id || '');
        setCaseDisplayId((data as any).case_requests?.display_id || '');
      }
      setLoading(false);
    });
  }, [id, isEdit]);

  const handleSave = async () => {
    if (isReadOnly) return;
    setSaving(true);
    const payload: any = {
      job_type: form.job_type,
      arch: form.arch,
      stage_count: form.stage_count,
      material: form.material || null,
      priority: form.priority,
      expected_ship_date: form.expected_ship_date || null,
      notes: form.notes || null,
      display_id: form.display_id || null,
      case_request_id: form.case_request_id || null,
      upper_aligner_count: form.job_type === 'aligner' ? (form.upper_aligner_count || null) : null,
      lower_aligner_count: form.job_type === 'aligner' ? (form.lower_aligner_count || null) : null,
      status: 'in_progress' as const,
      updated_at: new Date().toISOString(),
    };

    if (!isEdit) {
      payload.current_stage = 'scan_received';
      payload.created_by = user?.id;
    }

    if (isEdit) {
      const { updateProductionJob } = await import('@/services/production');
      const res = await updateProductionJob(id!, payload, { patientId: patientId || null });
      if (!res.saved) {
        toast.error('Failed to update');
      } else {
        await logAction({
          action: 'Job Updated',
          target_type: 'production_job',
          target_id: id!,
          target_name: patientName || form.display_id || 'Job',
          user_id: user!.id,
          user_name: userName,
          details: 'Production job updated',
        });
        toast.success('Job updated');
        navigate('/production');
      }
    } else {
      const { createProductionJob } = await import('@/services/production');
      const res = await createProductionJob(payload, { patientId: patientId || null });
      if (!res.saved) {
        toast.error('Failed to create: ' + res.error);
      } else {
        await logAction({
          action: 'Job Created',
          target_type: 'production_job',
          target_id: (res.data as { id: string }).id,
          target_name: form.display_id || 'New Job',
          user_id: user!.id,
          user_name: userName,
          details: `${form.job_type} job created`,
        });
        toast.success('Job created');
        navigate('/production');
      }
    }
    setSaving(false);
  };

  if (loading) {
    return <div className="p-6 flex items-center justify-center"><div className="animate-pulse text-muted-foreground">Loading...</div></div>;
  }

  return (
    <div className="p-4 md:p-6 max-w-2xl mx-auto space-y-6">
      <div className="flex items-center gap-2 flex-wrap">
        <Button variant="ghost" size="icon" onClick={() => navigate('/production')}>
          <ArrowLeft className="h-4 w-4" />
        </Button>
        <h1 className="text-xl font-bold">{isEdit ? (isReadOnly ? 'View Production Job' : 'Edit Production Job') : 'New Production Job'}</h1>
        {isReadOnly && <Badge variant="secondary" className="text-xs">View Only</Badge>}
        <div className="ml-auto flex items-center gap-2">
          {isEdit && id && !isExternalView && patientId && (
            <CreateInvoiceFromJobButton
              jobId={id}
              patientId={patientId}
              patientName={patientName}
              planId={form.treatment_plan_id || null}
              jobType={form.job_type}
              upperAlignerCount={form.upper_aligner_count}
              lowerAlignerCount={form.lower_aligner_count}
            />
          )}
        </div>
      </div>

      {/* Relational context badges */}
      {isEdit && (patientName || caseDisplayId) && (
        <div className="flex gap-2 flex-wrap">
          {patientId && <EntityRail patientId={patientId} />}
          {patientName && patientId && (
            <Badge variant="outline" className="text-xs cursor-pointer hover:bg-accent" onClick={() => navigate(`/patient/${patientId}`)}>
              👤 {patientName}
            </Badge>
          )}
          {caseDisplayId && (
            <Badge variant="outline" className="text-xs cursor-pointer hover:bg-accent" onClick={() => navigate(`/work-order/${form.case_request_id}`)}>
              📋 {caseDisplayId}
            </Badge>
          )}
        </div>
      )}

      {/* Job-scoped Stage Strip — mobile-friendly mini-Kanban for THIS job */}
      {isEdit && id && !isExternalView && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">Stage Pipeline</CardTitle>
          </CardHeader>
          <CardContent>
            <JobStageStrip
              jobId={id}
              patientId={patientId || null}
              caseRequestId={form.case_request_id || null}
              currentStage={form.current_stage}
              jobDisplayId={patientName || form.display_id || 'Job'}
              onChanged={(s) => setForm(p => ({ ...p, current_stage: s }))}
            />
          </CardContent>
        </Card>
      )}

      {/* External / client view: show only stage status */}
      {isExternalView && isEdit && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Job Status</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex items-center gap-3">
              <span className="text-sm text-muted-foreground">Current Stage:</span>
              <Badge variant="default">{STAGE_LABELS[form.current_stage] || form.current_stage}</Badge>
            </div>
            <div className="flex items-center gap-3">
              <span className="text-sm text-muted-foreground">Job Type:</span>
              <span className="text-sm capitalize">{form.job_type}</span>
            </div>
            <div className="flex items-center gap-3">
              <span className="text-sm text-muted-foreground">Priority:</span>
              <Badge variant={form.priority === 'urgent' ? 'destructive' : form.priority === 'rush' ? 'default' : 'secondary'}>{form.priority}</Badge>
            </div>
            {form.expected_ship_date && (
              <div className="flex items-center gap-3">
                <span className="text-sm text-muted-foreground">Expected Ship:</span>
                <span className="text-sm">{form.expected_ship_date}</span>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Full details — internal staff only */}
      {!isExternalView && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Job Details</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label>Job ID / Label</Label>
                <Input className="mt-1" placeholder="e.g. JOB-001" value={form.display_id}
                  onChange={e => setForm(p => ({ ...p, display_id: e.target.value }))} disabled={isReadOnly} />
              </div>
              <div>
                <Label>Job Type</Label>
                <Select value={form.job_type} onValueChange={v => setForm(p => ({ ...p, job_type: v }))} disabled={isReadOnly}>
                  <SelectTrigger className="mt-1"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {JOB_TYPES.map(t => <SelectItem key={t} value={t} className="capitalize">{t}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-4">
              <div>
                <Label>Arch</Label>
                <Select value={form.arch} onValueChange={v => setForm(p => ({ ...p, arch: v }))} disabled={isReadOnly}>
                  <SelectTrigger className="mt-1"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {ARCH_OPTIONS.map(a => <SelectItem key={a} value={a} className="capitalize">{a}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label>Stages</Label>
                <Input type="number" className="mt-1" min={1} max={99} value={form.stage_count}
                  onChange={e => setForm(p => ({ ...p, stage_count: parseInt(e.target.value) || 1 }))} disabled={isReadOnly} />
              </div>
              <div>
                <Label>Priority</Label>
                <Select value={form.priority} onValueChange={v => setForm(p => ({ ...p, priority: v }))} disabled={isReadOnly}>
                  <SelectTrigger className="mt-1"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {PRIORITIES.map(p => <SelectItem key={p} value={p} className="capitalize">{p}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            </div>

            {/* Material — shown to production / admin / coordinator */}
            {showProductionFields && (
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <Label>Material</Label>
                  <Select value={form.material} onValueChange={v => setForm(p => ({ ...p, material: v }))} disabled={isReadOnly}>
                    <SelectTrigger className="mt-1"><SelectValue placeholder="Select material" /></SelectTrigger>
                    <SelectContent>
                      {MATERIALS.map(m => <SelectItem key={m} value={m}>{m}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label>Expected Ship Date</Label>
                  <Input type="date" className="mt-1" value={form.expected_ship_date}
                    onChange={e => setForm(p => ({ ...p, expected_ship_date: e.target.value }))} disabled={isReadOnly} />
                </div>
              </div>
            )}

            {/* Aligner-specific upper/lower counts */}
            {form.job_type === 'aligner' && (
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <Label>Upper Aligners</Label>
                  <Input type="number" min={0} max={99} className="mt-1" value={form.upper_aligner_count}
                    onChange={e => setForm(p => ({ ...p, upper_aligner_count: parseInt(e.target.value) || 0 }))}
                    disabled={isReadOnly} />
                </div>
                <div>
                  <Label>Lower Aligners</Label>
                  <Input type="number" min={0} max={99} className="mt-1" value={form.lower_aligner_count}
                    onChange={e => setForm(p => ({ ...p, lower_aligner_count: parseInt(e.target.value) || 0 }))}
                    disabled={isReadOnly} />
                </div>
              </div>
            )}

            {/* Current stage display for edit */}
            {isEdit && (
              <div>
                <Label>Current Stage</Label>
                <div className="mt-1">
                  <Badge variant="default">{STAGE_LABELS[form.current_stage] || form.current_stage}</Badge>
                </div>
              </div>
            )}

            <div>
              <Label>Notes</Label>
              <Textarea className="mt-1" rows={3} value={form.notes}
                onChange={e => setForm(p => ({ ...p, notes: e.target.value }))}
                placeholder="Special instructions, requirements..." disabled={isReadOnly} />
            </div>

            {!isReadOnly && (
              <div className="flex flex-col-reverse sm:flex-row gap-2">
                <CancelExitButton to="/production" size="default" className="w-full sm:w-auto" disabled={saving} />
                <Button className="w-full" onClick={handleSave} disabled={saving}>
                  <Save className="h-4 w-4 mr-2" /> {isEdit ? 'Update Job' : 'Create Job'}
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Execution Lifecycle — unified cross-module narrative for this project */}
      {isEdit && id && !isExternalView && patientId && (
        <>
          <Separator />
          <Card>
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2">
                <Activity className="h-4 w-4" /> Execution Lifecycle
              </CardTitle>
            </CardHeader>
            <CardContent>
              <ExecutionLifecycle patientId={patientId} jobId={id} />
            </CardContent>
          </Card>
        </>
      )}

      {/* Communication Hub — for staff on existing jobs */}
      {isEdit && id && !isExternalView && (
        <RecordHistoryPanel entityType="production_job" entityId={id} />
      )}
      {isEdit && id && !isExternalView && (
        <>
          <Separator />
          <Card>
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2">
                <MessageSquare className="h-4 w-4" /> Job Communications
              </CardTitle>
            </CardHeader>
            <CardContent>
              <CommunicationHub
                caseId={patientId || undefined}
                relatedType="production_job"
                relatedId={id}
              />
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
