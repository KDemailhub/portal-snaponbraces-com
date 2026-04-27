import { useState, useEffect } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Printer, Save, FileCheck, FileText } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { format } from 'date-fns';
import { sanitizeHtml } from '@/lib/sanitize';

interface ConsentFormPrintProps {
  patientId: string;
  patientName: string;
  patientAge?: number | null;
  doctorName?: string | null;
}

interface ConsentTemplate {
  id: string;
  name: string;
  category: string;
  body_html: string;
  is_active: boolean;
}

interface PatientConsent {
  id: string;
  template_id: string;
  generated_html: string | null;
  status: string;
  signed_at: string | null;
  witness_name: string | null;
  created_at: string;
}

export default function ConsentFormPrint({ patientId, patientName, patientAge, doctorName }: ConsentFormPrintProps) {
  const [templates, setTemplates] = useState<ConsentTemplate[]>([]);
  const [consents, setConsents] = useState<PatientConsent[]>([]);
  const [selectedTemplate, setSelectedTemplate] = useState('');
  const [toothNumbers, setToothNumbers] = useState('');
  const [procedureName, setProcedureName] = useState('');
  const [witnessName, setWitnessName] = useState('');
  const [generatedHtml, setGeneratedHtml] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    supabase.from('consent_templates').select('*').eq('is_active', true).order('name').then(({ data }) => setTemplates(data || []));
    loadConsents();
  }, [patientId]);

  const loadConsents = async () => {
    const { data } = await supabase.from('patient_consents').select('*').eq('patient_id', patientId).order('created_at', { ascending: false });
    setConsents(data || []);
  };

  const generateConsent = () => {
    const tpl = templates.find(t => t.id === selectedTemplate);
    if (!tpl) return;
    let html = tpl.body_html
      .replace(/\{\{patient_name\}\}/g, patientName)
      .replace(/\{\{patient_age\}\}/g, patientAge?.toString() || 'N/A')
      .replace(/\{\{doctor_name\}\}/g, doctorName || 'N/A')
      .replace(/\{\{date\}\}/g, format(new Date(), 'dd/MM/yyyy'))
      .replace(/\{\{tooth_numbers\}\}/g, toothNumbers || 'N/A')
      .replace(/\{\{procedure\}\}/g, procedureName || 'N/A');
    setGeneratedHtml(html);
  };

  const saveConsent = async (status: 'draft' | 'signed') => {
    setSaving(true);
    const { error } = await supabase.from('patient_consents').insert({
      patient_id: patientId,
      template_id: selectedTemplate,
      generated_html: generatedHtml,
      status,
      signed_at: status === 'signed' ? new Date().toISOString() : null,
      witness_name: witnessName || null,
    });
    if (error) toast.error('Failed to save consent');
    else { toast.success(`Consent ${status === 'signed' ? 'signed' : 'saved as draft'}`); loadConsents(); setGeneratedHtml(''); }
    setSaving(false);
  };

  const printConsent = () => {
    const w = window.open('', '_blank');
    if (!w) return;
    w.document.write(`<!DOCTYPE html><html><head><title>Consent Form</title><style>body{font-family:Arial,sans-serif;padding:40px;max-width:800px;margin:0 auto;line-height:1.6}h2{margin-bottom:16px}@media print{button{display:none}}</style></head><body>${generatedHtml}<br/><p>Witness: ${witnessName || '___________________'}</p></body></html>`);
    w.document.close();
    w.print();
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm flex items-center gap-2">
            <FileText className="w-4 h-4 text-primary" /> Generate Consent Form
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-xs">Template</Label>
              <Select value={selectedTemplate} onValueChange={setSelectedTemplate}>
                <SelectTrigger className="h-8 text-xs"><SelectValue placeholder="Select template" /></SelectTrigger>
                <SelectContent>
                  {templates.map(t => (
                    <SelectItem key={t.id} value={t.id}>
                      <span className="text-xs">{t.name}</span>
                      <Badge variant="outline" className="ml-2 text-[9px]">{t.category}</Badge>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Procedure</Label>
              <Input className="h-8 text-xs" value={procedureName} onChange={e => setProcedureName(e.target.value)} placeholder="e.g. Extraction" />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Tooth Numbers</Label>
              <Input className="h-8 text-xs" value={toothNumbers} onChange={e => setToothNumbers(e.target.value)} placeholder="e.g. 18, 28" />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Witness Name</Label>
              <Input className="h-8 text-xs" value={witnessName} onChange={e => setWitnessName(e.target.value)} />
            </div>
          </div>
          <Button size="sm" onClick={generateConsent} disabled={!selectedTemplate}>Generate</Button>
        </CardContent>
      </Card>

      {generatedHtml && (
        <Card>
          <CardContent className="pt-4">
            <div className="prose prose-sm max-w-none border rounded p-4 bg-white text-black" dangerouslySetInnerHTML={{ __html: sanitizeHtml(generatedHtml) }} />
            <div className="flex gap-2 mt-4">
              <Button size="sm" variant="outline" onClick={printConsent}><Printer className="w-3 h-3 mr-1" /> Print</Button>
              <Button size="sm" variant="outline" onClick={() => saveConsent('draft')} disabled={saving}><Save className="w-3 h-3 mr-1" /> Save Draft</Button>
              <Button size="sm" onClick={() => saveConsent('signed')} disabled={saving}><FileCheck className="w-3 h-3 mr-1" /> Mark Signed</Button>
            </div>
          </CardContent>
        </Card>
      )}

      {consents.length > 0 && (
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm">Previous Consents</CardTitle></CardHeader>
          <CardContent>
            <div className="space-y-2">
              {consents.map(c => {
                const tpl = templates.find(t => t.id === c.template_id);
                return (
                  <div key={c.id} className="flex items-center justify-between p-2 border rounded text-xs">
                    <div>
                      <p className="font-medium">{tpl?.name || 'Unknown'}</p>
                      <p className="text-muted-foreground">{format(new Date(c.created_at), 'dd/MM/yyyy HH:mm')}</p>
                    </div>
                    <Badge variant={c.status === 'signed' ? 'default' : 'secondary'}>{c.status}</Badge>
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
