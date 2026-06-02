import { useState, useEffect, useMemo, useRef, useCallback, startTransition } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Tooltip, TooltipContent, TooltipTrigger, TooltipProvider } from '@/components/ui/tooltip';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Eye, ClipboardList, Syringe, PanelRightOpen } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useNavigate } from 'react-router-dom';
import ClinicalFindingsPanel, { Finding } from './ClinicalFindingsPanel';
import TreatmentPlanOptionsPanel from './TreatmentPlanOptionsPanel';
import ProcedureExecutionInline from './ProcedureExecutionInline';
import VoiceClinicalCapture, { ExtractedClinical } from './VoiceClinicalCapture';
import PatientNotesLedger from '../PatientNotesLedger';
import SideRailDrawer from '../SideRailDrawer';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { BottomDockPanel } from '@/components/ui/bottom-dock-panel';
import { useIsMobile } from '@/hooks/use-mobile';
import { useRegisterFab } from '@/hooks/useFabRegistry';
import ClinicalToothChart, { type ClinicalChartTab } from './ClinicalToothChart';
import { useAuth } from '@/hooks/useAuth';
import { useEffectiveUser } from '@/hooks/useEffectiveUser';
import { useInvalidateClinical } from '@/hooks/useClinicalData';
import { toast } from 'sonner';

const UPPER_TEETH = ['18','17','16','15','14','13','12','11','21','22','23','24','25','26','27','28'];
const LOWER_TEETH = ['48','47','46','45','44','43','42','41','31','32','33','34','35','36','37','38'];
const UPPER_DECIDUOUS = ['55','54','53','52','51','61','62','63','64','65'];
const LOWER_DECIDUOUS = ['85','84','83','82','81','71','72','73','74','75'];
const ALL_ARCHES = [UPPER_TEETH, LOWER_TEETH, UPPER_DECIDUOUS, LOWER_DECIDUOUS];

interface ToothInfo {
  findings: { description: string; codes: string[]; severity: string }[];
  procedures: { name: string; status: string; code: string | null }[];
}

interface ClinicalWorkflowPanelProps {
  patientId: string;
  patientName: string;
  doctorName: string;
  patientAge: string;
}

