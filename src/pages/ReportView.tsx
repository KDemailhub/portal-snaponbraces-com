import { useEffect, useState } from 'react';
import { useParams } from '@/lib/router-compat';
import { supabase } from '@/integrations/supabase/client';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { format } from 'date-fns';
import { formatDate, formatDateTime } from '@/lib/utils';
import { Printer } from 'lucide-react';
import IPRQuadrantDiagram from '@/components/clinical/IPRQuadrantDiagram';
import ToothMovementChart from '@/components/ToothMovementChart';
import { IPRData, ToothMovementData } from '@/lib/csv-parser';
import ReportNav from '@/components/ReportNav';
import SnaponLogo from '@/components/SnaponLogo';
import FeasibilityCard from '@/components/FeasibilityCard';
import FilePreviewModal, { PreviewFile } from '@/components/FilePreviewModal';
import HipaaShareAdvisory from '@/components/HipaaShareAdvisory';
import UnpublishedNotice from '@/components/UnpublishedNotice';
import SharePinPrompt from '@/components/share/SharePinPrompt';
import { getSharedReport } from '@/lib/get-shared-report.functions';
import WatermarkedImage, { primeBrandingCache } from '@/components/WatermarkedImage';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import { sanitizeSvg } from '@/lib/sanitize';
import RichTextView from '@/components/RichTextView';
import HtmlDocFrame from '@/components/HtmlDocFrame';
import PdfEmbed from '@/components/PdfEmbed';
import TableSectionView from '@/components/TableSectionView';
import { ensureBlankIPRSections } from '@/lib/plan-section-normalization';
import PlanContentTabs from '@/components/plan/PlanContentTabs';

interface PatientInfo { patient_name: string; patient_id_label: string | null; }
interface PlanData { plan_name: string; plan_date: string | null; notes: string | null; }
interface SectionData { section_type: string; data_json: any; caption: string | null; file_url: string | null; sort_order: number; }
interface RemarkData {
  remark_text: string; created_at: string; user_id?: string;
  is_guest?: boolean; guest_name?: string | null; guest_location?: string | null;
}

