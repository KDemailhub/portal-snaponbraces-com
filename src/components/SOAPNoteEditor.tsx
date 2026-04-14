import { useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Save, Mic, Sparkles, Loader2 } from 'lucide-react';
import ICD10Picker from './ICD10Picker';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { useAuth } from '@/hooks/useAuth';
import { useEffectiveUser } from '@/hooks/useEffectiveUser';

interface SOAPNoteEditorProps {
  patientId: string;
  appointmentId?: string;
  existingNote?: any;
  onSaved?: () => void;
  readOnly?: boolean;
}

export default function SOAPNoteEditor({ patientId, appointmentId, existingNote, onSaved, readOnly }: SOAPNoteEditorProps) {
  const { user } = useAuth();
  const { effectiveUserId } = useEffectiveUser();
  const [subjective, setSubjective] = useState(existingNote?.subjective || '');
  const [objective, setObjective] = useState(existingNote?.objective || '');
  const [assessment, setAssessment] = useState(existingNote?.assessment || '');
  const [planText, setPlanText] = useState(existingNote?.plan_text || '');
  const [icd10Codes, setIcd10Codes] = useState<string[]>(existingNote?.icd10_codes || []);
  const [vitals, setVitals] = useState<any>(existingNote?.vitals || {});
  const [saving, setSaving] = useState(false);
  const [aiLoading, setAiLoading] = useState(false);

  const save = async () => {
    if (!user) return;
    setSaving(true);
    const providerId = effectiveUserId || user.id;
    const payload = {
      patient_id: patientId,
      provider_id: providerId,
      appointment_id: appointmentId || null,
      note_type: 'soap',
      subjective, objective, assessment, plan_text: planText,
      icd10_codes: icd10Codes,
      vitals,
      updated_at: new Date().toISOString(),
    };
    const { error } = existingNote?.id
      ? await supabase.from('clinical_notes').update(payload).eq('id', existingNote.id)
      : await supabase.from('clinical_notes').insert(payload);
    if (error) toast.error('Failed to save note');
    else { toast.success('Clinical note saved'); onSaved?.(); }
    setSaving(false);
  };

  const aiAnalyze = async () => {
    if (!subjective && !objective) { toast.error('Add subjective or objective findings first'); return; }
    setAiLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke('ai-clinical-notes', {
        body: { subjective, objective, assessment, plan_text: planText },
      });
      if (error) throw error;
      if (data?.assessment) setAssessment(data.assessment);
      if (data?.plan_text) setPlanText(data.plan_text);
      if (data?.icd10_codes?.length) setIcd10Codes(prev => [...new Set([...prev, ...data.icd10_codes])]);
      toast.success('AI analysis applied');
    } catch {
      toast.error('AI analysis failed');
    }
    setAiLoading(false);
  };

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between">
          <CardTitle className="text-sm">SOAP Note</CardTitle>
          {!readOnly && (
            <Button size="sm" variant="outline" onClick={aiAnalyze} disabled={aiLoading} className="gap-1 text-xs">
              {aiLoading ? <Loader2 className="w-3 h-3 animate-spin" /> : <Sparkles className="w-3 h-3" />}
              AI Analyze
            </Button>
          )}
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* Vitals */}
        <div>
          <Label className="text-xs font-medium mb-1 block">Vitals</Label>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <div className="space-y-1">
              <Label className="text-[10px] text-muted-foreground">BP (mmHg)</Label>
              <Input className="h-7 text-xs" placeholder="120/80" value={vitals.bp || ''} disabled={readOnly}
                onChange={e => setVitals((v: any) => ({ ...v, bp: e.target.value }))} />
            </div>
            <div className="space-y-1">
              <Label className="text-[10px] text-muted-foreground">Pulse</Label>
              <Input className="h-7 text-xs" placeholder="72" value={vitals.pulse || ''} disabled={readOnly}
                onChange={e => setVitals((v: any) => ({ ...v, pulse: e.target.value }))} />
            </div>
            <div className="space-y-1">
              <Label className="text-[10px] text-muted-foreground">Temp (°F)</Label>
              <Input className="h-7 text-xs" placeholder="98.6" value={vitals.temp || ''} disabled={readOnly}
                onChange={e => setVitals((v: any) => ({ ...v, temp: e.target.value }))} />
            </div>
            <div className="space-y-1">
              <Label className="text-[10px] text-muted-foreground">SpO2 (%)</Label>
              <Input className="h-7 text-xs" placeholder="98" value={vitals.spo2 || ''} disabled={readOnly}
                onChange={e => setVitals((v: any) => ({ ...v, spo2: e.target.value }))} />
            </div>
          </div>
        </div>

        <div className="space-y-1">
          <Label className="text-xs font-medium">S — Subjective</Label>
          <Textarea className="text-xs" rows={3} value={subjective} disabled={readOnly}
            onChange={e => setSubjective(e.target.value)} placeholder="Patient's complaints, history of present illness..." />
        </div>
        <div className="space-y-1">
          <Label className="text-xs font-medium">O — Objective</Label>
          <Textarea className="text-xs" rows={3} value={objective} disabled={readOnly}
            onChange={e => setObjective(e.target.value)} placeholder="Clinical findings, examination results..." />
        </div>
        <div className="space-y-1">
          <Label className="text-xs font-medium">A — Assessment</Label>
          <Textarea className="text-xs" rows={3} value={assessment} disabled={readOnly}
            onChange={e => setAssessment(e.target.value)} placeholder="Diagnosis, clinical impression..." />
        </div>
        <div className="space-y-1">
          <Label className="text-xs font-medium">P — Plan</Label>
          <Textarea className="text-xs" rows={3} value={planText} disabled={readOnly}
            onChange={e => setPlanText(e.target.value)} placeholder="Treatment plan, medications, follow-up..." />
        </div>

        <div className="space-y-1">
          <Label className="text-xs font-medium">ICD-10 Codes</Label>
          <ICD10Picker selectedCodes={icd10Codes} onCodesChange={setIcd10Codes} readOnly={readOnly} />
        </div>

        {!readOnly && (
          <div className="flex gap-2">
            <Button size="sm" onClick={save} disabled={saving}>
              <Save className="w-3 h-3 mr-1" /> {saving ? 'Saving...' : 'Save Note'}
            </Button>
            {(assessment || icd10Codes.length > 0) && (
              <Button size="sm" variant="outline" onClick={async () => {
                if (!user) return;
                const providerId = effectiveUserId || user.id;
                const { error } = await supabase.from('clinical_findings').insert({
                  patient_id: patientId,
                  provider_id: providerId,
                  finding_description: assessment || null,
                  icd10_codes: icd10Codes,
                  severity: 'moderate',
                  status: 'active',
                  created_by: providerId,
                });
                if (error) toast.error('Failed to save finding');
                else toast.success('Finding saved from SOAP note');
              }}>
                <Sparkles className="w-3 h-3 mr-1" /> Save as Finding
              </Button>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
