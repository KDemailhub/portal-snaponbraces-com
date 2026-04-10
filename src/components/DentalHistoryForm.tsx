import { useState, useEffect } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { Save, Plus, X, Stethoscope } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';

interface DentalHistoryFormProps {
  patientId: string;
  readOnly?: boolean;
}

export default function DentalHistoryForm({ patientId, readOnly }: DentalHistoryFormProps) {
  const [data, setData] = useState<any>({
    patient_id: patientId,
    chief_complaint: '', last_dental_visit: '', oral_hygiene: 'fair',
    brushing_frequency: '', previous_treatments: [], periodontal_status: '',
    tmj_assessment: '', occlusion_class: '', radiograph_findings: '',
    habits: [], notes: '',
  });
  const [saving, setSaving] = useState(false);
  const [newHabit, setNewHabit] = useState('');

  useEffect(() => { loadHistory(); }, [patientId]);

  const loadHistory = async () => {
    const { data: row } = await supabase.from('dental_history').select('*').eq('patient_id', patientId).maybeSingle();
    if (row) setData({ ...row, habits: row.habits || [], previous_treatments: row.previous_treatments || [] });
  };

  const save = async () => {
    setSaving(true);
    const payload = { ...data, updated_at: new Date().toISOString() };
    delete payload.id; delete payload.created_at;
    const { error } = data.id
      ? await supabase.from('dental_history').update(payload).eq('id', data.id)
      : await supabase.from('dental_history').insert(payload);
    if (error) toast.error('Failed to save'); else { toast.success('Dental history saved'); loadHistory(); }
    setSaving(false);
  };

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-sm flex items-center gap-2">
          <Stethoscope className="w-4 h-4 text-primary" /> Dental History
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-1">
          <Label className="text-xs">Chief Complaint</Label>
          <Textarea className="text-xs" rows={2} value={data.chief_complaint || ''} disabled={readOnly}
            onChange={e => setData((p: any) => ({ ...p, chief_complaint: e.target.value }))} placeholder="Patient's primary concern..." />
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          <div className="space-y-1">
            <Label className="text-xs">Last Dental Visit</Label>
            <Input type="date" className="h-8 text-xs" value={data.last_dental_visit || ''} disabled={readOnly}
              onChange={e => setData((p: any) => ({ ...p, last_dental_visit: e.target.value }))} />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Oral Hygiene</Label>
            <Select value={data.oral_hygiene || 'fair'} onValueChange={v => setData((p: any) => ({ ...p, oral_hygiene: v }))} disabled={readOnly}>
              <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="good">Good</SelectItem>
                <SelectItem value="fair">Fair</SelectItem>
                <SelectItem value="poor">Poor</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Brushing Frequency</Label>
            <Select value={data.brushing_frequency || ''} onValueChange={v => setData((p: any) => ({ ...p, brushing_frequency: v }))} disabled={readOnly}>
              <SelectTrigger className="h-8 text-xs"><SelectValue placeholder="Select" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="once_daily">Once daily</SelectItem>
                <SelectItem value="twice_daily">Twice daily</SelectItem>
                <SelectItem value="irregular">Irregular</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1">
            <Label className="text-xs">Periodontal Status</Label>
            <Select value={data.periodontal_status || ''} onValueChange={v => setData((p: any) => ({ ...p, periodontal_status: v }))} disabled={readOnly}>
              <SelectTrigger className="h-8 text-xs"><SelectValue placeholder="Select" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="healthy">Healthy</SelectItem>
                <SelectItem value="gingivitis">Gingivitis</SelectItem>
                <SelectItem value="mild_periodontitis">Mild Periodontitis</SelectItem>
                <SelectItem value="moderate_periodontitis">Moderate Periodontitis</SelectItem>
                <SelectItem value="severe_periodontitis">Severe Periodontitis</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Occlusion Class</Label>
            <Select value={data.occlusion_class || ''} onValueChange={v => setData((p: any) => ({ ...p, occlusion_class: v }))} disabled={readOnly}>
              <SelectTrigger className="h-8 text-xs"><SelectValue placeholder="Select" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="class_i">Class I</SelectItem>
                <SelectItem value="class_ii_div1">Class II Div 1</SelectItem>
                <SelectItem value="class_ii_div2">Class II Div 2</SelectItem>
                <SelectItem value="class_iii">Class III</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="space-y-1">
          <Label className="text-xs">TMJ Assessment</Label>
          <Textarea className="text-xs" rows={2} value={data.tmj_assessment || ''} disabled={readOnly}
            onChange={e => setData((p: any) => ({ ...p, tmj_assessment: e.target.value }))} placeholder="TMJ findings..." />
        </div>

        <div className="space-y-1">
          <Label className="text-xs">Radiograph Findings</Label>
          <Textarea className="text-xs" rows={2} value={data.radiograph_findings || ''} disabled={readOnly}
            onChange={e => setData((p: any) => ({ ...p, radiograph_findings: e.target.value }))} placeholder="X-ray findings..." />
        </div>

        <div className="space-y-2">
          <Label className="text-xs">Habits</Label>
          <div className="flex flex-wrap gap-1">
            {(data.habits || []).map((h: string, i: number) => (
              <Badge key={i} variant="secondary" className="gap-1 text-xs">
                {h} {!readOnly && <button onClick={() => setData((p: any) => ({ ...p, habits: p.habits.filter((_: any, idx: number) => idx !== i) }))}><X className="w-3 h-3" /></button>}
              </Badge>
            ))}
          </div>
          {!readOnly && (
            <div className="flex gap-1">
              <Input className="h-8 text-xs" value={newHabit} onChange={e => setNewHabit(e.target.value)} placeholder="e.g. Bruxism, Thumb sucking..."
                onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); if (newHabit.trim()) { setData((p: any) => ({ ...p, habits: [...p.habits, newHabit.trim()] })); setNewHabit(''); } } }} />
              <Button size="icon" variant="outline" className="h-8 w-8" onClick={() => { if (newHabit.trim()) { setData((p: any) => ({ ...p, habits: [...p.habits, newHabit.trim()] })); setNewHabit(''); } }}>
                <Plus className="w-3 h-3" />
              </Button>
            </div>
          )}
        </div>

        <div className="space-y-1">
          <Label className="text-xs">Notes</Label>
          <Textarea className="text-xs" rows={2} value={data.notes || ''} disabled={readOnly}
            onChange={e => setData((p: any) => ({ ...p, notes: e.target.value }))} />
        </div>

        {!readOnly && (
          <Button size="sm" onClick={save} disabled={saving}>
            <Save className="w-3 h-3 mr-1" /> {saving ? 'Saving...' : 'Save Dental History'}
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
