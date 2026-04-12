import { useState, useEffect, useMemo } from 'react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger, TooltipProvider } from '@/components/ui/tooltip';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Eye, ClipboardList, FileText, Syringe, ChevronDown, Stethoscope } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useNavigate } from 'react-router-dom';
import ClinicalFindingsPanel, { Finding } from './ClinicalFindingsPanel';
import TreatmentPlanOptionsPanel from './TreatmentPlanOptionsPanel';
import ConsentFormEditor from './ConsentFormEditor';
import ProcedureExecutionInline from './ProcedureExecutionInline';

// Tooth arrays for chart rendering
const UPPER_TEETH = ['18','17','16','15','14','13','12','11','21','22','23','24','25','26','27','28'];
const LOWER_TEETH = ['48','47','46','45','44','43','42','41','31','32','33','34','35','36','37','38'];
const UPPER_DECIDUOUS = ['55','54','53','52','51','61','62','63','64','65'];
const LOWER_DECIDUOUS = ['85','84','83','82','81','71','72','73','74','75'];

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
  const [activeSubTab, setActiveSubTab] = useState('findings');
  const [findings, setFindings] = useState<Finding[]>([]);
  const [selectedFindingIds, setSelectedFindingIds] = useState<string[]>([]);
  const [autoShowPlanForm, setAutoShowPlanForm] = useState(false);
  const [procedures, setProcedures] = useState<any[]>([]);
  const [chartOpen, setChartOpen] = useState(true);

  // Load procedures for chart coloring
  useEffect(() => {
    supabase.from('procedure_records').select('tooth_numbers, status, procedure_name, procedure_code')
      .eq('patient_id', patientId)
      .then(({ data }) => setProcedures(data || []));
  }, [patientId, activeSubTab]);

  // Build tooth info map for tooltips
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
        map[t].procedures.push({
          name: p.procedure_name,
          status: p.status || 'planned',
          code: p.procedure_code,
        });
      });
    });
    return map;
  }, [findings, procedures]);

  // Tooth color logic
  const getToothColor = (tooth: string) => {
    const info = toothInfoMap[tooth];
    if (!info) return 'bg-background hover:bg-muted border-border text-foreground';
    const hasCompleted = info.procedures.some(p => p.status === 'completed');
    const hasInProgress = info.procedures.some(p => p.status === 'in_progress');
    const hasFinding = info.findings.length > 0;
    if (hasCompleted) return 'bg-green-500/20 text-green-800 border-green-400 dark:text-green-300';
    if (hasInProgress) return 'bg-red-500/20 text-red-800 border-red-400 dark:text-red-300';
    if (hasFinding) return 'bg-amber-500/20 text-amber-800 border-amber-400 dark:text-amber-300';
    return 'bg-background hover:bg-muted border-border text-foreground';
  };

  const renderToothRow = (teeth: string[], size = 'w-7 h-7 text-[9px]') => (
    <div className="flex gap-0.5 justify-center flex-wrap">
      {teeth.map(t => {
        const info = toothInfoMap[t];
        const hasInfo = info && (info.findings.length > 0 || info.procedures.length > 0);
        const btn = (
          <button key={t} className={`${size} rounded border transition-colors font-mono ${getToothColor(t)}`}>
            {t}
          </button>
        );
        if (!hasInfo) return btn;
        return (
          <Tooltip key={t}>
            <TooltipTrigger asChild>{btn}</TooltipTrigger>
            <TooltipContent side="top" className="max-w-xs text-[10px] space-y-1">
              {info!.findings.map((f, i) => (
                <div key={i}>
                  <span className="font-medium">Finding:</span> {f.description || f.codes.join(', ')}
                  <Badge variant="outline" className="ml-1 text-[8px]">{f.severity}</Badge>
                </div>
              ))}
              {info!.procedures.map((p, i) => (
                <div key={i}>
                  <span className="font-medium">Procedure:</span> {p.name}
                  <Badge variant="outline" className="ml-1 text-[8px]">{p.status}</Badge>
                </div>
              ))}
            </TooltipContent>
          </Tooltip>
        );
      })}
    </div>
  );

  const DentalChart = ({ compact = false }: { compact?: boolean }) => (
    <div className={`space-y-${compact ? '0.5' : '2'}`}>
      {/* Legend */}
      <div className="flex gap-2 flex-wrap text-[9px]">
        <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded bg-amber-500/40 border border-amber-400" /> Finding</span>
        <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded bg-red-500/40 border border-red-400" /> In-progress</span>
        <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded bg-green-500/40 border border-green-400" /> Completed</span>
      </div>
      {/* Permanent */}
      {renderToothRow(UPPER_TEETH, compact ? 'w-5 h-5 text-[7px]' : 'w-7 h-7 text-[9px]')}
      {renderToothRow(LOWER_TEETH, compact ? 'w-5 h-5 text-[7px]' : 'w-7 h-7 text-[9px]')}
      {/* Deciduous */}
      {!compact && (
        <>
          <div className="border-t border-border/30 pt-1 mt-1" />
          <p className="text-[9px] text-muted-foreground text-center">Deciduous</p>
          {renderToothRow(UPPER_DECIDUOUS, 'w-6 h-6 text-[8px]')}
          {renderToothRow(LOWER_DECIDUOUS, 'w-6 h-6 text-[8px]')}
        </>
      )}
    </div>
  );

  return (
    <TooltipProvider delayDuration={200}>
      <div className="space-y-3">
        {/* Header */}
        <div className="flex items-center justify-between flex-wrap gap-2">
          <h2 className="text-lg font-bold">Clinical Workflow</h2>
          <div className="flex gap-2">
            <Button size="sm" variant="outline" onClick={() => navigate(`/clinical-notes/${patientId}`)}>
              <Stethoscope className="w-3 h-3 mr-1" /> SOAP Notes
            </Button>
            <Button size="sm" variant="outline" onClick={() => navigate(`/procedures/${patientId}`)}>
              <Syringe className="w-3 h-3 mr-1" /> Standalone
            </Button>
          </div>
        </div>

        {/* Split pane: Desktop = side-by-side, Mobile = collapsible chart */}
        <div className="flex flex-col md:flex-row gap-4">
          {/* Left: Dental Chart — sticky on desktop, collapsible on mobile */}
          <div className="md:w-[38%] md:shrink-0">
            {/* Desktop sticky chart */}
            <div className="hidden md:block md:sticky md:top-20">
              <div className="border rounded-lg p-3 bg-card space-y-2">
                <p className="text-xs font-semibold">Dental Chart</p>
                <DentalChart />
              </div>
            </div>
            {/* Mobile collapsible */}
            <div className="md:hidden">
              <Collapsible open={chartOpen} onOpenChange={setChartOpen}>
                <CollapsibleTrigger asChild>
                  <Button variant="outline" size="sm" className="w-full justify-between text-xs">
                    Dental Chart
                    <ChevronDown className={`w-3 h-3 transition-transform ${chartOpen ? 'rotate-180' : ''}`} />
                  </Button>
                </CollapsibleTrigger>
                <CollapsibleContent>
                  <div className="border rounded-b-lg p-3 bg-card">
                    <DentalChart compact />
                  </div>
                </CollapsibleContent>
              </Collapsible>
            </div>
          </div>

          {/* Right: Sub-tabs */}
          <div className="flex-1 min-w-0">
            <Tabs value={activeSubTab} onValueChange={setActiveSubTab}>
              <div className="overflow-x-auto" style={{ scrollSnapType: 'x mandatory' }}>
                <TabsList className="inline-flex w-auto min-w-full">
                  <TabsTrigger value="findings" className="gap-1 text-xs" style={{ scrollSnapAlign: 'start' }}>
                    <Eye className="w-3 h-3" /> Findings
                  </TabsTrigger>
                  <TabsTrigger value="plans" className="gap-1 text-xs" style={{ scrollSnapAlign: 'start' }}>
                    <ClipboardList className="w-3 h-3" /> Plans
                  </TabsTrigger>
                  <TabsTrigger value="consent" className="gap-1 text-xs" style={{ scrollSnapAlign: 'start' }}>
                    <FileText className="w-3 h-3" /> Consent
                  </TabsTrigger>
                  <TabsTrigger value="execution" className="gap-1 text-xs" style={{ scrollSnapAlign: 'start' }}>
                    <Syringe className="w-3 h-3" /> Execution
                  </TabsTrigger>
                </TabsList>
              </div>

              <TabsContent value="findings" className="mt-3">
                <ClinicalFindingsPanel
                  patientId={patientId}
                  onFindingsChange={setFindings}
                  onCreatePlanFromFindings={(ids) => {
                    setSelectedFindingIds(ids);
                    setAutoShowPlanForm(true);
                    setActiveSubTab('plans');
                  }}
                />
              </TabsContent>

              <TabsContent value="plans" className="mt-3">
                <TreatmentPlanOptionsPanel
                  patientId={patientId}
                  findingIds={selectedFindingIds}
                  findings={findings}
                  autoShowForm={autoShowPlanForm}
                  onPlanFinalized={() => { setAutoShowPlanForm(false); setSelectedFindingIds([]); }}
                />
              </TabsContent>

              <TabsContent value="consent" className="mt-3">
                <ConsentFormEditor
                  patientId={patientId}
                  patientName={patientName}
                  doctorName={doctorName}
                  patientAge={patientAge}
                />
              </TabsContent>

              <TabsContent value="execution" className="mt-3">
                <ProcedureExecutionInline
                  patientId={patientId}
                  patientName={patientName}
                />
              </TabsContent>
            </Tabs>
          </div>
        </div>
      </div>
    </TooltipProvider>
  );
}
