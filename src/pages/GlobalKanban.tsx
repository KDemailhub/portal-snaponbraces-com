import { useState, useEffect, useMemo } from 'react';
import { formatDate } from '@/lib/utils';
import { useNavigate } from '@/lib/router-compat';
import { useAuth } from '@/hooks/useAuth';
import { useEffectiveUser } from '@/hooks/useEffectiveUser';
import { useRole } from '@/hooks/useRole';
import { useUserScope } from '@/hooks/useUserScope';
import { supabase } from '@/integrations/supabase/client';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Progress } from '@/components/ui/progress';
import { DragDropContext, Droppable, Draggable, DropResult } from '@hello-pangea/dnd';
import { format, differenceInDays, differenceInHours } from 'date-fns';
import { Calendar, Lock, Search, ArrowUpDown, CheckCircle2, XCircle, Ban, Eye, Paperclip, User, MessageSquare, AlertTriangle, LayoutGrid, List } from 'lucide-react';
import { toast } from 'sonner';
import { PlanWithContext } from '@/types';
import { logAction } from '@/lib/audit';
import { sendNotification } from '@/lib/notifications';
import { logStateChange } from '@/lib/state-change';
import { guardedTransition } from '@/lib/guarded-transition';
import { createInvoice as svcCreateInvoice } from '@/services/billing';
import { updateCaseStatus as svcUpdateCaseStatus } from '@/services/production';
import ReasonDialog from '@/components/ReasonDialog';
import WorkflowKanban from '@/components/WorkflowKanban';
import { WORKFLOW_LANES, getLane } from '@/lib/workflow-lanes';
import { usePermissions } from '@/hooks/usePermissions';
import KanbanTransferPopover from '@/components/kanban/KanbanTransferPopover';
import CardHistoryDrawer from '@/components/kanban/CardHistoryDrawer';
import LedgerBoardToggle from '@/components/kanban/LedgerBoardToggle';
import KanbanHelpPopover from '@/components/kanban/KanbanHelpPopover';
import type { EntityKind } from '@/lib/kanban-transfer';
import RelationalChip from '@/components/RelationalChip';
import { ReadFailure } from '@/components/ui/read-failure';
import { firstReadError } from '@/lib/read-error';

const PLAN_COLUMNS = [
  { id: 'draft', title: 'Draft', color: 'bg-muted-foreground' },
  { id: 'published', title: 'Published', color: 'bg-primary' },
  { id: 'ongoing', title: 'Ongoing', color: 'bg-info' },
  { id: 'hold', title: 'On Hold', color: 'bg-warning' },
  { id: 'approved', title: 'Approved', color: 'bg-success' },
  { id: 'rejected', title: 'Rejected', color: 'bg-destructive' },
  { id: 'completed', title: 'Completed', color: 'bg-primary' },
];

interface CaseItem {
  id: string;
  patient_id?: string | null;
  patient_name: string;
  status: string;
  request_type: string;
  created_at: string;
  display_id?: string;
  clinic_name?: string;
  doctor_name?: string;
  notes?: string;
  attachments?: { name: string }[];
  priority?: string;
  expected_due_date?: string;
}

interface EnrichedPlan extends PlanWithContext {
  doctor_name?: string;
  remarks_count?: number;
  attachment_count?: number;
}

type SortOption = 'date_desc' | 'date_asc' | 'name_az' | 'name_za';

