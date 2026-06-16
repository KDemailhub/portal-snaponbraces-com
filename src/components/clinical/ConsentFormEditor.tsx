import { useState, useEffect } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { CheckCircle, Printer, FileText, Plus, Stethoscope, X } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { format } from 'date-fns';
import { sanitizeHtml } from '@/lib/sanitize';
import { usePresetsLive } from '@/hooks/usePresetsLive';

interface ConsentFormEditorProps {
  patientId: string;
  patientName: string;
  doctorName: string;
  patientAge: string;
}

export default function ConsentFormEditor({ patientId, patientName, doctorName, patientAge }: ConsentFormEditorProps) {
  const [templates, setTemplates] = useState<any[]>([]);
  const [consents, setConsents] = useState<any[]>([]);
  const [planOptions, setPlanOptions] = useState<any[]>([]);
  const [findings, setFindings] = useState<any[]>([]);
  const [selectedTemplate, setSelectedTemplate] = useState('');
  const [selectedPlanOption, setSelectedPlanOption] = useState('');
  const [selectedFindingIds, setSelectedFindingIds] = useState<string[]>([]);
  const [editingConsent, setEditingConsent] = useState<string | null>(null);
  const [editableHtml, setEditableHtml] = useState('');
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const consentTick = usePresetsLive('consent_templates');

  useEffect(() => {
    loadData();
  }, [patientId, consentTick]);

  const loadData = async () => {
    setLoading(true);
    try {
      const [templatesRes, consentsRes, plansRes, findingsRes] = await Promise.all([
        supabase.from('consent_templates').select('*').eq('is_active', true).order('name'),
        supabase.from('patient_consents').select('*').eq('patient_id', patientId).order('created_at', { ascending: false }),
        supabase.from('treatment_plan_options').select('*').eq('patient_id', patientId).eq('status', 'finalized'),
        supabase.from('clinical_findings').select('id, finding_description, icd10_codes, tooth_numbers, severity, status')
          .eq('patient_id', patientId).eq('is_deleted', false).order('created_at', { ascending: false }),
      ]);

      setTemplates(templatesRes.data || []);
      setPlanOptions(plansRes.data || []);
      setFindings(findingsRes.data || []);

      // Enrich consents with template names via separate lookup
      const consentData = consentsRes.data || [];
      if (consentData.length > 0) {
        const templateIds = [...new Set(consentData.map(c => c.template_id).filter(Boolean))];
        const { data: templateNames } = await supabase.from('consent_templates').select('id, name, category').in('id', templateIds);
        const tMap: Record<string, { name: string; category: string }> = {};
        (templateNames || []).forEach(t => { tMap[t.id] = { name: t.name, category: t.category }; });
        setConsents(consentData.map(c => ({ ...c, template_name: tMap[c.template_id]?.name || 'Consent Form', template_category: tMap[c.template_id]?.category || '' })));
      } else {
        setConsents([]);
      }
    } catch (err) {
      console.error('Failed to load consent data:', err);
      toast.error('Failed to load consent data');
    }
    setLoading(false);
  };

  const generateConsent = async () => {
    if (!selectedTemplate) return;
    const template = templates.find(t => t.id === selectedTemplate);
    if (!template) return;

    setGenerating(true);

    // Get procedure info from selected plan option
    let procedureText = '';
    let toothText = '';
    let planName = '';
    const linkedOptionId = selectedPlanOption && selectedPlanOption !== 'none' ? selectedPlanOption : null;

    if (linkedOptionId) {
      const opt = planOptions.find(p => p.id === linkedOptionId);
      if (opt) {
        planName = opt.option_name || '';
        const procs = (opt.procedures as any[]) || [];
        procedureText = procs.map((p: any) => p.procedure_name).join(', ');
        toothText = procs.flatMap((p: any) => p.tooth_numbers || []).join(', ');
      }
    }

    // Compose finding-derived placeholders from any explicitly picked findings.
    // Falls back to active/open findings if none picked, so {{finding_keywords}}
    // and {{icd10_codes}} never render literally on the consent.
    const sourceFindings = selectedFindingIds.length
      ? findings.filter(f => selectedFindingIds.includes(f.id))
      : findings.filter(f => f.status === 'active' || f.status === 'open');
    const findingKeywords = sourceFindings
      .map(f => (f.finding_description || '').trim())
      .filter(Boolean)
      .join('; ');
    const icd10Codes = sourceFindings
      .flatMap(f => (Array.isArray(f.icd10_codes) ? f.icd10_codes : []))
      .map((c: any) => typeof c === 'string' ? c : (c?.code || ''))
      .filter(Boolean)
      .join(', ');

    const now = new Date();
    const html = template.body_html
      .replace(/\{\{patient_name\}\}/g, patientName)
      .replace(/\{\{doctor_name\}\}/g, doctorName || 'Dr.')
      .replace(/\{\{date\}\}/g, format(now, 'dd/MM/yyyy'))
      .replace(/\{\{patient_age\}\}/g, patientAge || '')
      .replace(/\{\{tooth_numbers\}\}/g, toothText)
      .replace(/\{\{procedures?\}\}/g, procedureText)
      .replace(/\{\{treatment_plan\}\}/g, planName)
      .replace(/\{\{finding_keywords\}\}/g, findingKeywords || '—')
      .replace(/\{\{icd10_codes\}\}/g, icd10Codes || '—');

    const { data, error } = await supabase.from('patient_consents').insert({
      patient_id: patientId,
      template_id: selectedTemplate,
      generated_html: html,
      editable_html: html,
      treatment_option_id: linkedOptionId,
      finding_ids: selectedFindingIds,
      status: 'draft',
    }).select().single();

    if (error) {
      console.error('Consent generation error:', error);
      toast.error(`Failed to generate consent: ${error.message}`);
    } else if (data) {
      const enriched = {
        ...data,
        template_name: template.name,
        template_category: template.category,
      };
      setConsents(prev => [enriched, ...prev]);
      setSelectedTemplate('');
      setSelectedPlanOption('');
      setSelectedFindingIds([]);
      toast.success('Consent form generated');
    }
    setGenerating(false);
  };

  const startEditing = (consent: any) => {
    setEditingConsent(consent.id);
    setEditableHtml(consent.editable_html || consent.generated_html || '');
  };

  const saveEditable = async (consentId: string) => {
    const { error } = await supabase.from('patient_consents').update({ editable_html: editableHtml, generated_html: editableHtml }).eq('id', consentId);
    if (error) { toast.error('Failed to save'); return; }
    setConsents(prev => prev.map(c => c.id === consentId ? { ...c, editable_html: editableHtml, generated_html: editableHtml } : c));
    setEditingConsent(null);
    toast.success('Consent form updated');
  };

  const markSigned = async (consentId: string) => {
    const { error } = await supabase.from('patient_consents').update({ status: 'signed', signed_at: new Date().toISOString() }).eq('id', consentId);
    if (error) { toast.error('Failed to sign'); return; }
    setConsents(prev => prev.map(c => c.id === consentId ? { ...c, status: 'signed', signed_at: new Date().toISOString() } : c));
    toast.success('Consent marked as signed');
  };

  const printConsent = (html: string) => {
    const w = window.open('', '_blank');
    if (w) {
      w.document.write(`<html><head><title>Consent Form</title><style>body{font-family:Arial,sans-serif;padding:40px;max-width:800px;margin:0 auto}h2{margin-bottom:16px}p{margin:8px 0;line-height:1.6}</style></head><body>${html}</body></html>`);
      w.document.close();
      w.print();
    }
  };

  if (loading) return <div className="text-sm text-muted-foreground animate-pulse p-4">Loading consents...</div>;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-bold">Consent Forms</h2>
      </div>

      <Card>
        <CardContent className="pt-4 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <Select value={selectedTemplate} onValueChange={setSelectedTemplate}>
              <SelectTrigger className="text-xs"><SelectValue placeholder="Select template..." /></SelectTrigger>
              <SelectContent>
                {templates.length === 0 ? (
                  <div className="px-2 py-3 text-xs text-muted-foreground">
                    No active templates. Add one in Settings → Consent Forms.
                  </div>
                ) : templates.map(t => (
                  <SelectItem key={t.id} value={t.id}>{t.name} ({t.category})</SelectItem>
                ))}
              </SelectContent>
            </Select>
            {planOptions.length > 0 && (
              <Select value={selectedPlanOption} onValueChange={setSelectedPlanOption}>
                <SelectTrigger className="text-xs"><SelectValue placeholder="Link treatment plan (optional)..." /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">No linked plan</SelectItem>
                  {planOptions.map(p => <SelectItem key={p.id} value={p.id}>{p.option_name}</SelectItem>)}
                </SelectContent>
              </Select>
            )}
            <Button size="sm" onClick={generateConsent} disabled={!selectedTemplate || generating} className="gap-1">
              <Plus className="w-3 h-3" /> {generating ? 'Generating...' : 'Generate'}
            </Button>
          </div>

          {/* Optional: pick specific findings to inject into {{finding_keywords}} & {{icd10_codes}} */}
          {findings.length > 0 && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <p className="text-[10px] text-muted-foreground flex items-center gap-1">
                  <Stethoscope className="w-3 h-3" /> Link findings (optional — defaults to active findings)
                </p>
                {selectedFindingIds.length > 0 && (
                  <Button size="sm" variant="ghost" className="h-5 text-[9px] px-1" onClick={() => setSelectedFindingIds([])}>
                    Clear ({selectedFindingIds.length})
                  </Button>
                )}
              </div>
              <Popover>
                <PopoverTrigger asChild>
                  <Button variant="outline" size="sm" className="h-7 text-[10px] w-full justify-start">
                    {selectedFindingIds.length === 0
                      ? 'Pick findings to reference…'
                      : `${selectedFindingIds.length} finding${selectedFindingIds.length > 1 ? 's' : ''} selected`}
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-[420px] p-2 max-h-72 overflow-y-auto" align="start">
                  {findings.map(f => {
                    const checked = selectedFindingIds.includes(f.id);
                    const codes = (Array.isArray(f.icd10_codes) ? f.icd10_codes : [])
                      .map((c: any) => typeof c === 'string' ? c : c?.code).filter(Boolean).join(', ');
                    return (
                      <label key={f.id} className="flex items-start gap-2 p-1.5 hover:bg-muted/50 rounded cursor-pointer text-[11px]">
                        <input
                          type="checkbox"
                          className="mt-0.5"
                          checked={checked}
                          onChange={(e) => {
                            setSelectedFindingIds(prev => e.target.checked
                              ? [...prev, f.id]
                              : prev.filter(id => id !== f.id));
                          }}
                        />
                        <div className="flex-1 min-w-0">
                          <p className="font-medium truncate">{f.finding_description || '(no description)'}</p>
                          <div className="flex gap-1 flex-wrap mt-0.5">
                            {(f.tooth_numbers || []).slice(0, 6).map((t: string) => (
                              <Badge key={t} variant="outline" className="text-[8px] h-4">🦷 {t}</Badge>
                            ))}
                            {codes && <Badge variant="secondary" className="text-[8px] h-4">{codes}</Badge>}
                            <Badge variant="outline" className="text-[8px] h-4">{f.severity || 'moderate'}</Badge>
                          </div>
                        </div>
                      </label>
                    );
                  })}
                </PopoverContent>
              </Popover>
              {selectedFindingIds.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {findings.filter(f => selectedFindingIds.includes(f.id)).map(f => (
                    <Badge key={f.id} variant="secondary" className="text-[9px] gap-1">
                      {(f.finding_description || '').slice(0, 30) || 'Finding'}
                      <button onClick={() => setSelectedFindingIds(prev => prev.filter(id => id !== f.id))} className="ml-0.5 opacity-70 hover:opacity-100">
                        <X className="w-2.5 h-2.5" />
                      </button>
                    </Badge>
                  ))}
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {consents.length === 0 ? (
        <Card><CardContent className="p-8 text-center text-sm text-muted-foreground">No consent forms generated yet.</CardContent></Card>
      ) : (
        <div className="space-y-3">
          {consents.map(c => (
            <Card key={c.id}>
              <CardContent className="p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="font-medium text-sm flex items-center gap-2">
                      <FileText className="w-4 h-4 text-primary" />
                      {c.template_name || 'Consent Form'}
                    </p>
                    <div className="flex items-center gap-2 mt-1">
                      <span className="text-xs text-muted-foreground">{format(new Date(c.created_at), 'dd/MM/yyyy HH:mm')}</span>
                      <Badge variant={c.status === 'signed' ? 'default' : 'secondary'} className="text-[10px]">{c.status}</Badge>
                      {c.treatment_option_id && <Badge variant="outline" className="text-[9px]">📋 Linked Plan</Badge>}
                    </div>
                  </div>
                  <div className="flex gap-1">
                    {c.status === 'draft' && editingConsent !== c.id && (
                      <>
                        <Button size="sm" variant="outline" className="text-xs h-7" onClick={() => startEditing(c)}>Edit</Button>
                        <Button size="sm" variant="outline" className="text-xs h-7 gap-1" onClick={() => markSigned(c.id)}>
                          <CheckCircle className="w-3 h-3" /> Sign
                        </Button>
                      </>
                    )}
                    {c.generated_html && (
                      <Button size="sm" variant="ghost" className="text-xs h-7 gap-1" onClick={() => printConsent(c.generated_html)}>
                        <Printer className="w-3 h-3" /> Print
                      </Button>
                    )}
                  </div>
                </div>

                {editingConsent === c.id ? (
                  <div className="space-y-2">
                    <Textarea className="text-xs font-mono" rows={10} value={editableHtml} onChange={e => setEditableHtml(e.target.value)} />
                    <div className="flex gap-2">
                      <Button size="sm" className="text-xs h-7" onClick={() => saveEditable(c.id)}>Save Changes</Button>
                      <Button size="sm" variant="ghost" className="text-xs h-7" onClick={() => setEditingConsent(null)}>Cancel</Button>
                    </div>
                    {editableHtml && (
                      <div>
                        <p className="text-xs font-medium mb-1">Preview</p>
                        <div className="prose prose-sm max-w-none border rounded p-3 bg-white text-black" dangerouslySetInnerHTML={{ __html: sanitizeHtml(editableHtml) }} />
                      </div>
                    )}
                  </div>
                ) : c.status === 'signed' && c.generated_html ? (
                  <div className="prose prose-sm max-w-none border rounded p-3 bg-muted/30 max-h-40 overflow-y-auto text-xs" dangerouslySetInnerHTML={{ __html: sanitizeHtml(c.generated_html) }} />
                ) : null}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
