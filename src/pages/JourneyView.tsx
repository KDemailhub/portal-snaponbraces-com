import { useEffect, useState } from 'react';
import { useParams } from '@/lib/router-compat';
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
import SharePinPrompt from '@/components/share/SharePinPrompt';
import { getSharedReport } from '@/lib/get-shared-report.functions';
import WatermarkedImage, { primeBrandingCache } from '@/components/WatermarkedImage';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import RichTextView from '@/components/RichTextView';
import HtmlDocFrame from '@/components/HtmlDocFrame';
import PdfEmbed from '@/components/PdfEmbed';
import TableSectionView from '@/components/TableSectionView';
import { sanitizeSvg } from '@/lib/sanitize';
import { htmlToPlainPreview } from '@/lib/format';
import { ensureBlankIPRSections } from '@/lib/plan-section-normalization';
import PlanContentTabs from '@/components/plan/PlanContentTabs';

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
  const [needsPin, setNeedsPin] = useState(false);
  const [pinMessage, setPinMessage] = useState<string | null>(null);
  const [openPhases, setOpenPhases] = useState<Set<string>>(new Set());
  const [openPlans, setOpenPlans] = useState<Set<string>>(new Set());
  const [searchQuery, setSearchQuery] = useState('');
  const [branding, setBranding] = useState<{ logo_url: string | null; allow_companion_download: boolean } | null>(null);
  const [presetFieldsByPlan, setPresetFieldsByPlan] = useState<Record<string, unknown>>({});
  /** Guest remarks on a phase link (off unless staff enabled it). */
  const [guestStatus, setGuestStatus] = useState<{ enabled: boolean; remaining: number | null } | null>(null);
  /** PIN accepted for this link — reused when refetching after a guest remark. */
  const [activePin, setActivePin] = useState<string | null>(null);
  const allowDownload = branding?.allow_companion_download !== false; // default true if no branding row

  useEffect(() => { if (token) loadJourney(token, null); }, [token, shareType]);

  const loadJourney = async (shareToken: string, pin: string | null) => {
    // All public-share traffic goes through the server fn — direct table reads
    // are blocked by RLS for anon. It handles token validation,
    // expiry/revoke/PIN checks, and signs media URLs for case-files.
    setLoading(true);
    try {
      const resolvedType = (shareType || 'journey') as 'journey' | 'phase';
      const data: any = await getSharedReport({ data: { token: shareToken, type: resolvedType, pin } });
      if (data?.needs_pin) { setNeedsPin(true); setPinMessage(data.error || null); setLoading(false); return; }
      setNeedsPin(false);
      if (data.revoked) { setRevoked(true); setLoading(false); return; }
      if (data.error) { setError(data.error); setLoading(false); return; }
      setPatient(data.patient);
      setPhases(data.phases || []);
      setOpenPhases(new Set((data.phases || []).map((p: any) => p.id)));
      setPlans(data.plans || []);
      setOpenPlans(new Set((data.plans || []).map((p: any) => p.id)));
      setSections(ensureBlankIPRSections(data.sections || []));
      setRemarks(data.remarks || []);
      setPresetFieldsByPlan(data.presetFieldsByPlan || {});
      setActivePin(pin);
      setGuestStatus(data.guest_remarks ? { enabled: !!data.guest_remarks.enabled, remaining: data.guest_remarks.remaining ?? null } : null);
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

  const renderPlanContent = (plan: PlanInfo) => {
    const planSections = sections.filter(s => s.plan_id === plan.id);
    const planRemarks = remarks.filter(r => r.plan_id === plan.id);
    // Render the plan's own narrative notes (e.g. Diagnostic Summary /
    // Problem List) above the section tabs — the tab component only knows
    // about plan_sections/remarks rows, so without this the plan header
    // truncates notes to a 120-char preview.
    const rawNotes = plan.notes?.trim() || '';
    const showNotes = rawNotes && !rawNotes.startsWith('{') && !rawNotes.startsWith('[');
    return (
      <div className="space-y-4">
        {showNotes && (
          <div className="rounded-md border border-border/40 bg-muted/20 px-3 py-2">
            <RichTextView html={plan.notes} className="text-sm" />
          </div>
        )}
        <PlanContentTabs
          planId={plan.id}
          sections={planSections}
          remarks={planRemarks}
          allowDownload={allowDownload}
          mediaMode="public"
          presetFields={presetFieldsByPlan[plan.id]}
          guestRemark={guestStatus?.enabled && token && shareType === 'phase'
            ? { token, type: 'phase', pin: activePin, planId: plan.id, enabled: true, remaining: guestStatus.remaining }
            : null}
          onGuestRemarkPosted={() => token && loadJourney(token, activePin)}
        />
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
  if (needsPin) return <SharePinPrompt message={pinMessage} onSubmit={(p) => token && loadJourney(token, p)} />;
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
    </div>
  );
}
