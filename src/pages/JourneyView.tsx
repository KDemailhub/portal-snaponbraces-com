import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { supabase } from '@/integrations/supabase/client';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown } from 'lucide-react';
import { formatDate, formatDateTime } from '@/lib/utils';
import { format } from 'date-fns';
import IPRQuadrantDiagram from '@/components/IPRQuadrantDiagram';
import ToothMovementChart from '@/components/ToothMovementChart';
import { IPRData, ToothMovementData } from '@/lib/csv-parser';
import SnaponLogo from '@/components/SnaponLogo';

interface PatientInfo { patient_name: string; patient_id_label: string | null; }
interface PhaseInfo { id: string; phase_name: string; phase_order: number; }
interface PlanInfo { id: string; phase_id: string; plan_name: string; plan_date: string | null; notes: string | null; status: string; }
interface SectionInfo { plan_id: string; section_type: string; data_json: any; file_url: string | null; caption: string | null; sort_order: number; }
interface RemarkInfo { plan_id: string; remark_text: string; created_at: string; }

const SECTION_TABS = ['feasibility', 'ipr', 'movement', 'images', 'video', 'audio', 'remarks'] as const;
const TAB_LABELS: Record<string, string> = {
  feasibility: 'Feasibility', ipr: 'IPR', movement: 'Movement',
  images: 'Images', video: 'Video', audio: 'Audio', remarks: 'Remarks',
};

