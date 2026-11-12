import { useEffect, useMemo, useState } from 'react';
import { EXCLUDE_ESTIMATES } from '@/lib/invoice-scope';
import { useParams, useNavigate } from '@/lib/router-compat';
import { supabase } from '@/integrations/supabase/client';
import { useRole } from '@/hooks/useRole';
import { buildCareFlow, CareFlowSnapshot, StageId } from '@/lib/careflow-stages';
import CareFlowTimeline from '@/components/caseflow/CareFlowTimeline';
import RoleWorkspace, { LensRole } from '@/components/caseflow/RoleWorkspace';
import ContextRail from '@/components/caseflow/ContextRail';
import SmartNextStep from '@/components/caseflow/SmartNextStep';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Sheet, SheetContent, SheetTrigger } from '@/components/ui/sheet';
import { Eye, ListTree, PanelRight, FileDown, Network as NetworkIcon } from 'lucide-react';
import { Link } from '@/lib/router-compat';
import BackButton from '@/components/BackButton';
import { exportCasePdf } from '@/lib/case-pdf';
import { toast } from 'sonner';

const ROLE_TO_LENS = (role: string | null): LensRole => {
  switch (role) {
    case 'receptionist': return 'receptionist';
    case 'doctor': return 'doctor';
    case 'production':
    case 'designer':
    case 'lab': return 'technician';
    case 'accounts': return 'accounts';
    case 'admin':
    case 'coordinator': return 'owner';
    case 'patient': return 'patient';
    default: return 'doctor';
  }
};

interface RailData {
  patientId: string;
  findingsCount: number;
  plansCount: number;
  invoiceTotal: number;
  invoiceBalance: number;
  productionStage?: string | null;
  filesCount: number;
  tasksOpen: number;
  unreadMessages: number;
}

