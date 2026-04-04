import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { supabase } from '@/integrations/supabase/client';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { format } from 'date-fns';
import { formatDate, formatDateTime } from '@/lib/utils';
import { Printer } from 'lucide-react';
import IPRQuadrantDiagram from '@/components/IPRQuadrantDiagram';
import ToothMovementChart from '@/components/ToothMovementChart';
import { IPRData, ToothMovementData } from '@/lib/csv-parser';
import ReportNav from '@/components/ReportNav';
import SnaponLogo from '@/components/SnaponLogo';
import FilePreviewModal, { PreviewFile } from '@/components/FilePreviewModal';
import { IPRData, ToothMovementData } from '@/lib/csv-parser';
import ReportNav from '@/components/ReportNav';
import SnaponLogo from '@/components/SnaponLogo';
import FilePreviewModal, { PreviewFile } from '@/components/FilePreviewModal';

interface PlanData { plan_name: string; plan_date: string | null; notes: string | null; }
interface SectionData { section_type: string; data_json: any; caption: string | null; file_url: string | null; sort_order: number; }
interface RemarkData { remark_text: string; created_at: string; user_id?: string; }

export default function ReportView() {
  const { token } = useParams();
  const [planData, setPlanData] = useState<PlanData | null>(null);
  const [sections, setSections] = useState<SectionData[]>([]);
  const [remarks, setRemarks] = useState<RemarkData[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [previewFile, setPreviewFile] = useState<PreviewFile | null>(null);

  useEffect(() => { if (token) loadReport(token); }, [token]);

  const loadReport = async (shareToken: string) => {
    try {
      const projectId = import.meta.env.VITE_SUPABASE_PROJECT_ID;
      const baseUrl = import.meta.env.VITE_SUPABASE_URL || `https://${projectId}.supabase.co`;
      const res = await fetch(`${baseUrl}/functions/v1/get-shared-report?token=${encodeURIComponent(shareToken)}&type=report`);
      
      if (res.ok) {
        const data = await res.json();
        if (data.error) { setError(data.error); setLoading(false); return; }
        setPlanData(data.plan);
        setSections(data.sections || []);
        setRemarks(data.remarks || []);
        setLoading(false);
        return;
      }
    } catch {
      // Fallback
    }

    // Fallback: direct Supabase query (authenticated users)
    const { data: plan, error: planErr } = await supabase.from('treatment_plans').select('*').eq('share_token', shareToken).eq('status', 'published').single();
    if (planErr || !plan) { setError('Report not found or not published.'); setLoading(false); return; }
    setPlanData(plan);
    const [{ data: sectionRows }, { data: remarkRows }] = await Promise.all([
      supabase.from('plan_sections').select('*').eq('plan_id', plan.id).order('sort_order'),
      supabase.from('plan_remarks').select('*').eq('plan_id', plan.id).order('created_at', { ascending: false }),
    ]);
    setSections(sectionRows || []);
    setRemarks(remarkRows || []);
    setLoading(false);
  };

  const feasibilitySections = sections.filter(s => s.section_type === 'feasibility');
  const iprSections = sections.filter(s => s.section_type === 'ipr');
  const movementSections = sections.filter(s => s.section_type === 'movement');
  const imageSections = sections.filter(s => s.section_type === 'image');
  const videoSections = sections.filter(s => s.section_type === 'video');
  const audioSections = sections.filter(s => s.section_type === 'audio');
  const modelSections = sections.filter(s => s.section_type === 'model_analysis');
  const cephSections = sections.filter(s => s.section_type === 'cephalometric');

  const navItems = [
    ...(feasibilitySections.length > 0 ? [{ id: 'feasibility', label: 'Feasibility' }] : []),
    ...(iprSections.length > 0 ? [{ id: 'ipr', label: 'IPR' }] : []),
    ...(movementSections.length > 0 ? [{ id: 'movement', label: 'Movement' }] : []),
    ...(modelSections.length > 0 ? [{ id: 'model', label: 'Model Analysis' }] : []),
    ...(cephSections.length > 0 ? [{ id: 'ceph', label: 'Cephalometric' }] : []),
    ...(imageSections.length > 0 ? [{ id: 'images', label: 'Images' }] : []),
    ...(videoSections.length > 0 ? [{ id: 'video', label: 'Video' }] : []),
    ...(audioSections.length > 0 ? [{ id: 'audio', label: 'Audio' }] : []),
    ...(remarks.length > 0 ? [{ id: 'remarks', label: 'Remarks' }] : []),
  ];

  if (loading) return <div className="min-h-screen flex items-center justify-center bg-background"><div className="animate-pulse text-muted-foreground">Loading report...</div></div>;
  if (error || !planData) return <div className="min-h-screen flex items-center justify-center bg-background"><Card className="max-w-md"><CardContent className="p-8 text-center"><p className="text-muted-foreground">{error || 'Report not found.'}</p></CardContent></Card></div>;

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
      <header className="dental-gradient text-primary-foreground py-8 print:py-4">
        <div className="container mx-auto px-4 max-w-4xl">
          <div className="flex items-center justify-between">
            <SnaponLogo size={36} className="mb-4 [&_span]:text-primary-foreground" />
            <Button variant="ghost" size="sm" className="text-primary-foreground/80 hover:text-primary-foreground print:hidden" onClick={() => window.print()}>
              <Printer className="w-4 h-4 mr-1" /> Export PDF
            </Button>
          </div>
          <h1 className="text-3xl font-bold">{planData.plan_name}</h1>
          <div className="flex items-center gap-3 mt-2 text-primary-foreground/80">
            {planData.plan_date && <span className="text-sm">{formatDate(planData.plan_date)}</span>}
          </div>
          {planData.notes && <p className="mt-3 text-sm text-primary-foreground/80">{planData.notes}</p>}
        </div>
      </header>

      {navItems.length > 1 && <ReportNav items={navItems} />}

      <main className="container mx-auto px-4 max-w-4xl py-8 space-y-8 print:py-4 print:space-y-4">
        {feasibilitySections.length > 0 && (
          <div id="feasibility" className="scroll-mt-20 space-y-6">
            {feasibilitySections.map((section, idx) => {
              const d = section.data_json;
              if (!d) return null;
              return (
                <Card key={idx} className="print:shadow-none print:border">
                  <CardHeader><CardTitle className="flex items-center gap-2"><span className="w-2 h-2 rounded-full bg-primary" />{section.caption || 'Feasibility Report'}</CardTitle></CardHeader>
                  <CardContent className="space-y-3">
                    <div className="flex flex-wrap gap-2">
                      {d.complexity && <Badge variant="secondary">{d.complexity}</Badge>}
                      {d.extractionType && <Badge variant="outline">{d.extractionType}</Badge>}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <Card className="p-3 space-y-1.5 bg-muted/30 shadow-none">
                        <p className="text-xs font-semibold text-muted-foreground uppercase">Upper Arch</p>
                        {d.upperAlignersCount && <div className="text-xs"><span className="text-muted-foreground">Stages:</span> <span className="font-medium">{d.upperAlignersCount}</span></div>}
                        {d.upperOvercorrectionStages && <div className="text-xs"><span className="text-muted-foreground">O/C Stages:</span> <span className="font-medium">{d.upperOvercorrectionStages}</span></div>}
                        {d.upperArch && <div className="text-xs"><span className="text-muted-foreground">Arch:</span> <span className="font-medium">{d.upperArch}</span></div>}
                        {d.iprUpper && <div className="text-xs"><span className="text-muted-foreground">IPR:</span> <span className="font-medium">{d.iprUpper}</span></div>}
                        {d.attachmentUpper && <div className="text-xs"><span className="text-muted-foreground">Attachments:</span> <span className="font-medium">{d.attachmentUpper}</span></div>}
                      </Card>
                      <Card className="p-3 space-y-1.5 bg-muted/30 shadow-none">
                        <p className="text-xs font-semibold text-muted-foreground uppercase">Lower Arch</p>
                        {d.lowerAlignersCount && <div className="text-xs"><span className="text-muted-foreground">Stages:</span> <span className="font-medium">{d.lowerAlignersCount}</span></div>}
                        {d.lowerOvercorrectionStages && <div className="text-xs"><span className="text-muted-foreground">O/C Stages:</span> <span className="font-medium">{d.lowerOvercorrectionStages}</span></div>}
                        {d.lowerArch && <div className="text-xs"><span className="text-muted-foreground">Arch:</span> <span className="font-medium">{d.lowerArch}</span></div>}
                        {d.iprLower && <div className="text-xs"><span className="text-muted-foreground">IPR:</span> <span className="font-medium">{d.iprLower}</span></div>}
                        {d.attachmentLower && <div className="text-xs"><span className="text-muted-foreground">Attachments:</span> <span className="font-medium">{d.attachmentLower}</span></div>}
                      </Card>
                    </div>
                    {d.notes && <div className="p-2 bg-muted/50 rounded text-sm text-muted-foreground">{d.notes}</div>}
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}

        {iprSections.length > 0 && (
          <div id="ipr" className="scroll-mt-20 space-y-6">
            {iprSections.map((section, idx) => (
              <Card key={idx} className="print:shadow-none print:border">
                <CardHeader><CardTitle className="flex items-center gap-2"><span className="w-2 h-2 rounded-full bg-primary" />{section.caption || `IPR ${iprSections.length > 1 ? `(${idx + 1})` : ''}`}</CardTitle></CardHeader>
                <CardContent><IPRQuadrantDiagram iprData={section.data_json as IPRData} /></CardContent>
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
            {modelSections.map((section, idx) => (
              <Card key={idx} className="print:shadow-none print:border">
                <CardHeader><CardTitle className="flex items-center gap-2"><span className="w-2 h-2 rounded-full bg-primary" />{section.caption || 'Model Analysis'}</CardTitle></CardHeader>
                <CardContent>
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
                </CardContent>
              </Card>
            ))}
          </div>
        )}

        {cephSections.length > 0 && (
          <div id="ceph" className="scroll-mt-20 space-y-6">
            {cephSections.map((section, idx) => (
              <Card key={idx} className="print:shadow-none print:border">
                <CardHeader><CardTitle className="flex items-center gap-2"><span className="w-2 h-2 rounded-full bg-primary" />{section.caption || 'Cephalometric Analysis'}</CardTitle></CardHeader>
                <CardContent className="space-y-4">
                  {section.data_json?.cephSvg && (
                    <div className="flex justify-center" dangerouslySetInnerHTML={{ __html: section.data_json.cephSvg }} />
                  )}
                  {['skeletal', 'dental', 'softTissue'].map(category => {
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
                        <img
                          src={section.file_url}
                          alt={section.caption || 'Illustration'}
                          className="w-full rounded-lg object-cover cursor-pointer hover:opacity-90 transition-opacity"
                          onClick={() => setPreviewFile({ name: section.caption || `Image ${idx + 1}`, url: section.file_url!, type: 'image/jpeg', size: 0 })}
                        />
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
            {audioSections.map((section, idx) => (
              <Card key={idx}>
                <CardHeader><CardTitle className="flex items-center gap-2"><span className="w-2 h-2 rounded-full bg-primary" />{section.caption || `Audio Notes ${audioSections.length > 1 ? `(${idx + 1})` : ''}`}</CardTitle></CardHeader>
                <CardContent className="space-y-3">
                  {section.file_url && <audio src={section.file_url} controls controlsList="nodownload" className="w-full">Your browser does not support audio playback.</audio>}
                  {section.data_json?.transcription && <div className="p-3 bg-muted/50 rounded-lg text-sm">{section.data_json.transcription}</div>}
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
                    <span className="text-xs text-muted-foreground shrink-0 mt-0.5">{format(new Date(r.created_at), 'MMM d, yyyy')}</span>
                    <p>{r.remark_text}</p>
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
      />
    </div>
  );
}
