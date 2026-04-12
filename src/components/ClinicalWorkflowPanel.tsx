import { useState, useEffect, useMemo, useRef } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger, TooltipProvider } from '@/components/ui/tooltip';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Eye, ClipboardList, Syringe, ChevronDown, Stethoscope } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useNavigate } from 'react-router-dom';
import ClinicalFindingsPanel, { Finding } from './ClinicalFindingsPanel';
import TreatmentPlanOptionsPanel from './TreatmentPlanOptionsPanel';
import ConsentFormEditor from './ConsentFormEditor';
import ProcedureExecutionInline from './ProcedureExecutionInline';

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
  const [findings, setFindings] = useState<Finding[]>([]);
  const [selectedFindingIds, setSelectedFindingIds] = useState<string[]>([]);
  const [autoShowPlanForm, setAutoShowPlanForm] = useState(false);
  const [procedures, setProcedures] = useState<any[]>([]);
  const [chartOpen, setChartOpen] = useState(true);
  const [showDeciduous, setShowDeciduous] = useState(false);
  const plansRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    loadProcedures();
  }, [patientId]);

  const loadProcedures = () => {
    supabase.from('procedure_records').select('tooth_numbers, status, procedure_name, procedure_code')
      .eq('patient_id', patientId)
      .then(({ data }) => setProcedures(data || []));
  };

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
      {teeth.map((t, idx) => {
        const info = toothInfoMap[t];
        const hasInfo = info && (info.findings.length > 0 || info.procedures.length > 0);
        // Midline separator
        const isMidline = idx === teeth.length / 2;
        const btn = (
          <button key={t} className={`${size} rounded border transition-colors font-mono flex-shrink-0 ${getToothColor(t)}`}>
            {t}
          </button>
        );
        return (
          <span key={t} className="contents">
            {isMidline && <span className="w-px bg-primary/40 mx-0.5 self-stretch" />}
            {hasInfo ? (
              <Tooltip>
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
            ) : btn}
          </span>
        );
      })}
    </div>
  );

  const DentalChart = ({ compact = false }: { compact?: boolean }) => (
    <div className={compact ? 'space-y-0.5' : 'space-y-1.5'}>
      <div className="flex items-center justify-between flex-wrap gap-1">
        <div className="flex gap-2 flex-wrap text-[9px]">
          <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded bg-amber-500/40 border border-amber-400" /> Finding</span>
          <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded bg-red-500/40 border border-red-400" /> In-progress</span>
          <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded bg-green-500/40 border border-green-400" /> Completed</span>
        </div>
        <label className="flex items-center gap-1 text-[9px] text-muted-foreground cursor-pointer">
          <input type="checkbox" checked={showDeciduous} onChange={e => setShowDeciduous(e.target.checked)} className="h-3 w-3" /> Deciduous
        </label>
      </div>
      <p className="text-[8px] text-muted-foreground text-center font-medium">PERMANENT</p>
      {renderToothRow(UPPER_TEETH, compact ? 'w-5 h-5 text-[7px]' : 'w-7 h-7 text-[9px]')}
      <div className="border-t border-dashed border-border/40 my-0.5" />
      {renderToothRow(LOWER_TEETH, compact ? 'w-5 h-5 text-[7px]' : 'w-7 h-7 text-[9px]')}
      {showDeciduous && (
        <>
          <p className="text-[8px] text-muted-foreground text-center font-medium mt-1">DECIDUOUS</p>
          {renderToothRow(UPPER_DECIDUOUS, compact ? 'w-5 h-5 text-[7px]' : 'w-6 h-6 text-[8px]')}
          {renderToothRow(LOWER_DECIDUOUS, compact ? 'w-5 h-5 text-[7px]' : 'w-6 h-6 text-[8px]')}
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
          </div>
        </div>

        {/* Mobile: Collapsible chart */}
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

        {/* 4-Quadrant Grid: Desktop */}
        <div className="hidden md:grid md:grid-cols-2 gap-3">
          {/* Q1: Dental Chart */}
          <div className="border rounded-lg p-3 bg-card">
            <p className="text-xs font-semibold mb-2">Dental Chart</p>
            <DentalChart />
          </div>

          {/* Q2: Findings */}
          <div className="border rounded-lg overflow-hidden max-h-[48vh] overflow-y-auto">
            <ClinicalFindingsPanel
              patientId={patientId}
              embedded
              onFindingsChange={setFindings}
              onCreatePlanFromFindings={(ids) => {
                setSelectedFindingIds(ids);
                setAutoShowPlanForm(true);
                plansRef.current?.scrollIntoView({ behavior: 'smooth' });
              }}
            />
          </div>

          {/* Q3: Treatment Plans + Consent */}
          <div ref={plansRef} className="border rounded-lg overflow-hidden max-h-[48vh] overflow-y-auto">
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
          </div>

          {/* Q4: Execution & History */}
          <div className="border rounded-lg overflow-hidden max-h-[48vh] overflow-y-auto">
            <ProcedureExecutionInline
              patientId={patientId}
              patientName={patientName}
              embedded
              onBillingUpdate={loadProcedures}
            />
          </div>
        </div>

        {/* Mobile: Stacked */}
        <div className="md:hidden space-y-3">
          <ClinicalFindingsPanel
            patientId={patientId}
            onFindingsChange={setFindings}
            onCreatePlanFromFindings={(ids) => {
              setSelectedFindingIds(ids);
              setAutoShowPlanForm(true);
            }}
          />
          <TreatmentPlanOptionsPanel
            patientId={patientId}
            findingIds={selectedFindingIds}
            findings={findings}
            autoShowForm={autoShowPlanForm}
            onPlanFinalized={() => { setAutoShowPlanForm(false); setSelectedFindingIds([]); loadProcedures(); }}
            patientName={patientName}
            doctorName={doctorName}
            patientAge={patientAge}
          />
          <ProcedureExecutionInline
            patientId={patientId}
            patientName={patientName}
            onBillingUpdate={loadProcedures}
          />
        </div>
      </div>
    </TooltipProvider>
  );
}