export default function GlobalKanban() {
  const { user } = useAuth();
  const { effectiveUserId } = useEffectiveUser();
  const { isAdmin } = useRole();
  const { can } = usePermissions();
  const { canAccessPatient, loading: scopeLoading } = useUserScope();
  const navigate = useNavigate();
  const [plans, setPlans] = useState<EnrichedPlan[]>([]);
  const [caseRequests, setCaseRequests] = useState<CaseItem[]>([]);
  const [aligners, setAligners] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [activeView, setActiveView] = useState('plans');
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<SortOption>('date_desc');
  const [caseFilterStatus, setCaseFilterStatus] = useState('all');
  const [filterDoctor, setFilterDoctor] = useState('all');
  const [caseViewMode, setCaseViewMode] = useState<'list' | 'grid'>('list');

  useEffect(() => {
    if (scopeLoading) return;
    const fetchData = async () => {
      setLoadError(null);
      const [patientsRes, phasesRes, plansRes, casesRes, remarksRes, alignersRes] = await Promise.all([
        supabase.from('patients').select('id, patient_name, doctor_name, clinic_name, lab_name, company_name, user_id, primary_user_id, secondary_user_id').is('archived_at', null),
        supabase.from('phases').select('id, patient_id, phase_name').eq('is_deleted', false),
        supabase
          .from('treatment_plans')
          .select('id, plan_name, status, phase_id, created_at, updated_at, sort_order, share_token, is_finalized, plan_date, notes, case_request_id')
          .eq('is_deleted', false)
          .order('sort_order')
          .limit(2000),
        supabase.from('case_requests').select('id, patient_id, patient_name, status, request_type, created_at, display_id, clinic_name, doctor_name, lab_name, notes, attachments, is_deleted, user_id').eq('is_deleted', false),
        supabase.from('plan_remarks').select('plan_id'),
        supabase.from('aligner_treatments').select('id, patient_id, arch, status, current_aligner_number, total_aligners, start_date, days_per_aligner').order('created_at', { ascending: false }),
      ]);

      // A failed read must never look like an empty board — money and clinical
      // work is planned from these lanes.
      const err = firstReadError(patientsRes, phasesRes, plansRes, casesRes, remarksRes, alignersRes);
      if (err) {
        setLoadError(err);
        setLoading(false);
        return;
      }
      const patients = patientsRes.data;
      const phases = phasesRes.data;
      const planData = plansRes.data;
      const cases = casesRes.data;
      const remarkCounts = remarksRes.data;
      const alignerData = alignersRes.data;

      const remarkMap: Record<string, number> = {};
      remarkCounts?.forEach((r: any) => { remarkMap[r.plan_id] = (remarkMap[r.plan_id] || 0) + 1; });

      const enriched = (planData || []).map(plan => {
        const phase = phases?.find(ph => ph.id === plan.phase_id);
        const patient = patients?.find(p => p.id === phase?.patient_id);
        return {
          ...plan,
          patient_name: patient?.patient_name || 'Unknown',
          patient_id: patient?.id || '',
          phase_name: phase?.phase_name || '',
          doctor_name: (patient as any)?.doctor_name || undefined,
          remarks_count: remarkMap[plan.id] || 0,
          _patient: patient, // temp for filtering
        } as EnrichedPlan & { _patient?: any };
      });

      // RBAC: filter plans to only those whose patient the user can access
      const scopedPlans = isAdmin ? enriched : enriched.filter(p => {
        if (!p._patient) return false;
        return canAccessPatient(p._patient);
      });
      // Clean up temp field
      const cleanPlans = scopedPlans.map(({ _patient, ...rest }: any) => rest) as EnrichedPlan[];
      setPlans(cleanPlans);

      // RBAC: filter case requests for non-admin using entity-based scoping
      const scopeUid = (effectiveUserId || user?.id);
      const scopedCases = isAdmin ? (cases || []) : (cases || []).filter((c: any) => {
        if (c.user_id === scopeUid) return true;
        return canAccessPatient({
          id: c.id,
          clinic_name: c.clinic_name || null,
          doctor_name: c.doctor_name || null,
          lab_name: c.lab_name || null,
        });
      });
      setCaseRequests(scopedCases as unknown as CaseItem[]);

      // Aligners — enrich with patient name and apply scope
      const enrichedAligners = (alignerData || []).map((a: any) => {
        const p = patients?.find(pt => pt.id === a.patient_id);
        return { ...a, patient_name: p?.patient_name || 'Unknown', _patient: p };
      });
      const scopedAligners = isAdmin ? enrichedAligners : enrichedAligners.filter((a: any) => a._patient && canAccessPatient(a._patient));
      setAligners(scopedAligners.map(({ _patient, ...rest }: any) => rest));

      setLoading(false);
    };
    fetchData();
  }, [scopeLoading, isAdmin, reloadKey]);

  const uniqueDoctors = useMemo(() => [...new Set(plans.map(p => p.doctor_name).filter(Boolean))] as string[], [plans]);

  const filteredPlans = useMemo(() => {
    let result = plans;
    if (search) result = result.filter(p => p.patient_name.toLowerCase().includes(search.toLowerCase()) || p.plan_name.toLowerCase().includes(search.toLowerCase()));
    if (filterDoctor !== 'all') result = result.filter(p => p.doctor_name === filterDoctor);
    result.sort((a, b) => {
      switch (sortBy) {
        case 'name_az': return a.patient_name.localeCompare(b.patient_name);
        case 'name_za': return b.patient_name.localeCompare(a.patient_name);
        case 'date_asc': return new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
        default: return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
      }
    });
    return result;
  }, [plans, search, sortBy, filterDoctor]);

  const filteredCases = useMemo(() => {
    let result = caseRequests;
    if (search) result = result.filter(c => c.patient_name.toLowerCase().includes(search.toLowerCase()));
    if (caseFilterStatus !== 'all') result = result.filter(c => c.status === caseFilterStatus);
    result.sort((a, b) => {
      switch (sortBy) {
        case 'name_az': return a.patient_name.localeCompare(b.patient_name);
        case 'name_za': return b.patient_name.localeCompare(a.patient_name);
        case 'date_asc': return new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
        default: return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
      }
    });
    return result;
  }, [caseRequests, search, sortBy, caseFilterStatus]);

  const visibleColumns = useMemo(() => {
    return isAdmin ? PLAN_COLUMNS : PLAN_COLUMNS.filter(c => c.id !== 'draft');
  }, [isAdmin]);

  const planColumnsData = useMemo(() => {
    const data: Record<string, EnrichedPlan[]> = {};
    visibleColumns.forEach(col => { data[col.id] = filteredPlans.filter(p => p.status === col.id); });
    return data;
  }, [filteredPlans, visibleColumns]);

  // Toggle plan status for non-admin users (approve/reject)
  const togglePlanApproval = async (planId: string, newStatus: 'approved' | 'rejected') => {
    const plan = plans.find(p => p.id === planId);
    if (!plan) return;
    const t = await guardedTransition({ table: 'treatment_plans', id: planId, from: plan.status, to: newStatus });
    if (!t.ok) { toast.error(t.message || 'Could not update the plan'); return; }
    setPlans(prev => prev.map(p => p.id === planId ? { ...p, status: newStatus } : p));
    toast.success(`Plan ${newStatus}`);

    // Notify the plan owner about status change
    if (user) {
      const { data: phaseData } = await supabase.from('phases').select('patient_id').eq('id', plan.phase_id).single();
      if (phaseData) {
        const { data: patientData } = await supabase.from('patients').select('user_id, primary_user_id').eq('id', phaseData.patient_id).single();
        const targetUserId = patientData?.primary_user_id || patientData?.user_id;
        if (targetUserId && targetUserId !== user.id) {
          sendNotification({
            userId: targetUserId,
            // `rejected` used to fall through to the on-hold template, which told
            // the clinic the case was paused when it had actually been declined.
            eventType:
              newStatus === 'approved'
                ? 'case_accepted'
                : newStatus === 'rejected'
                  ? 'case_rejected'
                  : 'case_on_hold',
            placeholders: { patient_name: plan.patient_name, case_type: plan.plan_name, case_status: newStatus },
            link: `/plan/${planId}`,
          });
        }
      }
    }
  };

  const onPlanDragEnd = async (result: DropResult) => {
    if (!isAdmin) return;
    const { destination, draggableId } = result;
    if (!destination) return;
    const plan = plans.find(p => p.id === draggableId);
    if (!plan || plan.is_finalized) { toast.error('Finalized plans cannot be moved'); return; }
    const newStatus = destination.droppableId;
    const moved = await guardedTransition({ table: 'treatment_plans', id: draggableId, from: plan.status, to: newStatus });
    if (!moved.ok) { toast.error(moved.message || 'Could not move the plan'); return; }
    setPlans(prev => prev.map(p => p.id === draggableId ? { ...p, status: newStatus } : p));
    await logAction({ action: 'Kanban Move', target_type: 'plan', target_id: draggableId, target_name: plan.plan_name, user_id: user?.id || '', user_name: user?.email || '', details: `Plan moved to ${newStatus}`, old_value: plan.status, new_value: newStatus });
    
    // Auto-create draft invoice when plan is approved
    if (newStatus === 'approved' && plan.status !== 'approved') {
      try {
        // Find linked request type to get fee
        const { data: phaseData } = await supabase.from('phases').select('patient_id').eq('id', plan.phase_id).single();
        if (phaseData) {
          let fee = 0;
          const { data: caseReqs } = await supabase.from('case_requests').select('request_type').eq('patient_id', phaseData.patient_id).limit(1);
          if (caseReqs && caseReqs.length > 0) {
            const { data: reqPreset } = await supabase.from('presets').select('fee_usd').eq('category', 'request_type').eq('name', caseReqs[0].request_type).single();
            if (reqPreset) fee = reqPreset.fee_usd || 0;
          }
          // Route through the billing service so the duplicate-check, audit
          // log, and invoice.created domain event all fire. Raw insert here
          // silently bypassed all three and produced ghost invoices.
          const res = await svcCreateInvoice({
            patient_id: phaseData.patient_id,
            phase_id: plan.phase_id,
            patient_name: plan.patient_name,
            user_id: user?.id || '',
            status: 'draft',
            amount_usd: fee,
            currency_local: 'USD',
            exchange_rate: 1,
            fx_source: null,
            fx_captured_at: new Date().toISOString(),
            type: 'standard',
            merchant_details: { name: 'Admin', email: user?.email || '' },
            client_details: { name: plan.patient_name, email: '' },
            items: fee > 0 ? [{ description: plan.plan_name, qty: 1, rate: fee, amount: fee }] : [],
          });
          if (res.saved) toast.success('Draft invoice auto-created');
          else if ('conflicts' in res && res.conflicts.length > 0) toast.message('Invoice already exists for this plan');
        }
      } catch { /* silent fail for auto-invoice */ }
    }
    
    // Notify about plan status change via Kanban drag
    if (user && plan) {
      const { data: phData } = await supabase.from('phases').select('patient_id').eq('id', plan.phase_id).single();
      if (phData) {
        const { data: ptData } = await supabase.from('patients').select('user_id, primary_user_id').eq('id', phData.patient_id).single();
        const targetUid = ptData?.primary_user_id || ptData?.user_id;
        if (targetUid && targetUid !== user.id) {
          // `published` means the plan was shared, not completed — using the
          // case_completed template here misled patients about lifecycle state.
          const eventType = newStatus === 'completed'
            ? 'case_completed'
            : newStatus === 'published'
              ? 'case_published'
              : 'case_on_hold';
          sendNotification({
            userId: targetUid,
            eventType,
            placeholders: { patient_name: plan.patient_name, case_type: plan.plan_name, case_status: newStatus },
            link: `/plan/${plan.id}`,
          });
        }
      }
    }

    toast.success(`Moved to ${newStatus}`);
  };

  const updateCaseStatus = async (id: string, newStatus: string) => {
    // Route through the production service so case.status_changed event fires
    // (drives notifications + audit). Raw insert here previously skipped both.
    const prev = caseRequests.find((c) => c.id === id);
    const res = await svcUpdateCaseStatus(id, newStatus, [], {
      patientId: null,
      previousStatus: prev?.status ?? null,
    });
    if (res.saved) {
      setCaseRequests((p) => p.map((c) => (c.id === id ? { ...c, status: newStatus } : c)));
      toast.success(`Request ${newStatus.replace('_', ' ')}`);
    } else {
      toast.error(res.error || 'Could not update status');
    }
  };

  const statusColor = (s: string) => {
    const map: Record<string, string> = { pending: 'bg-warning', accepted: 'bg-success', in_progress: 'bg-info', on_hold: 'bg-warning', completed: 'bg-primary', discarded: 'bg-destructive', draft: 'bg-muted-foreground', rejected: 'bg-destructive' };
    return map[s] || 'bg-muted-foreground';
  };

  const getSlaInfo = (createdAt: string) => {
    const days = differenceInDays(new Date(), new Date(createdAt));
    const slaDays = 14; // default SLA
    const pct = Math.min((days / slaDays) * 100, 100);
    const color = pct >= 100 ? 'bg-destructive' : pct >= 75 ? 'bg-warning' : 'bg-primary';
    return { pct, color, daysLeft: Math.max(slaDays - days, 0) };
  };

  const ALIGNER_LANES = [
    { id: 'active', title: 'Active', color: 'bg-success' },
    { id: 'paused', title: 'Paused', color: 'bg-warning' },
    { id: 'completed', title: 'Completed', color: 'bg-primary' },
    { id: 'cancelled', title: 'Cancelled', color: 'bg-destructive' },
    { id: 'superseded', title: 'Superseded', color: 'bg-muted-foreground' },
  ];

  const filteredAligners = useMemo(() => {
    let result = aligners;
    if (search) result = result.filter(a => (a.patient_name || '').toLowerCase().includes(search.toLowerCase()));
    return result;
  }, [aligners, search]);

  const alignerColumnsData = useMemo(() => {
    const data: Record<string, any[]> = {};
    ALIGNER_LANES.forEach(l => { data[l.id] = filteredAligners.filter(a => a.status === l.id); });
    return data;
  }, [filteredAligners]);

  const onAlignerDragEnd = async (result: DropResult) => {
    if (!isAdmin) return;
    const { destination, draggableId } = result;
    if (!destination) return;
    const item = aligners.find(a => a.id === draggableId);
    if (!item || item.status === destination.droppableId) return;
    const newStatus = destination.droppableId;
    // For sensitive transitions, ask for a reason and route through logStateChange
    if (['paused', 'cancelled'].includes(newStatus)) {
      setPendingMove({ id: draggableId, oldStatus: item.status, newStatus, label: `${item.patient_name} · ${item.arch}`, patient_id: item.patient_id });
      return;
    }
    const movedAligner = await guardedTransition({ table: 'aligner_treatments', id: draggableId, from: item.status, to: newStatus });
    if (!movedAligner.ok) { toast.error(movedAligner.message || 'Failed to update'); return; }
    setAligners(prev => prev.map(a => a.id === draggableId ? { ...a, status: newStatus } : a));
    try {
      await logStateChange({
        entity_type: 'aligner_treatment', entity_id: draggableId, patient_id: item.patient_id,
        action: `status: ${newStatus}`, reason: `Kanban drag-drop`,
        old_value: item.status, new_value: newStatus,
        link: `/patient/${item.patient_id}?tab=aligners`,
      });
    } catch { /* non-blocking */ }
    toast.success(`Moved to ${newStatus}`);
  };

  // Pending sensitive Kanban move that needs a reason captured
  const [pendingMove, setPendingMove] = useState<{ id: string; oldStatus: string; newStatus: string; label: string; patient_id: string } | null>(null);


  const [historyCard, setHistoryCard] = useState<{ kind: EntityKind; id: string; title: string } | null>(null);

  return (
    <div className="min-h-screen bg-background">
      <main className="p-4">
        <PageHeader
          title="Kanban Board"
          description="Visual workflow for plans, case queue, and aligners."
          breadcrumbs={[{ label: 'Home', to: '/' }, { label: 'Operations' }, { label: 'Kanban Board' }]}
          actions={
            <>
              <LedgerBoardToggle active="board" />
              <KanbanHelpPopover />
            </>
          }
        />
        <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3 mb-4">
          <Tabs value={activeView} onValueChange={setActiveView} className="w-auto">
            <TabsList className="flex-wrap h-auto">
              <TabsTrigger value="plans" className="text-xs">Plans</TabsTrigger>
              <TabsTrigger value="cases" className="text-xs">Case Queue</TabsTrigger>
              <TabsTrigger value="aligners" className="text-xs">Aligners</TabsTrigger>
              {WORKFLOW_LANES.filter((l) => can(l.view.module, l.view.action)).map((l) => (
                <TabsTrigger key={l.id} value={l.id} className="text-xs">{l.label}</TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
          <div className="relative flex-1 max-w-sm">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input placeholder="Search..." className="pl-9 h-9" value={search} onChange={e => setSearch(e.target.value)} />
          </div>
          {activeView === 'plans' && uniqueDoctors.length > 0 && (
            <SearchableSelect
              value={filterDoctor}
              onValueChange={setFilterDoctor}
              className="w-32 h-9 text-xs"
              placeholder="Doctor"
              searchPlaceholder="Search doctors…"
              options={[{ value: 'all', label: 'All Doctors' }, ...uniqueDoctors.map(d => ({ value: d, label: d }))]}
            />
          )}
          {activeView === 'cases' && (
            <>
              <Select value={caseFilterStatus} onValueChange={setCaseFilterStatus}>
                <SelectTrigger className="w-32 h-9 text-xs"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Status</SelectItem>
                  <SelectItem value="pending">Pending</SelectItem>
                  <SelectItem value="accepted">Accepted</SelectItem>
                  <SelectItem value="in_progress">In Progress</SelectItem>
                  <SelectItem value="on_hold">On Hold</SelectItem>
                  <SelectItem value="completed">Completed</SelectItem>
                  <SelectItem value="discarded">Discarded</SelectItem>
                </SelectContent>
              </Select>
              <div className="flex items-center border rounded-md overflow-hidden">
                <Button variant={caseViewMode === 'list' ? 'secondary' : 'ghost'} size="sm" className="h-9 rounded-none" onClick={() => setCaseViewMode('list')}><List className="w-3 h-3" /></Button>
                <Button variant={caseViewMode === 'grid' ? 'secondary' : 'ghost'} size="sm" className="h-9 rounded-none" onClick={() => setCaseViewMode('grid')}><LayoutGrid className="w-3 h-3" /></Button>
              </div>
            </>
          )}
          <Select value={sortBy} onValueChange={v => setSortBy(v as SortOption)}>
            <SelectTrigger className="w-28 h-9 text-xs"><ArrowUpDown className="w-3 h-3 mr-1" /><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="date_desc">Newest</SelectItem>
              <SelectItem value="date_asc">Oldest</SelectItem>
              <SelectItem value="name_az">A-Z</SelectItem>
              <SelectItem value="name_za">Z-A</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {(() => {
          const workflowLane = getLane(activeView);
          if (workflowLane) return <WorkflowKanban lane={workflowLane} search={search} />;
          return null;
        })()}
        {!getLane(activeView) && loadError && (
          <ReadFailure
            what="the board"
            detail={loadError}
            onRetry={() => { setLoading(true); setReloadKey(k => k + 1); }}
          />
        )}
        {!getLane(activeView) && !loadError && (loading ? <p className="text-center py-10 text-muted-foreground">Loading...</p> : activeView === 'aligners' ? (
          <DragDropContext onDragEnd={onAlignerDragEnd}>
            <div className="flex gap-4 overflow-x-auto pb-4 min-h-[400px] md:min-h-[600px] snap-x snap-mandatory md:snap-none">
              {ALIGNER_LANES.map(lane => (
                <div key={lane.id} className="flex-shrink-0 w-72 sm:w-80 snap-start flex flex-col gap-3">
                  <div className="flex items-center gap-2 px-2">
                    <div className={`w-2 h-2 rounded-full ${lane.color}`} />
                    <h3 className="font-semibold text-sm">{lane.title}</h3>
                    <Badge variant="secondary" className="text-[10px] px-1.5 h-4">{alignerColumnsData[lane.id]?.length || 0}</Badge>
                  </div>
                  <Droppable droppableId={lane.id}>
                    {(provided, snapshot) => (
                      <div {...provided.droppableProps} ref={provided.innerRef}
                        className={`flex-1 rounded-lg border border-dashed p-2 transition-colors ${snapshot.isDraggingOver ? 'bg-accent/50 border-accent' : 'bg-muted/30 border-border/50'}`}>
                        <div className="space-y-2">
                          {alignerColumnsData[lane.id]?.map((a, index) => {
                            const pct = a.total_aligners > 0 ? Math.round((a.current_aligner_number / a.total_aligners) * 100) : 0;
                            return (
                              <Draggable key={a.id} draggableId={a.id} index={index} isDragDisabled={!isAdmin}>
                                {(provided, snapshot) => (
                                  <Card ref={provided.innerRef} {...provided.draggableProps} {...provided.dragHandleProps}
                                    className={`shadow-xs hover:shadow-md transition-shadow cursor-pointer ${snapshot.isDragging ? 'ring-2 ring-primary' : ''}`}
                                    onClick={() => navigate(`/patient/${a.patient_id}?tab=aligners`)}>
                                    <CardContent className="p-3 space-y-2">
                                      <div className="flex items-center justify-between gap-1">
                                        {a.patient_id ? (
                                          <RelationalChip type="patient" id={a.patient_id} label={a.patient_name} variant="secondary" className="font-bold text-xs max-w-full" />
                                        ) : (
                                          <h4 className="font-bold text-sm truncate">{a.patient_name}</h4>
                                        )}
                                        <div className="flex items-center gap-1 shrink-0">
                                          <Badge variant="outline" className="text-[9px] uppercase">{a.arch}</Badge>
                                          <KanbanTransferPopover
                                            kind={'aligner_treatment' as any}
                                            id={a.id}
                                            patientId={a.patient_id}
                                            currentStatus={a.status}
                                            columns={ALIGNER_LANES.map(l => ({ id: l.id, title: l.title }))}
                                            disabled={!isAdmin}
                                            onMoved={(next) => setAligners(prev => prev.map(x => x.id === a.id ? { ...x, status: next } : x))}
                                            onOpenHistory={() => setHistoryCard({ kind: 'aligner_treatment' as any, id: a.id, title: a.patient_name })}
                                          />
                                        </div>
                                      </div>
                                      <div className="flex items-center justify-between text-[10px] text-muted-foreground">
                                        <span className="tabular-nums">Stage {a.current_aligner_number}/{a.total_aligners}</span>
                                        <span>{pct}%</span>
                                      </div>
                                      <Progress value={pct} className="h-1" />
                                      <div className="text-[10px] text-muted-foreground">
                                        Started {formatDate(a.start_date)} · {a.days_per_aligner}d/stage
                                      </div>
                                    </CardContent>
                                  </Card>
                                )}
                              </Draggable>
                            );
                          })}
                          {provided.placeholder}
                        </div>
                      </div>
                    )}
                  </Droppable>
                </div>
              ))}
            </div>
          </DragDropContext>
        ) : activeView === 'plans' ? (
          <DragDropContext onDragEnd={onPlanDragEnd}>
            <div className="flex gap-4 overflow-x-auto pb-4 min-h-[400px] md:min-h-[600px] snap-x snap-mandatory md:snap-none">
              {visibleColumns.map(column => (
                <div key={column.id} className="flex-shrink-0 w-72 sm:w-80 snap-start flex flex-col gap-3">
                  <div className="flex items-center gap-2 px-2">
                    <div className={`w-2 h-2 rounded-full ${column.color}`} />
                    <h3 className="font-semibold text-sm">{column.title}</h3>
                    <Badge variant="secondary" className="text-[10px] px-1.5 h-4">{planColumnsData[column.id]?.length || 0}</Badge>
                  </div>
                  <Droppable droppableId={column.id}>
                    {(provided, snapshot) => (
                      <div {...provided.droppableProps} ref={provided.innerRef}
                        className={`flex-1 rounded-lg border border-dashed p-2 transition-colors ${snapshot.isDraggingOver ? 'bg-accent/50 border-accent' : 'bg-muted/30 border-border/50'}`}>
                        <div className="space-y-2">
                          {planColumnsData[column.id]?.map((plan, index) => {
                            const sla = getSlaInfo(plan.created_at);
                            return (
                                <Draggable key={plan.id} draggableId={plan.id} index={index} isDragDisabled={!isAdmin}>
                                {(provided, snapshot) => (
                                  <Card ref={provided.innerRef} {...provided.draggableProps} {...provided.dragHandleProps}
                                    className={`shadow-xs hover:shadow-md transition-shadow cursor-pointer ${snapshot.isDragging ? 'ring-2 ring-primary' : ''}`}
                                    onClick={() => navigate(`/plan/${plan.id}`)}>
                                    <CardContent className="p-3 space-y-2">
                                      <div className="flex items-center justify-between gap-1">
                                        {plan.patient_id ? (
                                          <RelationalChip type="patient" id={plan.patient_id} label={plan.patient_name} variant="secondary" className="font-bold text-xs max-w-full" />
                                        ) : (
                                          <h4 className="font-bold text-sm truncate">{plan.patient_name}</h4>
                                        )}
                                      <div className="flex items-center gap-1 shrink-0">
                                        {plan.is_finalized && <Lock className="w-3 h-3 text-warning" />}
                                        {sla.daysLeft <= 2 && sla.pct < 100 && <AlertTriangle className="w-3 h-3 text-warning" />}
                                        <KanbanTransferPopover
                                          kind="treatment_plan"
                                          id={plan.id}
                                          patientId={plan.patient_id}
                                          currentStatus={plan.status}
                                          columns={visibleColumns.map(c => ({ id: c.id, title: c.title }))}
                                          disabled={!isAdmin || plan.is_finalized}
                                          onMoved={(next) => setPlans(prev => prev.map(p => p.id === plan.id ? { ...p, status: next } : p))}
                                          onOpenHistory={() => setHistoryCard({ kind: 'treatment_plan', id: plan.id, title: plan.patient_name })}
                                        />
                                      </div>
                                    </div>
                                      <div className="flex flex-wrap gap-1">
                                        <Badge variant="outline" className="text-[9px] h-4">{plan.phase_name}</Badge>
                                        <RelationalChip type="plan" id={plan.id} label={plan.plan_name} className="text-[9px] h-4" />
                                      </div>
                                      {plan.doctor_name && (
                                        <div className="flex items-center gap-1 text-[10px] text-muted-foreground">
                                          <User className="w-3 h-3" />
                                          <span className="truncate">{plan.doctor_name}</span>
                                        </div>
                                      )}
                                      <div className="flex items-center justify-between text-[10px] text-muted-foreground">
                                        <div className="flex items-center gap-2">
                                          <span className="flex items-center gap-0.5">
                                            <Calendar className="w-3 h-3" />
                                            {plan.plan_date ? formatDate(plan.plan_date) : 'No date'}
                                          </span>
                                          {(plan.remarks_count || 0) > 0 && (
                                            <span className="flex items-center gap-0.5">
                                              <MessageSquare className="w-3 h-3" />
                                              {plan.remarks_count}
                                            </span>
                                          )}
                                        </div>
                                      </div>
                                      {/* Approve/Reject for non-admin users */}
                                      {!isAdmin && (plan.status === 'published' || plan.status === 'ongoing') && (
                                        <div className="flex gap-1 pt-1" onClick={e => e.stopPropagation()}>
                                          <Button variant="outline" size="sm" className="h-6 text-[10px] text-success flex-1" onClick={() => togglePlanApproval(plan.id, 'approved')}>
                                            <CheckCircle2 className="w-3 h-3 mr-0.5" /> Approve
                                          </Button>
                                          <Button variant="outline" size="sm" className="h-6 text-[10px] text-destructive flex-1" onClick={() => togglePlanApproval(plan.id, 'rejected')}>
                                            <XCircle className="w-3 h-3 mr-0.5" /> Reject
                                          </Button>
                                        </div>
                                      )}
                                      {/* SLA Progress */}
                                      <div className="space-y-0.5">
                                        <div className="flex items-center justify-between text-[9px] text-muted-foreground">
                                          <span>SLA</span>
                                          <span>{sla.daysLeft}d left</span>
                                        </div>
                                        <Progress value={sla.pct} className="h-1" />
                                      </div>
                                    </CardContent>
                                  </Card>
                                )}
                              </Draggable>
                            );
                          })}
                          {provided.placeholder}
                        </div>
                      </div>
                    )}
                  </Droppable>
                </div>
              ))}
            </div>
          </DragDropContext>
        ) : (
          /* Case Approval Queue */
          <div className={caseViewMode === 'grid' ? 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4' : 'space-y-3'}>
            {filteredCases.length === 0 ? (
              <p className="text-center py-10 text-muted-foreground col-span-full">No case requests found</p>
            ) : filteredCases.map(c => {
              const attachCount = Array.isArray(c.attachments) ? c.attachments.length : 0;
              return caseViewMode === 'grid' ? (
                <Card key={c.id} className="hover:shadow-md transition-shadow cursor-pointer" onClick={() => navigate(`/work-order/${c.id}`)}>
                  <CardContent className="p-4 space-y-2">
                    <div className="flex items-center justify-between">
                      {c.patient_id ? (
                        <RelationalChip type="patient" id={c.patient_id} label={c.patient_name} variant="secondary" className="text-xs max-w-full" />
                      ) : (
                        <span className="font-medium text-sm truncate">{c.patient_name}</span>
                      )}
                      <div className={`w-2 h-2 rounded-full ${statusColor(c.status)}`} />
                    </div>
                    <div className="flex flex-wrap gap-1">
                      <RelationalChip type="case" id={c.id} label={c.display_id || c.status.replace('_', ' ')} className="text-[10px]" />
                    </div>
                    <p className="text-xs text-muted-foreground">{c.request_type}</p>
                    <p className="text-[10px] text-muted-foreground">{formatDate(c.created_at)}</p>
                    {c.doctor_name && <p className="text-[10px] text-muted-foreground">{c.doctor_name}</p>}
                    <div className="flex gap-1 flex-wrap pt-1" onClick={e => e.stopPropagation()}>
                      {isAdmin && c.status === 'pending' && (
                        <>
                          <Button variant="ghost" size="sm" className="text-success h-6 text-[10px]" onClick={() => updateCaseStatus(c.id, 'accepted')}>Accept</Button>
                          <Button variant="ghost" size="sm" className="text-destructive h-6 text-[10px]" onClick={() => updateCaseStatus(c.id, 'rejected')}>Reject</Button>
                        </>
                      )}
                    </div>
                  </CardContent>
                </Card>
              ) : (
                <Card key={c.id} className="hover:shadow-md transition-shadow">
                  <CardContent className="p-4 flex items-center justify-between">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <div className={`w-2 h-2 rounded-full ${statusColor(c.status)}`} />
                        <span className="font-medium text-sm">{c.patient_name}</span>
                        <Badge variant="outline" className="text-[10px]">{c.status.replace('_', ' ')}</Badge>
                        {c.display_id && <span className="text-[10px] text-muted-foreground font-mono">{c.display_id}</span>}
                        {attachCount > 0 && (
                          <span className="flex items-center gap-0.5 text-[10px] text-muted-foreground">
                            <Paperclip className="w-3 h-3" /> {attachCount}
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-muted-foreground mt-1">
                        {c.request_type} • {formatDate(c.created_at)}
                        {c.doctor_name && ` • ${c.doctor_name}`}
                        {c.clinic_name && ` • ${c.clinic_name}`}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0 flex-wrap">
                      {isAdmin && (
                        <>
                          {c.status === 'pending' && (
                            <>
                              <Button variant="ghost" size="sm" className="text-success h-8" onClick={() => updateCaseStatus(c.id, 'accepted')} title="Accept">
                                <CheckCircle2 className="w-4 h-4" />
                              </Button>
                              <Button variant="ghost" size="sm" className="text-destructive h-8" onClick={() => updateCaseStatus(c.id, 'rejected')} title="Reject">
                                <XCircle className="w-4 h-4" />
                              </Button>
                            </>
                          )}
                          {c.status === 'accepted' && (
                            <Button variant="ghost" size="sm" className="text-info h-8 text-xs" onClick={() => updateCaseStatus(c.id, 'in_progress')}>Start</Button>
                          )}
                          {(c.status === 'in_progress' || c.status === 'accepted') && (
                            <Button variant="ghost" size="sm" className="text-warning h-8 text-xs" onClick={() => updateCaseStatus(c.id, 'on_hold')}>Hold</Button>
                          )}
                          {(c.status === 'in_progress' || c.status === 'on_hold') && (
                            <Button variant="ghost" size="sm" className="text-primary h-8 text-xs" onClick={() => updateCaseStatus(c.id, 'completed')}>Done</Button>
                          )}
                          {c.status !== 'discarded' && c.status !== 'completed' && (
                            <Button variant="ghost" size="sm" className="text-destructive h-8" onClick={() => updateCaseStatus(c.id, 'discarded')} title="Discard">
                              <Ban className="w-3 h-3" />
                            </Button>
                          )}
                        </>
                      )}
                      <Button variant="ghost" size="sm" className="h-8" onClick={() => navigate(`/work-order/${c.id}`)}>
                        <Eye className="w-4 h-4" />
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        ))}
      </main>
      <ReasonDialog
        open={!!pendingMove}
        onOpenChange={(o) => !o && setPendingMove(null)}
        title={pendingMove ? `Move ${pendingMove.label} → ${pendingMove.newStatus}` : ''}
        description="A reason is required for pause / cancel transitions and will be posted to the patient timeline."
        presetReasons={pendingMove?.newStatus === 'paused'
          ? ['Patient on travel', 'Awaiting payment', 'Awaiting refinement', 'Doctor advised pause']
          : ['Treatment abandoned', 'Replaced by refinement', 'Unsuitable case', 'Patient request']}
        confirmLabel="Confirm move"
        destructive={pendingMove?.newStatus === 'cancelled'}
        onConfirm={async (reason) => {
          if (!pendingMove) return;
          const res = await guardedTransition({ table: 'aligner_treatments', id: pendingMove.id, from: pendingMove.oldStatus, to: pendingMove.newStatus });
          if (!res.ok) throw new Error(res.message || 'Could not move this treatment');
          setAligners(prev => prev.map(a => a.id === pendingMove.id ? { ...a, status: pendingMove.newStatus } : a));
          await logStateChange({
            entity_type: 'aligner_treatment', entity_id: pendingMove.id, patient_id: pendingMove.patient_id,
            action: pendingMove.newStatus, reason,
            old_value: pendingMove.oldStatus, new_value: pendingMove.newStatus,
            link: `/patient/${pendingMove.patient_id}?tab=aligners`,
          });
          toast.success(`Moved to ${pendingMove.newStatus}`);
          setPendingMove(null);
        }}
      />
      {historyCard && (
        <CardHistoryDrawer
          open={!!historyCard}
          onOpenChange={(o) => !o && setHistoryCard(null)}
          kind={historyCard.kind}
          id={historyCard.id}
          title={historyCard.title}
        />
      )}
    </div>
  );
}
