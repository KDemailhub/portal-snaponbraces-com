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
import IPRQuadrantDiagram from '@/components/clinical/IPRQuadrantDiagram';
import PalmerToothPicker from '@/components/clinical/PalmerToothPicker';
import ToothMovementChart from '@/components/ToothMovementChart';
import { IPRData, ToothMovementData } from '@/lib/csv-parser';
import SnaponLogo from '@/components/SnaponLogo';
import FeasibilityCard from '@/components/FeasibilityCard';
import FilePreviewModal, { PreviewFile } from '@/components/FilePreviewModal';
import HipaaShareAdvisory from '@/components/HipaaShareAdvisory';
import UnpublishedNotice from '@/components/UnpublishedNotice';
import WatermarkedImage, { primeBrandingCache } from '@/components/WatermarkedImage';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import RichTextView from '@/components/RichTextView';
import HtmlDocFrame from '@/components/HtmlDocFrame';
import PdfEmbed from '@/components/PdfEmbed';
import TableSectionView from '@/components/TableSectionView';
import { sanitizeSvg } from '@/lib/sanitize';
import { htmlToPlainPreview } from '@/lib/format';
import { ensureBlankIPRSections } from '@/lib/plan-section-normalization';

interface PatientInfo { patient_name: string; patient_id_label: string | null; }
interface PhaseInfo { id: string; phase_name: string; phase_order: number; }
interface PlanInfo { id: string; phase_id: string; plan_name: string; plan_date: string | null; notes: string | null; status: string; }
interface SectionInfo { plan_id: string; section_type: string; data_json: any; file_url: string | null; caption: string | null; sort_order: number; }
interface RemarkInfo { plan_id: string; remark_text: string; created_at: string; }

const TAB_LABELS: Record<string, string> = {
  feasibility: 'Feasibility', ipr: 'IPR', movement: 'Movement',
  images: 'Images', video: 'Video', audio: 'Audio', tooth_chart: 'Tooth Chart',
  model: 'Model Analysis', ceph: 'Cephalometric', tables: 'Tables', remarks: 'Remarks',
};