export default function ReportView() {
  const { token } = useParams();
  const [patientInfo, setPatientInfo] = useState<PatientInfo | null>(null);
  const [planData, setPlanData] = useState<PlanData | null>(null);
  const [sections, setSections] = useState<SectionData[]>([]);
  const [remarks, setRemarks] = useState<RemarkData[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [revoked, setRevoked] = useState(false);
  const [needsPin, setNeedsPin] = useState(false);
  const [pinMessage, setPinMessage] = useState<string | null>(null);
  const [branding, setBranding] = useState<{ logo_url: string | null; allow_companion_download: boolean } | null>(null);
  const [presetFields, setPresetFields] = useState<unknown | null>(null);
  const [guestStatus, setGuestStatus] = useState<{ enabled: boolean; remaining: number | null } | null>(null);
  /** PIN accepted for this link — reused when refetching after a guest remark. */
  const [activePin, setActivePin] = useState<string | null>(null);
  const allowDownload = branding?.allow_companion_download !== false;

  useEffect(() => { if (token) loadReport(token, null); }, [token]);

  const loadReport = async (shareToken: string, pin: string | null) => {
    // All public-share traffic goes through the server fn — direct table reads
    // are blocked by RLS for anon. It validates the token, expiry/revoke and
    // PIN, and signs media URLs.
    setLoading(true);
    try {
      const data: any = await getSharedReport({ data: { token: shareToken, type: 'report', pin } });
      if (data?.needs_pin) { setNeedsPin(true); setPinMessage(data.error || null); setLoading(false); return; }
      setNeedsPin(false);
      if (data.revoked) { setRevoked(true); setLoading(false); return; }
      if (data.error) { setError(data.error); setLoading(false); return; }
      setPatientInfo(data.patient || null);
      setPlanData(data.plan);
      setSections(ensureBlankIPRSections(data.sections || []));
      setRemarks(data.remarks || []);
      setGuestStatus(data.guest_remarks ? { enabled: !!data.guest_remarks.enabled, remaining: data.guest_remarks.remaining ?? null } : null);
      setActivePin(pin);
      setPresetFields(data.presetFieldsByPlan ? Object.values(data.presetFieldsByPlan)[0] ?? null : null);
      if (data.branding) { setBranding(data.branding); primeBrandingCache(data.branding); }
      else {
        const { data: b } = await supabase.from('branding_settings').select('logo_url, allow_companion_download').eq('scope', 'global').maybeSingle();
        if (b) setBranding(b as any);
      }
    } catch {
      setError('Unable to load report. Please check your connection.');
    } finally {
      setLoading(false);
    }
  };

  const feasibilitySections = sections.filter(s => s.section_type === 'feasibility');
  const iprSections = sections.filter(s => s.section_type === 'ipr');
  const movementSections = sections.filter(s => s.section_type === 'movement');
  const imageSections = sections.filter(s => s.section_type === 'image');
  const videoSections = sections.filter(s => s.section_type === 'video');
  const audioSections = sections.filter(s => s.section_type === 'audio');
  const modelSections = sections.filter(s => s.section_type === 'model_analysis');
  const cephSections = sections.filter(s => s.section_type === 'cephalometric');
  const tableSections = sections.filter(s => s.section_type === 'table');

  const navItems = [
    ...(feasibilitySections.length > 0 ? [{ id: 'feasibility', label: 'Feasibility' }] : []),
    ...(iprSections.length > 0 ? [{ id: 'ipr', label: 'IPR' }] : []),
    ...(movementSections.length > 0 ? [{ id: 'movement', label: 'Movement' }] : []),
    ...(modelSections.length > 0 ? [{ id: 'model', label: 'Model Analysis' }] : []),
    ...(cephSections.length > 0 ? [{ id: 'ceph', label: 'Cephalometric' }] : []),
    ...(imageSections.length > 0 ? [{ id: 'images', label: 'Images' }] : []),
    ...(videoSections.length > 0 ? [{ id: 'video', label: 'Video' }] : []),
    ...(audioSections.length > 0 ? [{ id: 'audio', label: 'Audio' }] : []),
    ...(tableSections.length > 0 ? [{ id: 'tables', label: 'Tables' }] : []),
    ...(remarks.length > 0 || guestStatus?.enabled ? [{ id: 'remarks', label: 'Remarks' }] : []),
  ];

  useDocumentTitle(
    planData ? `${planData.plan_name} · Snap-on Braces` : 'Snap-on Braces — Treatment Report',
    'Secure clinical treatment report shared by Snap-on Braces.',
  );

  if (loading) return <div className="min-h-screen flex items-center justify-center bg-background"><div className="animate-pulse text-muted-foreground">Loading report...</div></div>;
  if (needsPin) return <SharePinPrompt message={pinMessage} onSubmit={(p) => token && loadReport(token, p)} />;
  if (revoked) return <UnpublishedNotice />;
  if (error || !planData) return <UnpublishedNotice />;

  const renderFeasibilityField = (label: string, value: string | undefined, highlight?: boolean) => {
    if (!value) return null;
    return (
      <div>
        <span className="text-muted-foreground text-xs">{label}</span>
        <p className={`font-medium ${highlight ? 'text-primary' : ''}`}>{value}</p>
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-background print:bg-white">
      {token && <HipaaShareAdvisory token={token} />}
      <header className="dental-gradient text-primary-foreground py-8 print:py-4">
        <div className="container mx-auto px-4 max-w-4xl">
          <div className="flex items-center justify-between">
            <SnaponLogo size={36} className="mb-4 [&_span]:text-primary-foreground" />
            <Button variant="ghost" size="sm" className="text-primary-foreground/80 hover:text-primary-foreground print:hidden" onClick={() => window.print()}>
              <Printer className="w-4 h-4 mr-1" /> Export PDF
            </Button>
          </div>
          {patientInfo && (
            <>
              <h1 className="text-3xl font-bold">{patientInfo.patient_name}</h1>
              <div className="flex items-center gap-2 mt-2 flex-wrap">
                {patientInfo.patient_id_label && <Badge variant="secondary" className="bg-white/20 text-white border-0">{patientInfo.patient_id_label}</Badge>}
                <Badge variant="secondary" className="bg-white/15 text-white/90 border-0 text-xs">Treatment Plan Report</Badge>
              </div>
            </>
          )}
          <h2 className={`font-semibold ${patientInfo ? 'text-xl mt-3' : 'text-3xl'}`}>{planData.plan_name}</h2>
          <div className="flex items-center gap-3 mt-1 text-primary-foreground/80">
            {planData.plan_date && <span className="text-sm">{formatDate(planData.plan_date)}</span>}
          </div>
          {planData.notes && (
            <div className="mt-2 text-sm text-primary-foreground/80">
              <RichTextView html={planData.notes} className="[&_*]:text-primary-foreground/80 [&_a]:text-primary-foreground" />
            </div>
          )}
        </div>
      </header>


      <main className="container mx-auto px-4 max-w-4xl py-8 space-y-8 print:py-4 print:space-y-4">
        <PlanContentTabs
          planId={token || 'report'}
          sections={sections}
          remarks={remarks}
          allowDownload={allowDownload}
          mediaMode="public"
          presetFields={presetFields ?? undefined}
          guestRemark={guestStatus?.enabled && token
            ? { token, type: 'report', pin: activePin, enabled: true, remaining: guestStatus.remaining }
            : null}
          onGuestRemarkPosted={() => { if (token) loadReport(token, activePin); }}
        />

        <div className="text-center text-xs text-muted-foreground pt-8 border-t border-border/50 print:pt-4">
          Generated with Snapon Braces • {format(new Date(), 'yyyy')}
        </div>
      </main>
    </div>
  );
}