export default function JourneyView() {
  const { token } = useParams();
  const [patient, setPatient] = useState<PatientInfo | null>(null);
  const [phases, setPhases] = useState<PhaseInfo[]>([]);
  const [plans, setPlans] = useState<PlanInfo[]>([]);
  const [sections, setSections] = useState<SectionInfo[]>([]);
  const [remarks, setRemarks] = useState<RemarkInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [openPhases, setOpenPhases] = useState<Set<string>>(new Set());
  const [openPlans, setOpenPlans] = useState<Set<string>>(new Set());
  const [activeTabs, setActiveTabs] = useState<Record<string, string>>({});

  useEffect(() => { if (token) loadJourney(token); }, [token]);

  const loadJourney = async (shareToken: string) => {
    try {
      const projectId = import.meta.env.VITE_SUPABASE_PROJECT_ID;
      const baseUrl = import.meta.env.VITE_SUPABASE_URL || `https://${projectId}.supabase.co`;
      const res = await fetch(`${baseUrl}/functions/v1/get-shared-report?token=${encodeURIComponent(shareToken)}&type=journey`);
      
      if (res.ok) {
        const data = await res.json();
        if (data.error) { setError(data.error); setLoading(false); return; }
        setPatient(data.patient);
        setPhases(data.phases || []);
        setOpenPhases(new Set((data.phases || []).map((p: any) => p.id)));
        setPlans(data.plans || []);
        // Open all plans by default
        setOpenPlans(new Set((data.plans || []).map((p: any) => p.id)));
        setSections(data.sections || []);
        setRemarks(data.remarks || []);
        setLoading(false);
        return;
      }
    } catch {
      // Fallback to direct query
    }

    const { data: patientData, error: pErr } = await supabase.from('patients').select('*').eq('share_token', shareToken).single();
    if (pErr || !patientData) { setError('Patient journey not found.'); setLoading(false); return; }
    setPatient(patientData);
    const { data: phaseData } = await supabase.from('phases').select('*').eq('patient_id', patientData.id).order('phase_order');
    setPhases(phaseData || []);
    setOpenPhases(new Set((phaseData || []).map(p => p.id)));
    if (phaseData && phaseData.length > 0) {
      const phaseIds = phaseData.map(p => p.id);
      const { data: planData } = await supabase.from('treatment_plans').select('*').in('phase_id', phaseIds).order('sort_order');
      setPlans(planData || []);
      setOpenPlans(new Set((planData || []).map(p => p.id)));
      if (planData && planData.length > 0) {
        const planIds = planData.map(p => p.id);
        const [{ data: sectionData }, { data: remarkData }] = await Promise.all([
          supabase.from('plan_sections').select('*').in('plan_id', planIds).order('sort_order'),
          supabase.from('plan_remarks').select('*').in('plan_id', planIds).order('created_at'),
        ]);
        setSections(sectionData || []);
        setRemarks(remarkData || []);
      }
    }
    setLoading(false);
  };

  const togglePhase = (id: string) => {
    setOpenPhases(prev => { const next = new Set(prev); next.has(id) ? next.delete(id) : next.add(id); return next; });
  };

  const togglePlan = (id: string) => {
    setOpenPlans(prev => { const next = new Set(prev); next.has(id) ? next.delete(id) : next.add(id); return next; });
  };

  const collapseAll = () => { setOpenPlans(new Set()); setOpenPhases(new Set()); };
  const expandAll = () => {
    setOpenPhases(new Set(phases.map(p => p.id)));
    setOpenPlans(new Set(plans.map(p => p.id)));
  };

  const allCollapsed = openPhases.size === 0 && openPlans.size === 0;

  const getPlanTabs = (planId: string) => {
    const planSections = sections.filter(s => s.plan_id === planId);
    const planRemarks = remarks.filter(r => r.plan_id === planId);
    const tabs: string[] = [];
    if (planSections.some(s => s.section_type === 'feasibility')) tabs.push('feasibility');
    if (planSections.some(s => s.section_type === 'ipr')) tabs.push('ipr');
    if (planSections.some(s => s.section_type === 'movement')) tabs.push('movement');
    if (planSections.some(s => s.section_type === 'image')) tabs.push('images');
    if (planSections.some(s => s.section_type === 'video')) tabs.push('video');
    if (planSections.some(s => s.section_type === 'audio')) tabs.push('audio');
    if (planRemarks.length > 0) tabs.push('remarks');
    return tabs;
  };

  const setActiveTab = (planId: string, tab: string) => {
    setActiveTabs(prev => ({ ...prev, [planId]: tab }));
  };

  const renderFeasibility = (sec: SectionInfo) => {
    const d = sec.data_json;
    if (!d) return null;
    return (
      <Card className="p-4 space-y-3">
        <h4 className="text-sm font-semibold">{sec.caption || 'Feasibility Report'}</h4>
        <div className="flex flex-wrap gap-2">
          {d.complexity && <Badge variant="secondary">{d.complexity}</Badge>}
          {d.extractionType && <Badge variant="outline">{d.extractionType}</Badge>}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Card className="p-3 space-y-1.5 bg-muted/30">
            <p className="text-xs font-semibold text-muted-foreground uppercase">Upper Arch</p>
            {d.upperAlignersCount && <div className="text-xs"><span className="text-muted-foreground">Stages:</span> <span className="font-medium">{d.upperAlignersCount}</span></div>}
            {d.upperOvercorrectionStages && <div className="text-xs"><span className="text-muted-foreground">O/C Stages:</span> <span className="font-medium">{d.upperOvercorrectionStages}</span></div>}
            {d.upperArch && <div className="text-xs"><span className="text-muted-foreground">Arch:</span> <span className="font-medium">{d.upperArch}</span></div>}
            {d.iprUpper && <div className="text-xs"><span className="text-muted-foreground">IPR:</span> <span className="font-medium">{d.iprUpper}</span></div>}
            {d.attachmentUpper && <div className="text-xs"><span className="text-muted-foreground">Attachments:</span> <span className="font-medium">{d.attachmentUpper}</span></div>}
          </Card>
          <Card className="p-3 space-y-1.5 bg-muted/30">
            <p className="text-xs font-semibold text-muted-foreground uppercase">Lower Arch</p>
            {d.lowerAlignersCount && <div className="text-xs"><span className="text-muted-foreground">Stages:</span> <span className="font-medium">{d.lowerAlignersCount}</span></div>}
            {d.lowerOvercorrectionStages && <div className="text-xs"><span className="text-muted-foreground">O/C Stages:</span> <span className="font-medium">{d.lowerOvercorrectionStages}</span></div>}
            {d.lowerArch && <div className="text-xs"><span className="text-muted-foreground">Arch:</span> <span className="font-medium">{d.lowerArch}</span></div>}
            {d.iprLower && <div className="text-xs"><span className="text-muted-foreground">IPR:</span> <span className="font-medium">{d.iprLower}</span></div>}
            {d.attachmentLower && <div className="text-xs"><span className="text-muted-foreground">Attachments:</span> <span className="font-medium">{d.attachmentLower}</span></div>}
          </Card>
        </div>
        {d.notes && <div className="p-2 bg-muted/50 rounded text-sm text-muted-foreground">{d.notes}</div>}
      </Card>
    );
  };

  const renderPlanContent = (plan: PlanInfo) => {
    const planSections = sections.filter(s => s.plan_id === plan.id);
    const planRemarks = remarks.filter(r => r.plan_id === plan.id);
    const tabs = getPlanTabs(plan.id);
    const activeTab = activeTabs[plan.id] || tabs[0] || '';

    if (tabs.length === 0) return <p className="text-sm text-muted-foreground py-2">No content</p>;

    return (
      <div className="space-y-3">
        {tabs.length > 1 && (
          <div className="flex items-center gap-1 overflow-x-auto pb-1">
            {tabs.map(tab => (
              <button
                key={tab}
                onClick={() => setActiveTab(plan.id, tab)}
                className={`text-xs px-3 py-1.5 rounded-full whitespace-nowrap transition-colors ${
                  activeTab === tab
                    ? 'bg-primary text-primary-foreground'
                    : 'text-muted-foreground hover:bg-muted'
                }`}
              >
                {TAB_LABELS[tab] || tab}
              </button>
            ))}
          </div>
        )}

        {activeTab === 'feasibility' && planSections.filter(s => s.section_type === 'feasibility').map((sec, idx) => (
          <div key={idx}>{renderFeasibility(sec)}</div>
        ))}

        {activeTab === 'ipr' && planSections.filter(s => s.section_type === 'ipr').map((sec, idx) => (
          <div key={idx} className="space-y-2">
            {sec.caption && <p className="text-sm font-medium">{sec.caption}</p>}
            <IPRQuadrantDiagram iprData={sec.data_json as IPRData} />
          </div>
        ))}

        {activeTab === 'movement' && planSections.filter(s => s.section_type === 'movement').map((sec, idx) => (
          <div key={idx}>
            {sec.caption && <p className="text-sm font-medium mb-2">{sec.caption}</p>}
            <ToothMovementChart data={sec.data_json as ToothMovementData} />
          </div>
        ))}

        {activeTab === 'images' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {planSections.filter(s => s.section_type === 'image').map((sec, idx) => (
              <div key={idx} className="space-y-1">
                {sec.file_url && <img src={sec.file_url} alt={sec.caption || 'Illustration'} className="w-full rounded-lg object-cover" />}
                {sec.caption && <p className="text-xs text-muted-foreground">{sec.caption}</p>}
              </div>
            ))}
          </div>
        )}

        {activeTab === 'video' && planSections.filter(s => s.section_type === 'video').map((sec, idx) => (
          <div key={idx}>
            {sec.caption && <p className="text-sm text-muted-foreground mb-2">{sec.caption}</p>}
            <video src={sec.file_url!} controls controlsList="nodownload" playsInline className="w-full rounded-lg">
              Your browser does not support video playback.
            </video>
          </div>
        ))}

        {activeTab === 'audio' && planSections.filter(s => s.section_type === 'audio').map((sec, idx) => (
          <div key={idx} className="space-y-2">
            {sec.file_url && <audio src={sec.file_url} controls controlsList="nodownload" className="w-full">Your browser does not support audio playback.</audio>}
            {sec.data_json?.transcription && <div className="p-3 bg-muted/50 rounded-lg text-sm">{sec.data_json.transcription}</div>}
          </div>
        ))}

        {activeTab === 'remarks' && planRemarks.length > 0 && (
          <div className="space-y-2">
            {planRemarks.map((r, i) => (
              <div key={i} className="flex gap-2 text-sm">
                <span className="text-xs text-muted-foreground shrink-0">{formatDateTime(r.created_at)}</span>
                <p>{r.remark_text}</p>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  };

  if (loading) return <div className="min-h-screen flex items-center justify-center bg-background"><div className="animate-pulse text-muted-foreground">Loading...</div></div>;
  if (error || !patient) return <div className="min-h-screen flex items-center justify-center bg-background"><Card className="max-w-md"><CardContent className="p-8 text-center"><p className="text-muted-foreground">{error || 'Not found.'}</p></CardContent></Card></div>;

  return (
    <div className="min-h-screen bg-background">
      <header className="dental-gradient text-primary-foreground py-8">
        <div className="container mx-auto px-4 max-w-4xl">
          <div className="flex items-center justify-between">
            <SnaponLogo size={36} className="mb-4 [&_span]:text-primary-foreground" />
            <Button
              variant="ghost"
              size="sm"
              className="text-primary-foreground/80 hover:text-primary-foreground"
              onClick={allCollapsed ? expandAll : collapseAll}
            >
              {allCollapsed ? <ChevronsUpDown className="w-4 h-4 mr-1" /> : <ChevronsDownUp className="w-4 h-4 mr-1" />}
              {allCollapsed ? 'Expand All' : 'Collapse All'}
            </Button>
          </div>
          <h1 className="text-3xl font-bold">{patient.patient_name}</h1>
          {patient.patient_id_label && <Badge variant="secondary" className="bg-white/20 text-white border-0 mt-2">{patient.patient_id_label}</Badge>}
          <p className="mt-2 text-sm text-primary-foreground/70">Treatment Journey — {phases.length} phase(s)</p>
        </div>
      </header>

      <main className="container mx-auto px-4 max-w-4xl py-8 space-y-6">
        {phases.map((phase, phIdx) => {
          const phasePlans = plans
            .filter(p => p.phase_id === phase.id)
            .sort((a, b) => {
              if (a.plan_date && b.plan_date) return new Date(b.plan_date).getTime() - new Date(a.plan_date).getTime();
              if (a.plan_date) return -1;
              if (b.plan_date) return 1;
              return 0;
            });
          const isOpen = openPhases.has(phase.id);
          return (
            <Card key={phase.id} className="overflow-hidden">
              <div className="flex items-center gap-3 px-6 py-4 cursor-pointer hover:bg-muted/30 transition-colors" onClick={() => togglePhase(phase.id)}>
                {isOpen ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                <div className="w-8 h-8 rounded-full dental-gradient flex items-center justify-center text-primary-foreground text-sm font-bold">{phIdx + 1}</div>
                <div className="flex-1">
                  <h2 className="font-semibold">{phase.phase_name}</h2>
                  <p className="text-xs text-muted-foreground">{phasePlans.length} plan(s)</p>
                </div>
              </div>
              {isOpen && (
                <div className="border-t border-border/50 px-6 py-4 space-y-3">
                  {phasePlans.map(plan => {
                    const isPlanOpen = openPlans.has(plan.id);
                    return (
                      <Card key={plan.id} className="overflow-hidden border-border/50">
                        <div
                          className="flex items-center gap-3 px-4 py-3 cursor-pointer hover:bg-muted/20 transition-colors"
                          onClick={() => togglePlan(plan.id)}
                        >
                          {isPlanOpen ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <h3 className="font-semibold text-sm">{plan.plan_name}</h3>
                              <Badge variant={plan.status === 'published' ? 'default' : 'outline'} className="text-[10px]">{plan.status}</Badge>
                            </div>
                            <div className="flex items-center gap-2 mt-0.5">
                              {plan.plan_date && <span className="text-[10px] text-muted-foreground">{formatDate(plan.plan_date)}</span>}
                              {plan.notes && <span className="text-[10px] text-muted-foreground truncate max-w-[200px]">• {plan.notes}</span>}
                            </div>
                          </div>
                        </div>
                        {isPlanOpen && (
                          <div className="border-t border-border/30 px-4 py-4">
                            {renderPlanContent(plan)}
                          </div>
                        )}
                      </Card>
                    );
                  })}
                </div>
              )}
            </Card>
          );
        })}
        <div className="text-center text-xs text-muted-foreground pt-8 border-t border-border/50">Generated with Snapon Braces • {format(new Date(), 'yyyy')}</div>
      </main>
    </div>
  );
}
