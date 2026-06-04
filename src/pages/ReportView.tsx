import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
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
import WatermarkedImage, { primeBrandingCache } from '@/components/WatermarkedImage';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import { sanitizeSvg } from '@/lib/sanitize';
import RichTextView from '@/components/RichTextView';
import HtmlDocFrame from '@/components/HtmlDocFrame';
import PdfEmbed from '@/components/PdfEmbed';
import TableSectionView from '@/components/TableSectionView';
import { ensureBlankIPRSections } from '@/lib/plan-section-normalization';

interface PatientInfo { patient_name: string; patient_id_label: string | null; }
interface PlanData { plan_name: string; plan_date: string | null; notes: string | null; }
interface SectionData { section_type: string; data_json: any; caption: string | null; file_url: string | null; sort_order: number; }
interface RemarkData { remark_text: string; created_at: string; user_id?: string; }

export default function ReportView() {
  const { token } = useParams();
  const [patientInfo, setPatientInfo] = useState<PatientInfo | null>(null);
  const [planData, setPlanData] = useState<PlanData | null>(null);
  const [sections, setSections] = useState<SectionData[]>([]);
  const [remarks, setRemarks] = useState<RemarkData[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [revoked, setRevoked] = useState(false);
  const [previewFile, setPreviewFile] = useState<PreviewFile | null>(null);
  const [branding, setBranding] = useState<{ logo_url: string | null; allow_companion_download: boolean } | null>(null);
  const allowDownload = branding?.allow_companion_download !== false;

  useEffect(() => { if (token) loadReport(token); }, [token]);

  const loadReport = async (shareToken: string) => {
    // All public-share traffic goes through the edge fn — direct table reads
    // are blocked by RLS for anon and would silently return empty. The fn
    // performs token validation, expiry/revoke checks, and signs media URLs.
    try {
      const projectId = import.meta.env.VITE_SUPABASE_PROJECT_ID;
      const baseUrl = import.meta.env.VITE_SUPABASE_URL || `https://${projectId}.supabase.co`;
      const res = await fetch(
        `${baseUrl}/functions/v1/get-shared-report?token=${encodeURIComponent(shareToken)}&type=report`,
      );
      if (!res.ok) {
        setError('Unable to load report. Please try again.');
        setLoading(false);
        return;
      }
      const data = await res.json();
      if (data.revoked) { setRevoked(true); setLoading(false); return; }
      if (data.error) { setError(data.error); setLoading(false); return; }
      setPatientInfo(data.patient || null);
      setPlanData(data.plan);
      setSections(ensureBlankIPRSections(data.sections || []));
      setRemarks(data.remarks || []);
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
    ...(remarks.length > 0 ? [{ id: 'remarks', label: 'Remarks' }] : []),
  ];

  useDocumentTitle(
    planData ? `${planData.plan_name} · Snap-on Braces` : 'Snap-on Braces — Treatment Report',
    'Secure clinical treatment report shared by Snap-on Braces.',
  );

  if (loading) return <div className="min-h-screen flex items-center justify-center bg-background"><div className="animate-pulse text-muted-foreground">Loading report...</div></div>;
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

      {navItems.length > 1 && <ReportNav items={navItems} />}

      <main className="container mx-auto px-4 max-w-4xl py-8 space-y-8 print:py-4 print:space-y-4">
        {feasibilitySections.length > 0 && (
          <div id="feasibility" className="scroll-mt-20 space-y-6">
            {feasibilitySections.map((section, idx) => (
              <FeasibilityCard key={idx} data={section.data_json} caption={section.caption} />
            ))}
          </div>
        )}

        {iprSections.length > 0 && (
          <div id="ipr" className="scroll-mt-20 space-y-6">
            {iprSections.map((section, idx) => (
              <Card key={idx} className="print:shadow-none print:border">
                <CardHeader><CardTitle className="flex items-center gap-2"><span className="w-2 h-2 rounded-full bg-primary" />{section.caption || `IPR ${iprSections.length > 1 ? `(${idx + 1})` : ''}`}</CardTitle></CardHeader>
                <CardContent><IPRQuadrantDiagram iprData={section.data_json as IPRData} extractions={(section.data_json as any)?.extractions} toothAnnotations={(section.data_json as any)?.toothAnnotations} /></CardContent>
              </Card>
            ))}
          </div>
        )}

        {movementSections.length > 0 && (
          <div id="movement" className="scroll-mt-20 space-y-6">
            {movementSections.map((section, idx) => (
              <Card key={idx} className="print:shadow-none print:border">
                <CardHeader><CardTitle className="flex items-center gap-2"><span className="w-2 h-2 rounded-full bg-primary" />{section.caption || `Tooth Movement ${movementSections.length > 1 ? `(${idx + 1})` : ''}`}</CardTitle></CardHeader>
                <CardContent><ToothMovementChart data={section.data_json as ToothMovementData} /></CardContent>
              </Card>
            ))}
          </div>
        )}

        {modelSections.length > 0 && (
          <div id="model" className="scroll-mt-20 space-y-6">
            {modelSections.map((section, idx) => {
              const isPdf = !!section.file_url && (section.data_json?.embedded_pdf || /\.pdf(\?|$)/i.test(section.file_url));
              return (
              <Card key={idx} className="print:shadow-none print:border">
                <CardHeader><CardTitle className="flex items-center gap-2"><span className="w-2 h-2 rounded-full bg-primary" />{section.caption || 'Model Analysis'}</CardTitle></CardHeader>
                <CardContent>
                  {isPdf && (
                    <PdfEmbed src={section.file_url} title={section.caption || 'Model Analysis'} height={700} allowDownload={allowDownload} />
                  )}
                  {!isPdf && (<>
                  {section.data_json?.discrepancies && (
                    <div className="overflow-x-auto">
                      <table className="w-full text-sm border-collapse">
                        <thead>
                          <tr className="border-b border-border">
                            <th className="text-left py-1.5 px-2 text-muted-foreground font-medium">Description</th>
                            <th className="text-center py-1.5 px-2 text-muted-foreground font-medium">Norm</th>
                            <th className="text-center py-1.5 px-2 text-muted-foreground font-medium">Value</th>
                            <th className="text-center py-1.5 px-2 text-muted-foreground font-medium">Diff</th>
                          </tr>
                        </thead>
                        <tbody>
                          {section.data_json.discrepancies.map((d: any, i: number) => (
                            <tr key={i} className="border-b border-border/30">
                              <td className="py-1 px-2">{d.description}</td>
                              <td className="py-1 px-2 text-center text-muted-foreground">{d.norm || '—'}</td>
                              <td className="py-1 px-2 text-center font-medium">{d.value || '—'}</td>
                              <td className={`py-1 px-2 text-center ${d.diff && parseFloat(d.diff) < 0 ? 'text-destructive' : ''}`}>{d.diff || '—'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                  {section.data_json?.anteriorRatio && (
                    <div className="mt-3 flex gap-6 text-sm">
                      <div><span className="text-muted-foreground">Anterior Ratio:</span> <span className="font-medium">{section.data_json.anteriorRatio.value}</span> <span className="text-muted-foreground text-xs">(norm: {section.data_json.anteriorRatio.norm})</span></div>
                      <div><span className="text-muted-foreground">Overall Ratio:</span> <span className="font-medium">{section.data_json.overallRatio?.value}</span> <span className="text-muted-foreground text-xs">(norm: {section.data_json.overallRatio?.norm})</span></div>
                    </div>
                  )}
                  </>)}
                </CardContent>
              </Card>
            );
          })}
          </div>
        )}

        {cephSections.length > 0 && (
          <div id="ceph" className="scroll-mt-20 space-y-6">
            {cephSections.map((section, idx) => (
              <Card key={idx} className="print:shadow-none print:border">
                <CardHeader><CardTitle className="flex items-center gap-2"><span className="w-2 h-2 rounded-full bg-primary" />{section.caption || 'Cephalometric Analysis'}</CardTitle></CardHeader>
                <CardContent className="space-y-4">
                  {section.data_json?.cephSvg && !section.data_json?.htmlDoc && !section.file_url && (
                    <div className="flex justify-center" dangerouslySetInnerHTML={{ __html: sanitizeSvg(section.data_json.cephSvg) }} />
                  )}
                  {(section.data_json?.htmlDoc || section.file_url) && (
                    <HtmlDocFrame
                      html={section.data_json?.htmlDoc}
                      src={section.data_json?.htmlDoc ? undefined : section.file_url}
                      downloadName={section.caption ? `${section.caption}.html` : 'cephalometric.html'}
                      maxHeight={1100}
                    />
                  )}
                  {!section.data_json?.htmlDoc && !section.file_url && ['skeletal', 'dental', 'softTissue'].map(category => {
                    const items = section.data_json?.[category];
                    if (!items || items.length === 0) return null;
                    return (
                      <div key={category}>
                        <h4 className="text-sm font-semibold capitalize mb-2">{category === 'softTissue' ? 'Soft Tissue' : category} Analysis</h4>
                        <div className="overflow-x-auto">
                          <table className="w-full text-sm border-collapse">
                            <thead>
                              <tr className="border-b border-border">
                                <th className="text-left py-1 px-2 text-muted-foreground font-medium">Parameter</th>
                                <th className="text-center py-1 px-2 text-muted-foreground font-medium">Norm</th>
                                <th className="text-center py-1 px-2 text-muted-foreground font-medium">Value</th>
                                <th className="text-left py-1 px-2 text-muted-foreground font-medium">Inference</th>
                              </tr>
                            </thead>
                            <tbody>
                              {items.map((item: any, i: number) => (
                                <tr key={i} className="border-b border-border/30">
                                  <td className="py-1 px-2">{item.parameter}</td>
                                  <td className="py-1 px-2 text-center text-muted-foreground">{item.norm || '—'}</td>
                                  <td className="py-1 px-2 text-center font-medium">{item.computed || item.value || '—'}</td>
                                  <td className="py-1 px-2 text-muted-foreground text-xs">{item.inference || '—'}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    );
                  })}
                </CardContent>
              </Card>
            ))}
          </div>
        )}

        {imageSections.length > 0 && (
          <div id="images" className="scroll-mt-20 space-y-6">
            <Card className="print:shadow-none print:border">
              <CardHeader><CardTitle className="flex items-center gap-2"><span className="w-2 h-2 rounded-full bg-primary" />Illustrations</CardTitle></CardHeader>
              <CardContent>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {imageSections.map((section, idx) => (
                    <div key={idx} className="space-y-2">
                      {section.file_url && (
                        <div
                          className="w-full rounded-lg overflow-hidden cursor-pointer hover:opacity-90 transition-opacity"
                          onClick={() => setPreviewFile({ name: section.caption || `Image ${idx + 1}`, url: section.file_url!, type: 'image/jpeg', size: 0 })}
                        >
                          <WatermarkedImage src={section.file_url} alt={section.caption || 'Illustration'} allowDownload={allowDownload} className="w-full" />
                        </div>
                      )}
                      {section.caption && <p className="text-sm text-muted-foreground">{section.caption}</p>}
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          </div>
        )}

        {videoSections.length > 0 && (
          <div id="video" className="scroll-mt-20 space-y-6 print:hidden">
            {videoSections.map((section, idx) => (
              <Card key={idx}>
                <CardHeader><CardTitle className="flex items-center gap-2"><span className="w-2 h-2 rounded-full bg-primary" />{section.caption || `Simulation ${videoSections.length > 1 ? `(${idx + 1})` : ''}`}</CardTitle></CardHeader>
                <CardContent>
                  <video src={section.file_url!} controls controlsList="nodownload" playsInline className="w-full rounded-lg">
                    Your browser does not support video playback.
                  </video>
                </CardContent>
              </Card>
            ))}
          </div>
        )}

        {audioSections.length > 0 && (
          <div id="audio" className="scroll-mt-20 space-y-6 print:hidden">
            {audioSections.map((section, idx) => {
              const transcript: string | undefined = section.data_json?.transcription;
              // Legacy data wrote the full transcript into caption — collapse to
               // a generic label so we never render the transcript twice.
              const captionLooksLikeTranscript = !!transcript && !!section.caption && section.caption.trim() === transcript.trim();
              const title = (!section.caption || captionLooksLikeTranscript)
                ? `Audio Notes ${audioSections.length > 1 ? `(${idx + 1})` : ''}`
                : section.caption;
              return (
                <Card key={idx}>
                  <CardHeader><CardTitle className="flex items-center gap-2"><span className="w-2 h-2 rounded-full bg-primary" />{title}</CardTitle></CardHeader>
                  <CardContent className="space-y-3">
                    {section.file_url && <audio src={section.file_url} controls controlsList="nodownload" className="w-full">Your browser does not support audio playback.</audio>}
                    {transcript && <div className="p-3 bg-muted/50 rounded-lg text-sm whitespace-pre-wrap">{transcript}</div>}
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}

        {tableSections.length > 0 && (
          <div id="tables" className="scroll-mt-20 space-y-6">
            {tableSections.map((section, idx) => (
              <Card key={idx} className="print:shadow-none print:border">
                <CardHeader><CardTitle className="flex items-center gap-2"><span className="w-2 h-2 rounded-full bg-primary" />{section.caption || `Table ${idx + 1}`}</CardTitle></CardHeader>
                <CardContent>
                  <TableSectionView data={section.data_json} />
                </CardContent>
              </Card>
            ))}
          </div>
        )}

        {remarks.length > 0 && (
          <div id="remarks" className="scroll-mt-20">
            <Card className="print:shadow-none print:border">
              <CardHeader><CardTitle>Remarks</CardTitle></CardHeader>
              <CardContent className="space-y-3">
                {remarks.map((r, i) => (
                  <div key={i} className="flex items-start gap-3 text-sm">
                    <span className="text-xs text-muted-foreground shrink-0 mt-0.5">{formatDateTime(r.created_at)}</span>
                    <RichTextView html={r.remark_text} className="text-sm" />
                  </div>
                ))}
              </CardContent>
            </Card>
          </div>
        )}

        <div className="text-center text-xs text-muted-foreground pt-8 border-t border-border/50 print:pt-4">
          Generated with Snapon Braces • {format(new Date(), 'yyyy')}
        </div>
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
