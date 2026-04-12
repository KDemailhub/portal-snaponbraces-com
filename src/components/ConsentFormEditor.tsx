import { useState, useEffect } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { CheckCircle, Printer, FileText, Plus } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { format } from 'date-fns';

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
  const [selectedTemplate, setSelectedTemplate] = useState('');
  const [selectedPlanOption, setSelectedPlanOption] = useState('');
  const [editingConsent, setEditingConsent] = useState<string | null>(null);
  const [editableHtml, setEditableHtml] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.all([
      supabase.from('consent_templates').select('*').eq('is_active', true).order('name'),
      supabase.from('patient_consents').select('*, consent_templates(name, category)').eq('patient_id', patientId).order('created_at', { ascending: false }),
      supabase.from('treatment_plan_options').select('*').eq('patient_id', patientId).eq('status', 'finalized'),
    ]).then(([{ data: tData }, { data: cData }, { data: pData }]) => {
      setTemplates(tData || []);
      setConsents(cData || []);
      setPlanOptions(pData || []);
      setLoading(false);
    });
  }, [patientId]);

  const generateConsent = async () => {
    if (!selectedTemplate) return;
    const template = templates.find(t => t.id === selectedTemplate);
    if (!template) return;

    // Get procedure info from selected plan option
    let procedureText = '';
    let toothText = '';
    if (selectedPlanOption) {
      const opt = planOptions.find(p => p.id === selectedPlanOption);
      if (opt) {
        const procs = (opt.procedures as any[]) || [];
        procedureText = procs.map(p => p.procedure_name).join(', ');
        toothText = procs.flatMap(p => p.tooth_numbers || []).join(', ');
      }
    }

    const now = new Date();
    const html = template.body_html
      .replace(/\{\{patient_name\}\}/g, patientName)
      .replace(/\{\{doctor_name\}\}/g, doctorName || 'Dr.')
      .replace(/\{\{date\}\}/g, format(now, 'dd/MM/yyyy'))
      .replace(/\{\{patient_age\}\}/g, patientAge || '')
      .replace(/\{\{tooth_numbers\}\}/g, toothText)
      .replace(/\{\{procedures?\}\}/g, procedureText)
      .replace(/\{\{treatment_plan\}\}/g, selectedPlanOption ? (planOptions.find(p => p.id === selectedPlanOption)?.option_name || '') : '');

    const { data, error } = await supabase.from('patient_consents').insert({
      patient_id: patientId,
      template_id: selectedTemplate,
      generated_html: html,
      editable_html: html,
      treatment_option_id: selectedPlanOption || null,
      status: 'draft',
    }).select('*, consent_templates(name, category)').single();

    if (!error && data) {
      setConsents(prev => [data, ...prev]);
      setSelectedTemplate('');
      setSelectedPlanOption('');
      toast.success('Consent form generated');
    }
  };

  const startEditing = (consent: any) => {
    setEditingConsent(consent.id);
    setEditableHtml(consent.editable_html || consent.generated_html || '');
  };

  const saveEditable = async (consentId: string) => {
    await supabase.from('patient_consents').update({ editable_html: editableHtml, generated_html: editableHtml }).eq('id', consentId);
    setConsents(prev => prev.map(c => c.id === consentId ? { ...c, editable_html: editableHtml, generated_html: editableHtml } : c));
    setEditingConsent(null);
    toast.success('Consent form updated');
  };

  const markSigned = async (consentId: string) => {
    await supabase.from('patient_consents').update({ status: 'signed', signed_at: new Date().toISOString() }).eq('id', consentId);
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
                {templates.map(t => <SelectItem key={t.id} value={t.id}>{t.name} ({t.category})</SelectItem>)}
              </SelectContent>
            </Select>
            {planOptions.length > 0 && (
              <Select value={selectedPlanOption} onValueChange={setSelectedPlanOption}>
                <SelectTrigger className="text-xs"><SelectValue placeholder="Link treatment plan (optional)..." /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__">No linked plan</SelectItem>
                  {planOptions.map(p => <SelectItem key={p.id} value={p.id}>{p.option_name}</SelectItem>)}
                </SelectContent>
              </Select>
            )}
            <Button size="sm" onClick={generateConsent} disabled={!selectedTemplate} className="gap-1">
              <Plus className="w-3 h-3" /> Generate
            </Button>
          </div>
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
                      {c.consent_templates?.name || 'Consent Form'}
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
                        <div className="prose prose-sm max-w-none border rounded p-3 bg-white text-black" dangerouslySetInnerHTML={{ __html: editableHtml }} />
                      </div>
                    )}
                  </div>
                ) : c.status === 'signed' && c.generated_html ? (
                  <div className="prose prose-sm max-w-none border rounded p-3 bg-muted/30 max-h-40 overflow-y-auto text-xs" dangerouslySetInnerHTML={{ __html: c.generated_html }} />
                ) : null}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
