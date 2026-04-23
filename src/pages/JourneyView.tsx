import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { supabase } from '@/integrations/supabase/client';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown, Printer, Search, AlertTriangle } from 'lucide-react';
import { formatDate, formatDateTime } from '@/lib/utils';
import { format } from 'date-fns';
import IPRQuadrantDiagram from '@/components/IPRQuadrantDiagram';
import ToothMovementChart from '@/components/ToothMovementChart';
import { IPRData, ToothMovementData } from '@/lib/csv-parser';
import SnaponLogo from '@/components/SnaponLogo';
import FeasibilityCard from '@/components/FeasibilityCard';
import FilePreviewModal, { PreviewFile } from '@/components/FilePreviewModal';
import HipaaShareAdvisory from '@/components/HipaaShareAdvisory';
import ShareLinkRevokedNotice from '@/components/ShareLinkRevokedNotice';

interface PatientInfo { patient_name: string; patient_id_label: string | null; }
interface PhaseInfo { id: string; phase_name: string; phase_order: number; }
interface PlanInfo { id: string; phase_id: string; plan_name: string; plan_date: string | null; notes: string | null; status: string; }
interface SectionInfo { plan_id: string; section_type: string; data_json: any; file_url: string | null; caption: string | null; sort_order: number; }
interface RemarkInfo { plan_id: string; remark_text: string; created_at: string; }

const TAB_LABELS: Record<string, string> = {
  feasibility: 'Feasibility', ipr: 'IPR', movement: 'Movement',
  images: 'Images', video: 'Video', audio: 'Audio', remarks: 'Remarks',
};