export default function ClinicalWorkflowPanel({ patientId, patientName, doctorName, patientAge }: ClinicalWorkflowPanelProps) {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { effectiveUserId } = useEffectiveUser();
  const invalidateClinical = useInvalidateClinical();
  const [findings, setFindings] = useState<Finding[]>([]);
  const [selectedFindingIds, setSelectedFindingIds] = useState<string[]>([]);
  const [autoShowPlanForm, setAutoShowPlanForm] = useState(false);
  const [procedures, setProcedures] = useState<any[]>([]);
  const [consentsCount, setConsentsCount] = useState<{ draft: number; signed: number }>({ draft: 0, signed: 0 });
  const [notesCount, setNotesCount] = useState(0);
  const [showDeciduous, setShowDeciduous] = useState(false);
  const [activeTab, setActiveTab] = useState<string>('findings');
  const [findingsReloadSignal, setFindingsReloadSignal] = useState(0);

  // Shared interactive tooth selection
  const [selectedTeeth, setSelectedTeeth] = useState<string[]>([]);
  const [lastClicked, setLastClicked] = useState<string | null>(null);

  // Stale-request guard: ignore responses for previous patientId
  const patientReqRef = useRef(0);

  // Batched: load procedures + consents + notes count in ONE round trip (was 3 sequential renders).
  const loadCounts = useCallback(async () => {
    const reqId = ++patientReqRef.current;
    const [procRes, consentRes, notesRes] = await Promise.all([
      supabase.from('procedure_records').select('id, tooth_numbers, status, procedure_name, procedure_code')
        .eq('patient_id', patientId).eq('is_deleted', false),
      supabase.from('patient_consents').select('status')
        .eq('patient_id', patientId).eq('is_deleted', false),
      supabase.from('clinical_notes').select('id', { count: 'exact', head: true })
        .eq('patient_id', patientId).eq('is_deleted', false),
    ]);
    if (reqId !== patientReqRef.current) return;
    const consents = consentRes.data || [];
    startTransition(() => {
      setProcedures(procRes.data ?? []);
      setConsentsCount({
        draft: consents.filter(c => c.status === 'draft').length,
        signed: consents.filter(c => c.status === 'signed').length,
      });
      setNotesCount(notesRes.count || 0);
    });
  }, [patientId]);

  // Granular reload helpers — called from child events without re-fetching everything.
  const loadProcedures = useCallback(() => {
    const reqId = ++patientReqRef.current;
    supabase.from('procedure_records').select('id, tooth_numbers, status, procedure_name, procedure_code')
      .eq('patient_id', patientId).eq('is_deleted', false)
      .then(({ data }) => {
        if (reqId !== patientReqRef.current) return;
        startTransition(() => setProcedures(data ?? []));
      });
  }, [patientId]);

  const loadConsents = useCallback(() => {
    const reqId = patientReqRef.current;
    supabase.from('patient_consents').select('status')
      .eq('patient_id', patientId).eq('is_deleted', false)
      .then(({ data }) => {
        if (reqId !== patientReqRef.current) return;
        const draft = (data || []).filter(c => c.status === 'draft').length;
        const signed = (data || []).filter(c => c.status === 'signed').length;
        startTransition(() => setConsentsCount({ draft, signed }));
      });
  }, [patientId]);

  const loadNotesCount = useCallback(() => {
    const reqId = patientReqRef.current;
    supabase.from('clinical_notes').select('id', { count: 'exact', head: true })
      .eq('patient_id', patientId).eq('is_deleted', false)
      .then(({ count }) => {
        if (reqId !== patientReqRef.current) return;
        startTransition(() => setNotesCount(count || 0));
      });
  }, [patientId]);

  useEffect(() => { loadCounts(); }, [loadCounts]);

  const toothInfoMap = useMemo(() => {
    const map: Record<string, ToothInfo> = {};
    findings.forEach(f => {
      (f.tooth_numbers || []).forEach(t => {
        if (!map[t]) map[t] = { findings: [], procedures: [] };
        map[t].findings.push({
          description: f.finding_description || '',
          codes: (Array.isArray(f.icd10_codes) ? f.icd10_codes : []).map((c: any) => typeof c === 'object' && c !== null ? c.code || '' : String(c)),
          severity: f.severity,
        });
      });
    });
    procedures.forEach(p => {
      (p.tooth_numbers || []).forEach((t: string) => {
        if (!map[t]) map[t] = { findings: [], procedures: [] };
        map[t].procedures.push({ name: p.procedure_name, status: p.status || 'planned', code: p.procedure_code });
      });
    });
    return map;
  }, [findings, procedures]);

  const findArch = (tooth: string): string[] | null => {
    for (const arch of ALL_ARCHES) { if (arch.includes(tooth)) return arch; }
    return null;
  };

  const toggleTooth = useCallback((tooth: string, e?: React.MouseEvent) => {
    if (e?.shiftKey && lastClicked) {
      const anchorArch = findArch(lastClicked);
      const toothArch = findArch(tooth);
      if (anchorArch && toothArch && anchorArch === toothArch) {
        const si = anchorArch.indexOf(lastClicked);
        const ei = anchorArch.indexOf(tooth);
        const [from, to] = si < ei ? [si, ei] : [ei, si];
        const range = anchorArch.slice(from, to + 1);
        setSelectedTeeth(prev => [...new Set([...prev, ...range])]);
        setLastClicked(tooth);
        return;
      }
    }
    setSelectedTeeth(prev => prev.includes(tooth) ? prev.filter(t => t !== tooth) : [...prev, tooth]);
    setLastClicked(tooth);
  }, [lastClicked]);

  const getToothColor = (tooth: string) => {
    const isSelected = selectedTeeth.includes(tooth);
    const info = toothInfoMap[tooth];
    if (isSelected) return 'bg-primary text-primary-foreground border-primary ring-2 ring-primary/30';
    if (!info) return 'bg-background hover:bg-muted border-border text-foreground';
    const hasCompleted = info.procedures.some(p => p.status === 'completed');
    const hasInProgress = info.procedures.some(p => p.status === 'in_progress');
    const hasFinding = info.findings.length > 0;
    if (hasCompleted) return 'bg-green-500/20 text-green-800 border-green-400 dark:text-green-300';
    if (hasInProgress) return 'bg-red-500/20 text-red-800 border-red-400 dark:text-red-300';
    if (hasFinding) return 'bg-amber-500/20 text-amber-800 border-amber-400 dark:text-amber-300';
    return 'bg-background hover:bg-muted border-border text-foreground';
  };

  // Render a single quadrant (8 teeth) as a non-wrapping flex row.
  const renderQuadrant = (teeth: string[], size: string, align: 'right' | 'left') => (
    <div className={`flex gap-0.5 flex-1 min-w-0 ${align === 'right' ? 'justify-end' : 'justify-start'}`}>
      {teeth.map((t) => {
        const info = toothInfoMap[t];
        const hasInfo = info && (info.findings.length > 0 || info.procedures.length > 0);
        const btn = (
          <button
            key={t}
            onClick={(e) => toggleTooth(t, e)}
            className={`${size} rounded border transition-all cursor-pointer font-mono flex-shrink-0 ${getToothColor(t)}`}
          >
            {t}
          </button>
        );
        if (!hasInfo) return btn;
        return (
          <Tooltip key={t}>
            <TooltipTrigger asChild>{btn}</TooltipTrigger>
            <TooltipContent side="top" className="max-w-xs text-[10px] space-y-1 max-h-40 overflow-y-auto">
              {info!.findings.map((f, i) => (
                <div key={`f${i}`}>
                  <span className="font-medium text-amber-600">Finding:</span> {f.description || f.codes.join(', ')}
                  <Badge variant="outline" className="ml-1 text-[8px]">{f.severity}</Badge>
                </div>
              ))}
              {info!.procedures.map((p, i) => (
                <div key={`p${i}`}>
                  <span className="font-medium text-blue-600">Procedure:</span> {p.name}
                  <Badge variant="outline" className="ml-1 text-[8px]">{p.status}</Badge>
                </div>
              ))}
            </TooltipContent>
          </Tooltip>
        );
      })}
    </div>
  );

  // Render an arch as two quadrants split by a vertical midline divider.
  const renderArch = (rightTeeth: string[], leftTeeth: string[], size: string, labels?: [string, string]) => (
    <div className="flex items-stretch gap-1">
      {labels && <span className="text-[8px] text-muted-foreground self-center w-5 text-center">{labels[0]}</span>}
      {renderQuadrant(rightTeeth, size, 'right')}
      <span className="w-px bg-primary/50 mx-1 self-stretch" aria-hidden />
      {renderQuadrant(leftTeeth, size, 'left')}
      {labels && <span className="text-[8px] text-muted-foreground self-center w-5 text-center">{labels[1]}</span>}
    </div>
  );

  const splitArch = (arch: string[]) => [arch.slice(0, arch.length / 2), arch.slice(arch.length / 2)] as const;


  const findingsCount = findings.length;
  const proceduresCount = procedures.length;
  const plannedCount = procedures.filter(p => p.status === 'planned').length;
  const inProgressCount = procedures.filter(p => p.status === 'in_progress').length;
  const completedCount = procedures.filter(p => p.status === 'completed').length;
  

  const ClinicalSummary = () => (
    <Card className="bg-muted/30">
      <CardContent className="py-3 px-4">
        <div className="grid grid-cols-4 sm:grid-cols-7 gap-3 text-center">
          <div>
            <p className="text-lg font-bold">{findingsCount}</p>
            <p className="text-[10px] text-muted-foreground">Findings</p>
          </div>
          <div>
            <p className="text-lg font-bold">{plannedCount}</p>
            <p className="text-[10px] text-muted-foreground">Planned</p>
          </div>
          <div>
            <p className="text-lg font-bold text-yellow-600">{inProgressCount}</p>
            <p className="text-[10px] text-muted-foreground">In Progress</p>
          </div>
          <div>
            <p className="text-lg font-bold text-green-600">{completedCount}</p>
            <p className="text-[10px] text-muted-foreground">Completed</p>
          </div>
          <div>
            <p className="text-lg font-bold text-orange-600">{consentsCount.draft}</p>
            <p className="text-[10px] text-muted-foreground">Pending Consents</p>
          </div>
          <div>
            <p className="text-lg font-bold text-primary">{consentsCount.signed}</p>
            <p className="text-[10px] text-muted-foreground">Signed</p>
          </div>
          <div>
            <p className="text-lg font-bold">{notesCount}</p>
            <p className="text-[10px] text-muted-foreground">Notes</p>
          </div>
        </div>
      </CardContent>
    </Card>
  );

  const DentalChart = ({ compact = false }: { compact?: boolean }) => (
    <div className={compact ? 'space-y-0.5' : 'space-y-1.5'}>
      <div className="flex items-center justify-between flex-wrap gap-1">
        <div className="flex gap-2 flex-wrap text-[9px]">
          <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded bg-primary/40 border border-primary" /> Selected</span>
          <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded bg-amber-500/40 border border-amber-400" /> Finding</span>
          <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded bg-red-500/40 border border-red-400" /> In-progress</span>
          <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded bg-green-500/40 border border-green-400" /> Completed</span>
        </div>
        <div className="flex items-center gap-2">
          <label className="flex items-center gap-1 text-[9px] text-muted-foreground cursor-pointer">
            <input type="checkbox" checked={showDeciduous} onChange={e => setShowDeciduous(e.target.checked)} className="h-3 w-3" /> Deciduous
          </label>
          {selectedTeeth.length > 0 && (
            <Button size="sm" variant="ghost" className="h-5 text-[8px] px-1.5" onClick={() => setSelectedTeeth([])}>
              Clear ({selectedTeeth.length})
            </Button>
          )}
        </div>
      </div>
      <p className="text-[8px] text-muted-foreground text-center">Click to select · Shift+Click for range · Hover for ledger · Vertical line = midline</p>
      {(() => {
        const sz = compact ? 'w-5 h-5 text-[7px]' : 'w-7 h-7 text-[9px]';
        const [ur, ul] = splitArch(UPPER_TEETH);
        const [lr, ll] = splitArch(LOWER_TEETH);
        return (
          <div className="space-y-1">
            <div className="flex justify-between text-[8px] uppercase tracking-wider text-muted-foreground px-6">
              <span>Upper Right (Q1)</span><span>Upper Left (Q2)</span>
            </div>
            {renderArch(ur, ul, sz)}
            <div className="border-t border-dashed border-border/40 my-1" />
            {renderArch(lr, ll, sz)}
            <div className="flex justify-between text-[8px] uppercase tracking-wider text-muted-foreground px-6">
              <span>Lower Right (Q4)</span><span>Lower Left (Q3)</span>
            </div>
          </div>
        );
      })()}
      {showDeciduous && (() => {
        const sz = compact ? 'w-5 h-5 text-[7px]' : 'w-6 h-6 text-[8px]';
        const [ur, ul] = splitArch(UPPER_DECIDUOUS);
        const [lr, ll] = splitArch(LOWER_DECIDUOUS);
        return (
          <div className="space-y-1 mt-2 pt-2 border-t border-border/30">
            <p className="text-[8px] text-muted-foreground text-center font-medium">DECIDUOUS</p>
            {renderArch(ur, ul, sz)}
            <div className="border-t border-dashed border-border/40 my-1" />
            {renderArch(lr, ll, sz)}
          </div>
        );
      })()}
      {selectedTeeth.length > 0 && (
        <div className="flex gap-1 mt-1 flex-wrap">
          {selectedTeeth.map(t => <Badge key={t} variant="secondary" className="text-[9px]">🦷 {t}</Badge>)}
        </div>
      )}
    </div>
  );

  // Track which sub-tabs have been opened so we don't unmount their state when
  // user switches back. But on first render, only the active tab mounts → no
  // parallel fetches for Findings + Plans + Execution at the same time.
  const [mountedTabs, setMountedTabs] = useState<Set<string>>(() => new Set([activeTab]));
  useEffect(() => {
    setMountedTabs((prev) => (prev.has(activeTab) ? prev : new Set(prev).add(activeTab)));
  }, [activeTab]);

  const SubTabs = () => (
    <Tabs value={activeTab} onValueChange={setActiveTab} className="flex-1 flex flex-col min-h-0">
      <TabsList className="grid grid-cols-3 h-8 mb-2 shrink-0">
        <TabsTrigger value="findings" className="text-[10px] gap-1 data-[state=active]:bg-amber-500/20">
          <Eye className="w-3 h-3" /> Findings
        </TabsTrigger>
        <TabsTrigger value="plans" className="text-[10px] gap-1 data-[state=active]:bg-blue-500/20">
          <ClipboardList className="w-3 h-3" /> Plans
        </TabsTrigger>
        <TabsTrigger value="execution" className="text-[10px] gap-1 data-[state=active]:bg-green-500/20">
          <Syringe className="w-3 h-3" /> Execution
        </TabsTrigger>
      </TabsList>

      <TabsContent value="findings" className="flex-1 overflow-y-auto m-0" forceMount={mountedTabs.has('findings') ? true : undefined} hidden={activeTab !== 'findings'}>
        {mountedTabs.has('findings') && (
          <ClinicalFindingsPanel
            patientId={patientId}
            embedded
            reloadSignal={findingsReloadSignal}
            onFindingsChange={setFindings}
            externalSelectedTeeth={selectedTeeth}
            onExternalTeethChange={setSelectedTeeth}
            onCreatePlanFromFindings={(ids) => {
              setSelectedFindingIds(ids);
              setAutoShowPlanForm(true);
              setActiveTab('plans');
            }}
          />
        )}
      </TabsContent>

      <TabsContent value="plans" className="flex-1 overflow-y-auto m-0" forceMount={mountedTabs.has('plans') ? true : undefined} hidden={activeTab !== 'plans'}>
        {mountedTabs.has('plans') && (
          <TreatmentPlanOptionsPanel
            patientId={patientId}
            embedded
            findingIds={selectedFindingIds}
            findings={findings}
            autoShowForm={autoShowPlanForm}
            onPlanFinalized={() => { setAutoShowPlanForm(false); setSelectedFindingIds([]); loadProcedures(); }}
            patientName={patientName}
            doctorName={doctorName}
            patientAge={patientAge}
          />
        )}
      </TabsContent>

      <TabsContent value="execution" className="flex-1 overflow-y-auto m-0" forceMount={mountedTabs.has('execution') ? true : undefined} hidden={activeTab !== 'execution'}>
        {mountedTabs.has('execution') && (
          <ProcedureExecutionInline
            patientId={patientId}
            patientName={patientName}
            embedded
            onBillingUpdate={loadProcedures}
          />
        )}
      </TabsContent>
    </Tabs>
  );

  // Workflow surface state.
  // Desktop: right-side Sheet (modal, focuses workflow).
  // Mobile: non-modal BottomDockPanel — chart above stays interactive so user
  //         can keep selecting teeth while editing findings/plans/execution.
  const [workflowOpen, setWorkflowOpen] = useState(false);
  const isMobile = useIsMobile();

  const workflowHeaderExtra = selectedTeeth.length > 0 ? (
    <span className="text-[10px] font-normal text-muted-foreground truncate">
      {selectedTeeth.length} tooth · syncs with chart
    </span>
  ) : null;

  return (
    <TooltipProvider delayDuration={200}>
      {/* Pad bottom on mobile when dock is open so chart + ledger remain reachable above it */}
      <div className={`space-y-3 ${isMobile && workflowOpen ? 'pb-[42vh]' : ''}`}>
        {/* Header with workflow trigger (hidden at xl — workflow is inline) */}
        <div className="flex items-center justify-between flex-wrap gap-2">
          <h2 className="text-lg font-bold">Clinical Workflow</h2>
          {!isMobile ? (
            <Sheet open={workflowOpen} onOpenChange={setWorkflowOpen}>
              <SheetTrigger asChild>
                <Button size="sm" variant="default" className="gap-1.5 h-8 xl:hidden">
                  <PanelRightOpen className="w-3.5 h-3.5" />
                  <span className="text-xs">Findings · Plans · Execution</span>
                  <Badge variant="secondary" className="ml-1 text-[9px] h-4 px-1">
                    {findingsCount + proceduresCount}
                  </Badge>
                </Button>
              </SheetTrigger>
              <SheetContent side="right" className="w-full sm:max-w-xl lg:max-w-2xl p-4 flex flex-col overflow-hidden">
                <SheetHeader className="shrink-0 pb-2 border-b">
                  <SheetTitle className="text-sm flex items-center justify-between gap-2">
                    <span>Clinical Workflow</span>
                    {workflowHeaderExtra}
                  </SheetTitle>
                </SheetHeader>
                <div className="flex-1 min-h-0 mt-2 flex flex-col">
                  <SubTabs />
                </div>
              </SheetContent>
            </Sheet>
          ) : (
            <Button size="sm" variant="default" className="gap-1.5 h-8" onClick={() => setWorkflowOpen(true)}>
              <PanelRightOpen className="w-3.5 h-3.5" />
              <span className="text-xs">Findings · Plans · Execution</span>
              <Badge variant="secondary" className="ml-1 text-[9px] h-4 px-1">
                {findingsCount + proceduresCount}
              </Badge>
            </Button>
          )}
        </div>

        {/* Voice-to-Clinical — one mic for findings · plan · execution */}
        <VoiceClinicalCapture
          patientId={patientId}
          onExtracted={() => { /* dialog hasn't applied yet */ }}
          onApplied={() => {
            setFindingsReloadSignal((k) => k + 1);
            loadProcedures();
            loadCounts();
          }}
        />

        {/* Clinical Summary */}
        <ClinicalSummary />

        {/* xl+ : 12-col workbench — chart + ledger left (8), workflow right (4, sticky).
            Below xl: stacked, with Sheet/Dock for workflow. */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-3">
          <div className="xl:col-span-8 space-y-3 min-w-0">
            {/* Primary canvas: full-width dental chart. */}
            <div className="border rounded-lg p-3 bg-card">
              <div className="flex items-center justify-between mb-2 flex-wrap gap-2">
                <p className="text-xs font-semibold">Dental Chart</p>
                <Button
                  size="sm"
                  variant="outline"
                  className="gap-1 h-7 text-[11px] md:hidden"
                  onClick={() => setWorkflowOpen(true)}
                >
                  <PanelRightOpen className="w-3 h-3" /> Open workflow
                </Button>
              </div>
              <ClinicalToothChart
                findings={findings as any}
                procedures={procedures}
                selectedTeeth={selectedTeeth}
                onSelectedTeethChange={setSelectedTeeth}
                activeTab={(activeTab as ClinicalChartTab) || 'findings'}
                showDeciduous={showDeciduous}
                onShowDeciduousChange={setShowDeciduous}
                onOpenFullForm={(tab, teeth) => {
                  setSelectedTeeth(teeth);
                  setActiveTab(tab);
                  setWorkflowOpen(true);
                }}
                onQuickAction={async (tab, payload) => {
                  if (!user) { toast.error('Sign in to make changes'); return; }
                  const providerId = effectiveUserId || user.id;
                  if (payload.kind === 'add_finding') {
                    const { error } = await supabase.from('clinical_findings').insert({
                      patient_id: patientId,
                      provider_id: providerId,
                      tooth_numbers: payload.teeth,
                      finding_description: payload.description,
                      icd10_codes: [{ code: payload.code, description: payload.description }],
                      severity: payload.severity,
                      status: 'active',
                      created_by: providerId,
                    });
                    if (error) { toast.error('Failed to add finding'); return; }
                    toast.success(`Finding added (${payload.teeth.length} tooth)`);
                    invalidateClinical(patientId);
                    setFindingsReloadSignal((k) => k + 1);
                  } else if (payload.kind === 'add_procedure') {
                    const { error } = await supabase.from('procedure_records').insert({
                      patient_id: patientId,
                      procedure_name: payload.name,
                      procedure_code: payload.code,
                      tooth_numbers: payload.teeth,
                      status: 'planned',
                      notes: 'Added from tooth chart',
                    } as any);
                    if (error) { toast.error('Failed to add procedure'); return; }
                    toast.success(`Procedure planned (${payload.teeth.length} tooth)`);
                    loadProcedures();
                  } else if (payload.kind === 'advance_procedure') {
                    const patch: any = { status: payload.nextStatus };
                    if (payload.nextStatus === 'completed') {
                      patch.completed_at = new Date().toISOString();
                      patch.completed_by = providerId;
                    }
                    const { error } = await supabase.from('procedure_records').update(patch).eq('id', payload.procedureId);
                    if (error) { toast.error('Failed to update procedure'); return; }
                    toast.success(payload.nextStatus === 'completed' ? 'Procedure completed' : 'Procedure started');
                    loadProcedures();
                  }
                }}
              />
            </div>

            {/* Reconciliation Ledger.
                Desktop (≥lg): full-width panel below the chart.
                Mobile (<lg): collapsed into a left-edge SideRailDrawer. */}
            <div className="hidden lg:block border rounded-lg p-3 bg-card">
              <PatientNotesLedger patientId={patientId} embedded />
            </div>
            <div className="lg:hidden">
              <SideRailDrawer label="Ledger" inlineOnDesktop={false}>
                <PatientNotesLedger patientId={patientId} embedded />
              </SideRailDrawer>
            </div>
          </div>

          {/* Inline workflow at xl+ — always visible, sticky beside chart */}
          <aside className="hidden xl:flex xl:col-span-4 flex-col border rounded-lg p-3 bg-card sticky top-16 self-start max-h-[calc(100vh-5rem)] min-h-0">
            <div className="flex items-center justify-between pb-2 mb-2 border-b shrink-0 gap-2">
              <p className="text-xs font-semibold">Findings · Plans · Execution</p>
              {workflowHeaderExtra}
            </div>
            <div className="flex-1 min-h-0 flex flex-col">
              <SubTabs />
            </div>
          </aside>
        </div>

        {/* Mobile FAB — only when dock is closed; coordinated via FAB registry */}
        <ClinicalWorkflowFab
          visible={isMobile && !workflowOpen}
          onOpen={() => setWorkflowOpen(true)}
        />


        {/* Mobile non-modal dock — chart above stays interactive */}
        {isMobile && (
          <BottomDockPanel
            open={workflowOpen}
            onOpenChange={setWorkflowOpen}
            snapPoints={[40, 60, 88]}
            defaultSnapIndex={0}
            title="Clinical Workflow"
            headerExtra={workflowHeaderExtra}
          >
            <div className="flex flex-col h-full">
              <SubTabs />
            </div>
          </BottomDockPanel>
        )}
      </div>
    </TooltipProvider>

  );
}

/** Mobile clinical-workflow opener registered with the global FAB stack so
 *  it visually stacks above the QuickCapture FAB instead of overlapping it. */
function ClinicalWorkflowFab({ visible, onOpen }: { visible: boolean; onOpen: () => void }) {
  const { visible: registryVisible } = useRegisterFab('clinical-workflow', 30);
  if (!visible || !registryVisible) return null;
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label="Open clinical workflow"
      className="fixed right-4 z-30 bg-primary text-primary-foreground rounded-full shadow-lg h-12 w-12 flex items-center justify-center hover:bg-primary/90 active:scale-95 transition bottom-[calc(var(--tabbar-h,0px)+136px)]"
    >
      <PanelRightOpen className="w-5 h-5" />
    </button>
  );
}