export default function CaseGraph() {
  const { patientId } = useParams<{ patientId: string }>();
  const navigate = useNavigate();
  const { role, isAdmin } = useRole();

  const [patientName, setPatientName] = useState<string>('');
  const [snapshot, setSnapshot] = useState<CareFlowSnapshot | null>(null);
  const [selectedStage, setSelectedStage] = useState<StageId | null>(null);
  const [rail, setRail] = useState<RailData | null>(null);
  const [lensOverride, setLensOverride] = useState<LensRole | null>(null);
  const [loading, setLoading] = useState(true);

  const lens = lensOverride || ROLE_TO_LENS(role);

  useEffect(() => {
    if (!patientId) return;
    let cancelled = false;
    (async () => {
      setLoading(true);
      const [{ data: patient }, snap, ...rest] = await Promise.all([
        supabase.from('patients').select('patient_name').eq('id', patientId).maybeSingle(),
        buildCareFlow(patientId),
        supabase.from('clinical_findings').select('id', { count: 'exact', head: true }).eq('patient_id', patientId).eq('is_deleted', false),
        supabase.from('treatment_plans').select('id, phases!inner(patient_id)', { count: 'exact', head: true }).eq('phases.patient_id', patientId).eq('is_deleted', false),
        supabase.from('invoices').select('amount_usd, balance_due, status').eq('patient_id', patientId).eq('is_deleted', false).or(EXCLUDE_ESTIMATES),
        supabase.from('production_jobs').select('current_stage').eq('patient_id', patientId).eq('is_deleted', false).order('created_at', { ascending: false }).limit(1).maybeSingle(),
        supabase.from('assets').select('id', { count: 'exact', head: true }).eq('related_id', patientId).eq('is_deleted', false),
        supabase.from('tasks').select('id', { count: 'exact', head: true }).eq('patient_id', patientId).neq('status', 'completed'),
      ]);
      if (cancelled) return;

      const findingsCount = (rest[0] as { count: number | null }).count ?? 0;
      const plansCount = (rest[1] as { count: number | null }).count ?? 0;
      const invoices = (rest[2] as { data: { amount_usd: number; balance_due: number | null; status: string }[] | null }).data ?? [];
      const invoiceTotal = invoices.reduce((s, i) => s + Number(i.amount_usd || 0), 0);
      const invoiceBalance = invoices.reduce((s, i) => s + Number(i.balance_due ?? i.amount_usd ?? 0), 0);
      const productionStage = (rest[3] as { data: { current_stage: string | null } | null }).data?.current_stage ?? null;
      const filesCount = (rest[4] as { count: number | null }).count ?? 0;
      const tasksOpen = (rest[5] as { count: number | null }).count ?? 0;

      setPatientName(patient?.patient_name || 'Patient');
      setSnapshot(snap);
      setSelectedStage(snap.currentStageId);
      setRail({ patientId, findingsCount, plansCount, invoiceTotal, invoiceBalance, productionStage, filesCount, tasksOpen, unreadMessages: 0 });
      setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [patientId]);

  const kpis = useMemo(() => {
    if (!snapshot || !rail) return { balanceDue: 0, daysInCurrentStage: 0, openTasks: 0, completedStages: 0, totalStages: 0 };
    const cur = snapshot.stages.find((s) => s.id === snapshot.currentStageId);
    return {
      balanceDue: rail.invoiceBalance,
      daysInCurrentStage: cur?.daysInStage ?? 0,
      openTasks: rail.tasksOpen,
      completedStages: snapshot.stages.filter((s) => s.status === 'done').length,
      totalStages: snapshot.stages.length,
    };
  }, [snapshot, rail]);

  if (loading || !snapshot || !rail) {
    return (
      <div className="p-6 grid grid-cols-12 gap-4 animate-pulse">
        <div className="col-span-3 h-[70vh] rounded-lg bg-muted" />
        <div className="col-span-6 space-y-3"><div className="h-24 rounded-lg bg-muted" /><div className="h-64 rounded-lg bg-muted" /></div>
        <div className="col-span-3 h-[70vh] rounded-lg bg-muted" />
      </div>
    );
  }

  return (
    <div className="h-[calc(100vh-4rem)] md:h-screen flex flex-col">
      {/* Header */}
      <div className="border-b bg-card/50 backdrop-blur px-3 sm:px-4 py-2.5 flex items-center gap-2 shrink-0">
        <BackButton fallback="/" />

        {/* Mobile: timeline drawer trigger */}
        <Sheet>
          <SheetTrigger asChild>
            <Button variant="ghost" size="icon" className="md:hidden" aria-label="Open CareFlow timeline">
              <ListTree className="h-4 w-4" />
            </Button>
          </SheetTrigger>
          <SheetContent side="left" className="w-[280px] p-0">
            <CareFlowTimeline
              stages={snapshot.stages}
              currentStageId={snapshot.currentStageId}
              selectedStageId={selectedStage || snapshot.currentStageId}
              onSelect={setSelectedStage}
            />
          </SheetContent>
        </Sheet>

        <div className="flex-1 min-w-0">
          <h1 className="text-base sm:text-lg font-semibold truncate">{patientName}</h1>
          <p className="text-[11px] sm:text-xs text-muted-foreground truncate">Project Timeline • {snapshot.stages.find(s => s.id === snapshot.currentStageId)?.label}</p>
        </div>

        <Button
          variant="outline"
          size="sm"
          className="hidden sm:inline-flex h-8 gap-1.5 text-xs"
          onClick={async () => {
            try { await exportCasePdf(patientId!); }
            catch (e) { toast.error(e instanceof Error ? e.message : 'Failed to export'); }
          }}
          aria-label="Export case PDF"
        >
          <FileDown className="h-3.5 w-3.5" /> Export PDF
        </Button>

        <Button asChild variant="outline" size="sm" className="hidden sm:inline-flex h-8 gap-1.5 text-xs" aria-label="Open relationship network">
          <Link to={`/network/${patientId}`}>
            <NetworkIcon className="h-3.5 w-3.5" /> Network
          </Link>
        </Button>

        {isAdmin && (
          <div className="hidden sm:flex items-center gap-2">
            <Eye className="h-3.5 w-3.5 text-muted-foreground" />
            <Select value={lens} onValueChange={(v) => setLensOverride(v as LensRole)}>
              <SelectTrigger className="h-8 w-[140px] lg:w-[160px] text-xs"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="receptionist">Receptionist</SelectItem>
                <SelectItem value="doctor">Doctor</SelectItem>
                <SelectItem value="orthodontist">Orthodontist</SelectItem>
                <SelectItem value="technician">Technician</SelectItem>
                <SelectItem value="accounts">Accounts</SelectItem>
                <SelectItem value="owner">Owner</SelectItem>
                <SelectItem value="patient">Patient</SelectItem>
              </SelectContent>
            </Select>
          </div>
        )}

        {/* Mobile: rail drawer trigger */}
        <Sheet>
          <SheetTrigger asChild>
            <Button variant="ghost" size="icon" className="md:hidden" aria-label="Open case context">
              <PanelRight className="h-4 w-4" />
            </Button>
          </SheetTrigger>
          <SheetContent side="right" className="w-[300px] p-0">
            <ContextRail data={rail} />
          </SheetContent>
        </Sheet>
      </div>

      {/* 3-pane body */}
      <div className="flex-1 grid grid-cols-12 gap-0 overflow-hidden">
        <aside className="col-span-3 lg:col-span-2 border-r bg-card/30 overflow-hidden hidden md:block">
          <CareFlowTimeline
            stages={snapshot.stages}
            currentStageId={snapshot.currentStageId}
            selectedStageId={selectedStage || snapshot.currentStageId}
            onSelect={setSelectedStage}
          />
        </aside>

        <main className="col-span-12 md:col-span-9 lg:col-span-7 overflow-y-auto">
          <div className="p-3 sm:p-4 space-y-3 sm:space-y-4">
            <SmartNextStep patientId={patientId!} stages={snapshot.stages} currentStageId={snapshot.currentStageId} />
            <RoleWorkspace
              lens={lens}
              patientId={patientId!}
              patientName={patientName}
              stages={snapshot.stages}
              currentStageId={snapshot.currentStageId}
              kpis={kpis}
            />
            <Card className="p-4">
              <p className="text-xs text-muted-foreground mb-2">Selected stage</p>
              <p className="text-sm font-semibold">{snapshot.stages.find(s => s.id === selectedStage)?.label}</p>
              <p className="text-xs text-muted-foreground mt-1">{snapshot.stages.find(s => s.id === selectedStage)?.meta || 'No activity yet.'}</p>
              <Button size="sm" variant="link" className="px-0 mt-2" onClick={() => navigate(`/patient/${patientId}`)}>Open full project workbench →</Button>
            </Card>
          </div>
        </main>

        <aside className="col-span-3 border-l bg-card/30 overflow-hidden hidden lg:block">
          <ContextRail data={rail} />
        </aside>
      </div>
    </div>
  );
}