export default function JourneyView({ shareType }: { shareType?: 'journey' | 'phase' } = {}) {
  const { token } = useParams();
  const [patient, setPatient] = useState<PatientInfo | null>(null);
  const [phases, setPhases] = useState<PhaseInfo[]>([]);
  const [plans, setPlans] = useState<PlanInfo[]>([]);
  const [sections, setSections] = useState<SectionInfo[]>([]);
  const [remarks, setRemarks] = useState<RemarkInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [revoked, setRevoked] = useState(false);
  const [openPhases, setOpenPhases] = useState<Set<string>>(new Set());
  const [openPlans, setOpenPlans] = useState<Set<string>>(new Set());
  const [activeTabs, setActiveTabs] = useState<Record<string, string>>({});
  const [searchQuery, setSearchQuery] = useState('');
  const [previewFile, setPreviewFile] = useState<PreviewFile | null>(null);

  useEffect(() => { if (token) loadJourney(token); }, [token, shareType]);

  const loadJourney = async (shareToken: string) => {
    try {
      const projectId = import.meta.env.VITE_SUPABASE_PROJECT_ID;
      const baseUrl = import.meta.env.VITE_SUPABASE_URL || `https://${projectId}.supabase.co`;
      const resolvedType = shareType || 'journey';
      const res = await fetch(`${baseUrl}/functions/v1/get-shared-report?token=${encodeURIComponent(shareToken)}&type=${resolvedType}`);
      
      if (res.ok) {
        const data = await res.json();
        if (data.revoked) { setRevoked(true); setLoading(false); return; }
        if (data.error) { setError(data.error); setLoading(false); return; }
        setPatient(data.patient);
        setPhases(data.phases || []);
        setOpenPhases(new Set((data.phases || []).map((p: any) => p.id)));
        setPlans(data.plans || []);
        setOpenPlans(new Set((data.plans || []).map((p: any) => p.id)));
        setSections(data.sections || []);
        setRemarks(data.remarks || []);
        setLoading(false);
        return;
      }
    } catch {
      // Fallback to direct query
    }

    // Fallback: direct Supabase query (authenticated users)
    if (shareType === 'phase') {
      const { data: phaseData, error: phErr } = await supabase.from('phases').select('*').eq('share_token', shareToken).single();
      if (phErr || !phaseData) { setError('Phase not found.'); setLoading(false); return; }
      const { data: patientData } = await supabase.from('patients').select('patient_name, patient_id_label').eq('id', phaseData.patient_id).single();
      setPatient(patientData || { patient_name: 'Patient', patient_id_label: null });
      setPhases([{ id: phaseData.id, phase_name: phaseData.phase_name, phase_order: phaseData.phase_order }]);
      setOpenPhases(new Set([phaseData.id]));
      const { data: planData } = await supabase.from('treatment_plans').select('*').eq('phase_id', phaseData.id).order('sort_order');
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
      setLoading(false);
      return;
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

  const totalPlans = plans.length;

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

  const MediaMissing = () => (
    <div className="flex items-center gap-2 p-4 bg-muted/30 rounded-lg text-sm text-muted-foreground">
      <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />
      <span>This content may have been modified or removed. Please contact the administrator if needed.</span>
    </div>
  );

  const renderPlanContent = (plan: PlanInfo) => {
    const planSections = sections.filter(s => s.plan_id === plan.id);
    const planRemarks = remarks.filter(r => r.plan_id === plan.id);
    const tabs = getPlanTabs(plan.id);
    const activeTab = activeTabs[plan.id] || tabs[0] || '';

    if (tabs.length === 0) return <p className="text-sm text-muted-foreground py-2">No content</p>;

    return (
      <div className="space-y-3">
        {tabs.length > 1 && (
          <div className="flex items-center gap-1 overflow-x-auto pb-1 sticky top-0 bg-background z-10 pt-1">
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
          <div key={idx}><FeasibilityCard data={sec.data_json} caption={sec.caption} /></div>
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
                {sec.file_url ? (
                  <img
                    src={sec.file_url}
                    alt={sec.caption || 'Illustration'}
                    className="w-full rounded-lg object-cover cursor-pointer hover:opacity-90 transition-opacity"
                    onClick={() => setPreviewFile({ name: sec.caption || 'Image', url: sec.file_url!, type: 'image/jpeg', size: 0 })}
                  />
                ) : (
                  <MediaMissing />
                )}
                {sec.caption && <p className="text-xs text-muted-foreground">{sec.caption}</p>}
              </div>
            ))}
          </div>
        )}

        {activeTab === 'video' && planSections.filter(s => s.section_type === 'video').map((sec, idx) => (
          <div key={idx}>
            {sec.caption && <p className="text-sm text-muted-foreground mb-2">{sec.caption}</p>}
            {sec.file_url ? (
              <video src={sec.file_url} controls controlsList="nodownload" playsInline className="w-full rounded-lg">
                Your browser does not support video playback.
              </video>
            ) : (
              <MediaMissing />
            )}
          </div>
        ))}

        {activeTab === 'audio' && planSections.filter(s => s.section_type === 'audio').map((sec, idx) => (
          <div key={idx} className="space-y-2">
            {sec.file_url ? (
              <audio src={sec.file_url} controls controlsList="nodownload" className="w-full">Your browser does not support audio playback.</audio>
            ) : (
              <MediaMissing />
            )}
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
  if (revoked) return <ShareLinkRevokedNotice />;
  if (error || !patient) return (
    <div className="min-h-screen flex items-center justify-center bg-background p-4">
      <Card className="max-w-md w-full">
        <CardContent className="p-8 text-center space-y-3">
          <AlertTriangle className="w-10 h-10 text-amber-500 mx-auto" />
          <h1 className="text-lg font-semibold">Shared report not available</h1>
          <p className="text-sm text-muted-foreground">
            {error || 'This link is invalid, expired, or no longer shared.'}
          </p>
          <p className="text-xs text-muted-foreground">
            If you reached this from your dashboard, please use the patient workbench to view the journey.
          </p>
        </CardContent>
      </Card>
    </div>
  );

  const filteredPhases = searchQuery
    ? phases.filter(phase => {
        const phasePlans = plans.filter(p => p.phase_id === phase.id);
        return phase.phase_name.toLowerCase().includes(searchQuery.toLowerCase()) ||
          phasePlans.some(p => p.plan_name.toLowerCase().includes(searchQuery.toLowerCase()));
      })
    : phases;

  return (
    <div className="min-h-screen bg-background">
      {token && <HipaaShareAdvisory token={token} />}
      <header className="dental-gradient text-primary-foreground py-8 print:py-4 print:bg-primary">
        <div className="container mx-auto px-4 max-w-4xl">
          <div className="flex items-center justify-between">
            <SnaponLogo size={36} className="mb-4 [&_span]:text-primary-foreground" />
            <div className="flex items-center gap-2 print:hidden">
              <Button
                variant="ghost"
                size="sm"
                className="text-primary-foreground/80 hover:text-primary-foreground"
                onClick={() => window.print()}
              >
                <Printer className="w-4 h-4 mr-1" /> Print
              </Button>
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
          </div>
          <h1 className="text-3xl font-bold">{patient.patient_name}</h1>
          <div className="flex items-center gap-2 mt-2 flex-wrap">
            {patient.patient_id_label && <Badge variant="secondary" className="bg-white/20 text-white border-0">{patient.patient_id_label}</Badge>}
            <Badge variant="secondary" className="bg-white/15 text-white/90 border-0 text-xs">
              {totalPlans} plan{totalPlans !== 1 ? 's' : ''} across {phases.length} phase{phases.length !== 1 ? 's' : ''}
            </Badge>
          </div>
          <p className="mt-1 text-sm text-primary-foreground/70">{shareType === 'phase' ? `Phase: ${phases[0]?.phase_name || 'Treatment Phase'}` : 'Treatment Journey'}</p>
        </div>
      </header>

      <main className="container mx-auto px-4 max-w-4xl py-8 space-y-6">
        {/* Search bar */}
        {totalPlans > 3 && (
          <div className="relative max-w-sm print:hidden">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Search plans or phases..."
              className="pl-9"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
            />
          </div>
        )}

        {filteredPhases.map((phase, phIdx) => {
          const phasePlans = plans
            .filter(p => p.phase_id === phase.id)
            .filter(p => !searchQuery || p.plan_name.toLowerCase().includes(searchQuery.toLowerCase()) || phase.phase_name.toLowerCase().includes(searchQuery.toLowerCase()))
            .sort((a, b) => {
              if (a.plan_date && b.plan_date) return new Date(b.plan_date).getTime() - new Date(a.plan_date).getTime();
              if (a.plan_date) return -1;
              if (b.plan_date) return 1;
              return 0;
            });
          const isOpen = openPhases.has(phase.id);
          return (
            <Card key={phase.id} className="overflow-hidden print:break-inside-avoid">
              <div className="flex items-center gap-3 px-6 py-4 cursor-pointer hover:bg-muted/30 transition-colors" onClick={() => togglePhase(phase.id)}>
                {isOpen ? <ChevronDown className="w-4 h-4 print:hidden" /> : <ChevronRight className="w-4 h-4 print:hidden" />}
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
                      <Card key={plan.id} className="overflow-hidden border-border/50 print:break-inside-avoid">
                        <div
                          className="flex items-center gap-3 px-4 py-3 cursor-pointer hover:bg-muted/20 transition-colors"
                          onClick={() => togglePlan(plan.id)}
                        >
                          {isPlanOpen ? <ChevronDown className="w-3 h-3 print:hidden" /> : <ChevronRight className="w-3 h-3 print:hidden" />}
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <h3 className="font-semibold text-sm">{plan.plan_name}</h3>
                              <Badge variant={plan.status === 'published' ? 'default' : 'outline'} className="text-[10px]">{plan.status}</Badge>
                            </div>
                            <div className="flex items-center gap-2 mt-0.5">
                              {plan.plan_date && <span className="text-[10px] text-muted-foreground">{formatDate(plan.plan_date)}</span>}
                              {plan.notes && !plan.notes.trim().startsWith('{') && !plan.notes.trim().startsWith('[') && <span className="text-[10px] text-muted-foreground truncate max-w-[200px]">• {plan.notes}</span>}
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

      <FilePreviewModal
        file={previewFile}
        isOpen={!!previewFile}
        onClose={() => setPreviewFile(null)}
      />
    </div>
  );
}