// Tab key -> section_type stored in plan_sections.
const TAB_TO_SECTION_TYPE: Record<string, string> = {
  feasibility: 'feasibility', ipr: 'ipr', movement: 'movement',
  images: 'image', video: 'video', audio: 'audio', tooth_chart: 'tooth_chart',
  model: 'model_analysis', ceph: 'cephalometric', tables: 'table',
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
  const [branding, setBranding] = useState<{ logo_url: string | null; allow_companion_download: boolean } | null>(null);
  const allowDownload = branding?.allow_companion_download !== false; // default true if no branding row

  useEffect(() => { if (token) loadJourney(token); }, [token, shareType]);

  const loadJourney = async (shareToken: string) => {
    // All public-share traffic goes through the edge fn — direct table reads
    // are blocked by RLS for anon. The fn handles token validation,
    // expiry/revoke checks, and signs media URLs for case-files.
    try {
      const projectId = import.meta.env.VITE_SUPABASE_PROJECT_ID;
      const baseUrl = import.meta.env.VITE_SUPABASE_URL || `https://${projectId}.supabase.co`;
      if (!baseUrl) {
        console.warn('[JourneyView] VITE_SUPABASE_URL is missing — this build cannot reach the share-link backend.');
        setError('This page is misconfigured (missing backend URL). Please republish the app.');
        setLoading(false);
        return;
      }
      const resolvedType = shareType || 'journey';
      const res = await fetch(
        `${baseUrl}/functions/v1/get-shared-report?token=${encodeURIComponent(shareToken)}&type=${resolvedType}`,
      );
      if (!res.ok) {
        setError(`Unable to load this share link (status ${res.status}). Please try again.`);
        setLoading(false);
        return;
      }
      const data = await res.json();
      if (data.revoked) { setRevoked(true); setLoading(false); return; }
      if (data.error) { setError(data.error); setLoading(false); return; }
      setPatient(data.patient);
      setPhases(data.phases || []);
      setOpenPhases(new Set((data.phases || []).map((p: any) => p.id)));
      setPlans(data.plans || []);
      setOpenPlans(new Set((data.plans || []).map((p: any) => p.id)));
      setSections(ensureBlankIPRSections(data.sections || []));
      setRemarks(data.remarks || []);
      if (data.branding) { setBranding(data.branding); primeBrandingCache(data.branding); }
      else {
        // Fallback: fetch branding directly (public SELECT policy allows anon).
        const { data: b } = await supabase.from('branding_settings').select('logo_url, allow_companion_download').eq('scope', 'global').maybeSingle();
        if (b) setBranding(b as any);
      }
    } catch {
      setError('Unable to load this share link. Please check your connection.');
    } finally {
      setLoading(false);
    }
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
    if (planSections.some(s => s.section_type === 'tooth_chart')) tabs.push('tooth_chart');
    if (planSections.some(s => s.section_type === 'model_analysis')) tabs.push('model');
    if (planSections.some(s => s.section_type === 'cephalometric')) tabs.push('ceph');
    if (planSections.some(s => s.section_type === 'table')) tabs.push('tables');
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

    // Prefer the author-renamed section caption (from preset/plan builder) over default tab label.
    const labelFor = (tab: string) => {
      const sectionType = TAB_TO_SECTION_TYPE[tab];
      if (sectionType) {
        // Captions are stored as "<Section Title> — <Element Label>" when
        // produced via the form-builder preset. For the tab label we want
        // only the user-renamed section title, not the per-element label.
        const sec = planSections.find(s => s.section_type === sectionType && s.caption && s.caption.trim());
        if (sec?.caption) {
          const prefix = sec.caption.split(' — ')[0]?.trim();
          if (prefix) return prefix;
        }
      }
      return TAB_LABELS[tab] || tab;
    };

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
                {labelFor(tab)}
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
            <IPRQuadrantDiagram iprData={sec.data_json as IPRData} extractions={(sec.data_json as any)?.extractions} toothAnnotations={(sec.data_json as any)?.toothAnnotations} />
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
                  <div
                    className="w-full rounded-lg overflow-hidden cursor-pointer hover:opacity-90 transition-opacity"
                    onClick={() => setPreviewFile({ name: sec.caption || 'Image', url: sec.file_url!, type: 'image/jpeg', size: 0 })}
                  >
                    <WatermarkedImage src={sec.file_url} alt={sec.caption || 'Illustration'} allowDownload={allowDownload} className="w-full" />
                  </div>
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

        {activeTab === 'tooth_chart' && planSections.filter(s => s.section_type === 'tooth_chart').map((sec, idx) => {
          const teeth: string[] = sec.data_json?.teeth || [];
          return (
            <div key={idx} className="space-y-2">
              {sec.caption && <p className="text-sm font-medium">{sec.caption}</p>}
              <PalmerToothPicker selected={new Set(teeth)} onChange={() => {}} readOnly />
              {sec.data_json?.notes && (
                <div className="text-xs text-muted-foreground p-2 bg-muted/40 rounded">
                  <RichTextView html={sec.data_json.notes} />
                </div>
              )}
            </div>
          );
        })}

        {activeTab === 'remarks' && planRemarks.length > 0 && (
          <div className="space-y-2">
            {planRemarks.map((r, i) => (
              <div key={i} className="flex gap-2 text-sm">
                <span className="text-xs text-muted-foreground shrink-0">{formatDateTime(r.created_at)}</span>
                <RichTextView html={r.remark_text} className="text-sm" />
              </div>
            ))}
          </div>
        )}

        {activeTab === 'model' && planSections.filter(s => s.section_type === 'model_analysis').map((sec, idx) => {
          const isPdf = !!sec.file_url && (sec.data_json?.embedded_pdf || /\.pdf(\?|$)/i.test(sec.file_url));
          return (
            <div key={idx} className="space-y-2">
              {sec.caption && <p className="text-sm font-medium">{sec.caption}</p>}
              {isPdf ? (
                <PdfEmbed src={sec.file_url} title={sec.caption || 'Model Analysis'} height={560} />
              ) : sec.data_json?.discrepancies ? (
                <div className="overflow-x-auto rounded-lg border border-border/50">
                  <table className="min-w-full text-xs border-collapse">
                    <thead><tr className="bg-muted/40"><th className="text-left p-1.5">Description</th><th className="text-center p-1.5">Norm</th><th className="text-center p-1.5">Value</th><th className="text-center p-1.5">Diff</th></tr></thead>
                    <tbody>
                      {sec.data_json.discrepancies.map((d: any, i: number) => (
                        <tr key={i} className="border-t border-border/30"><td className="p-1.5">{d.description}</td><td className="p-1.5 text-center text-muted-foreground">{d.norm || '—'}</td><td className="p-1.5 text-center font-medium">{d.value || '—'}</td><td className="p-1.5 text-center">{d.diff || '—'}</td></tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : null}
            </div>
          );
        })}

        {activeTab === 'ceph' && planSections.filter(s => s.section_type === 'cephalometric').map((sec, idx) => (
          <div key={idx} className="space-y-3">
            {sec.caption && <p className="text-sm font-medium">{sec.caption}</p>}
            {sec.data_json?.cephSvg && !sec.data_json?.htmlDoc && !sec.file_url && (
              <div className="flex justify-center border border-border/30 rounded-lg p-2 bg-card max-h-72 overflow-auto" dangerouslySetInnerHTML={{ __html: sanitizeSvg(sec.data_json.cephSvg) }} />
            )}
            {(sec.data_json?.htmlDoc || sec.file_url) && (
              <HtmlDocFrame
                html={sec.data_json?.htmlDoc}
                src={sec.data_json?.htmlDoc ? undefined : sec.file_url}
                downloadName={sec.caption ? `${sec.caption}.html` : 'cephalometric.html'}
                maxHeight={900}
              />
            )}
            {!sec.data_json?.htmlDoc && !sec.data_json?.cephSvg && !sec.file_url && (
              <p className="text-sm text-muted-foreground italic">No cephalometric content uploaded.</p>
            )}
          </div>
        ))}

        {activeTab === 'tables' && planSections.filter(s => s.section_type === 'table').map((sec, idx) => (
          <TableSectionView key={idx} data={sec.data_json} caption={sec.caption} />
        ))}
      </div>
    );
  };

  const docTitle = shareType === 'phase'
    ? 'Snap-on Braces — Treatment Phase'
    : 'Snap-on Braces — Patient Journey';
  useDocumentTitle(
    patient ? `${patient.patient_name} · ${docTitle}` : docTitle,
    'Secure clinical report shared by Snap-on Braces.',
  );

  if (loading) return (
    <div className="min-h-screen bg-background">
      <header className="border-b border-border/50 bg-card sticky top-0 z-10">
        <div className="container mx-auto flex items-center h-14 px-4 gap-3">
          <div className="h-8 w-8 rounded bg-muted animate-pulse" />
          <div className="h-4 w-44 rounded bg-muted animate-pulse" />
        </div>
      </header>
      <main className="container mx-auto px-4 py-6 max-w-5xl space-y-4">
        <div className="h-20 w-full rounded bg-muted animate-pulse" />
        <div className="space-y-2">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="h-16 w-full rounded bg-muted animate-pulse" />
          ))}
        </div>
      </main>
    </div>
  );
  if (revoked) return <UnpublishedNotice />;
  if (error || !patient) return (
    <UnpublishedNotice />
  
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
                              {(() => {
                                const preview = htmlToPlainPreview(plan.notes, 120);
                                if (!preview || preview.startsWith('{') || preview.startsWith('[')) return null;
                                return <span className="text-[10px] text-muted-foreground truncate max-w-[260px]">• {preview}</span>;
                              })()}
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
        allowDownload={allowDownload}
      />
    </div>
  );
}
