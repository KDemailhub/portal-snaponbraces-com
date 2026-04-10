import { useState, useEffect } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { Save, Plus, X, HeartPulse } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';

interface MedicalHistoryFormProps {
  patientId: string;
  readOnly?: boolean;
}

interface MedicalHistory {
  id?: string;
  patient_id: string;
  allergies: string[];
  medications: string[];
  conditions: string[];
  blood_group: string;
  bp_systolic: number | null;
  bp_diastolic: number | null;
  diabetes_status: string;
  pregnancy_status: string;
  smoking: string;
  alcohol: string;
  previous_surgeries: string;
  emergency_contact_name: string;
  emergency_contact_phone: string;
  notes: string;
}

const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];

export default function MedicalHistoryForm({ patientId, readOnly }: MedicalHistoryFormProps) {
  const [data, setData] = useState<MedicalHistory>({
    patient_id: patientId,
    allergies: [], medications: [], conditions: [],
    blood_group: '', bp_systolic: null, bp_diastolic: null,
    diabetes_status: 'none', pregnancy_status: 'not_applicable',
    smoking: 'no', alcohol: 'no',
    previous_surgeries: '', emergency_contact_name: '', emergency_contact_phone: '', notes: '',
  });
  const [saving, setSaving] = useState(false);
  const [newAllergy, setNewAllergy] = useState('');
  const [newMed, setNewMed] = useState('');
  const [newCondition, setNewCondition] = useState('');

  useEffect(() => {
    loadHistory();
  }, [patientId]);

  const loadHistory = async () => {
    const { data: row } = await supabase.from('medical_history').select('*').eq('patient_id', patientId).maybeSingle();
    if (row) {
      setData({
        ...row,
        allergies: row.allergies || [],
        medications: row.medications || [],
        conditions: row.conditions || [],
        blood_group: row.blood_group || '',
        bp_systolic: row.bp_systolic,
        bp_diastolic: row.bp_diastolic,
        diabetes_status: row.diabetes_status || 'none',
        pregnancy_status: row.pregnancy_status || 'not_applicable',
        smoking: row.smoking || 'no',
        alcohol: row.alcohol || 'no',
        previous_surgeries: row.previous_surgeries || '',
        emergency_contact_name: row.emergency_contact_name || '',
        emergency_contact_phone: row.emergency_contact_phone || '',
        notes: row.notes || '',
      });
    }
  };

  const save = async () => {
    setSaving(true);
    const payload = {
      patient_id: patientId,
      allergies: data.allergies,
      medications: data.medications,
      conditions: data.conditions,
      blood_group: data.blood_group || null,
      bp_systolic: data.bp_systolic,
      bp_diastolic: data.bp_diastolic,
      diabetes_status: data.diabetes_status,
      pregnancy_status: data.pregnancy_status,
      smoking: data.smoking,
      alcohol: data.alcohol,
      previous_surgeries: data.previous_surgeries || null,
      emergency_contact_name: data.emergency_contact_name || null,
      emergency_contact_phone: data.emergency_contact_phone || null,
      notes: data.notes || null,
      updated_at: new Date().toISOString(),
    };

    const { error } = data.id
      ? await supabase.from('medical_history').update(payload).eq('id', data.id)
      : await supabase.from('medical_history').insert(payload);

    if (error) toast.error('Failed to save medical history');
    else { toast.success('Medical history saved'); loadHistory(); }
    setSaving(false);
  };

  const addItem = (field: 'allergies' | 'medications' | 'conditions', value: string, setter: (v: string) => void) => {
    if (!value.trim()) return;
    setData(prev => ({ ...prev, [field]: [...prev[field], value.trim()] }));
    setter('');
  };

  const removeItem = (field: 'allergies' | 'medications' | 'conditions', index: number) => {
    setData(prev => ({ ...prev, [field]: prev[field].filter((_, i) => i !== index) }));
  };

  const renderChipInput = (label: string, field: 'allergies' | 'medications' | 'conditions', value: string, setter: (v: string) => void) => (
    <div className="space-y-2">
      <Label className="text-xs font-medium">{label}</Label>
      <div className="flex flex-wrap gap-1 mb-1">
        {data[field].map((item, i) => (
          <Badge key={i} variant="secondary" className="gap-1 text-xs">
            {item}
            {!readOnly && <button onClick={() => removeItem(field, i)}><X className="w-3 h-3" /></button>}
          </Badge>
        ))}
      </div>
      {!readOnly && (
        <div className="flex gap-1">
          <Input className="h-8 text-xs" value={value} onChange={e => setter(e.target.value)}
            placeholder={`Add ${label.toLowerCase()}...`}
            onKeyDown={e => e.key === 'Enter' && (e.preventDefault(), addItem(field, value, setter))} />
          <Button size="icon" variant="outline" className="h-8 w-8" onClick={() => addItem(field, value, setter)}>
            <Plus className="w-3 h-3" />
          </Button>
        </div>
      )}
    </div>
  );

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-sm flex items-center gap-2">
          <HeartPulse className="w-4 h-4 text-primary" /> Medical History
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {renderChipInput('Allergies', 'allergies', newAllergy, setNewAllergy)}
        {renderChipInput('Current Medications', 'medications', newMed, setNewMed)}
        {renderChipInput('Medical Conditions', 'conditions', newCondition, setNewCondition)}

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="space-y-1">
            <Label className="text-xs">Blood Group</Label>
            <Select value={data.blood_group} onValueChange={v => setData(p => ({ ...p, blood_group: v }))} disabled={readOnly}>
              <SelectTrigger className="h-8 text-xs"><SelectValue placeholder="Select" /></SelectTrigger>
              <SelectContent>{BLOOD_GROUPS.map(bg => <SelectItem key={bg} value={bg}>{bg}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label className="text-xs">BP (mmHg)</Label>
            <div className="flex gap-1">
              <Input type="number" className="h-8 text-xs" placeholder="Sys" value={data.bp_systolic ?? ''} disabled={readOnly}
                onChange={e => setData(p => ({ ...p, bp_systolic: e.target.value ? parseInt(e.target.value) : null }))} />
              <span className="text-xs self-center">/</span>
              <Input type="number" className="h-8 text-xs" placeholder="Dia" value={data.bp_diastolic ?? ''} disabled={readOnly}
                onChange={e => setData(p => ({ ...p, bp_diastolic: e.target.value ? parseInt(e.target.value) : null }))} />
            </div>
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Diabetes</Label>
            <Select value={data.diabetes_status} onValueChange={v => setData(p => ({ ...p, diabetes_status: v }))} disabled={readOnly}>
              <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="none">None</SelectItem>
                <SelectItem value="type1">Type 1</SelectItem>
                <SelectItem value="type2">Type 2</SelectItem>
                <SelectItem value="prediabetic">Pre-diabetic</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Pregnancy</Label>
            <Select value={data.pregnancy_status} onValueChange={v => setData(p => ({ ...p, pregnancy_status: v }))} disabled={readOnly}>
              <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="not_applicable">N/A</SelectItem>
                <SelectItem value="yes">Yes</SelectItem>
                <SelectItem value="no">No</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1">
            <Label className="text-xs">Smoking</Label>
            <Select value={data.smoking} onValueChange={v => setData(p => ({ ...p, smoking: v }))} disabled={readOnly}>
              <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="no">No</SelectItem>
                <SelectItem value="yes">Yes</SelectItem>
                <SelectItem value="former">Former</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Alcohol</Label>
            <Select value={data.alcohol} onValueChange={v => setData(p => ({ ...p, alcohol: v }))} disabled={readOnly}>
              <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="no">No</SelectItem>
                <SelectItem value="occasional">Occasional</SelectItem>
                <SelectItem value="regular">Regular</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="space-y-1">
          <Label className="text-xs">Previous Surgeries</Label>
          <Textarea className="text-xs" rows={2} value={data.previous_surgeries} disabled={readOnly}
            onChange={e => setData(p => ({ ...p, previous_surgeries: e.target.value }))} placeholder="List any previous surgeries..." />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1">
            <Label className="text-xs">Emergency Contact Name</Label>
            <Input className="h-8 text-xs" value={data.emergency_contact_name} disabled={readOnly}
              onChange={e => setData(p => ({ ...p, emergency_contact_name: e.target.value }))} />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Emergency Contact Phone</Label>
            <Input className="h-8 text-xs" value={data.emergency_contact_phone} disabled={readOnly}
              onChange={e => setData(p => ({ ...p, emergency_contact_phone: e.target.value }))} />
          </div>
        </div>

        <div className="space-y-1">
          <Label className="text-xs">Notes</Label>
          <Textarea className="text-xs" rows={2} value={data.notes} disabled={readOnly}
            onChange={e => setData(p => ({ ...p, notes: e.target.value }))} />
        </div>

        {!readOnly && (
          <Button size="sm" onClick={save} disabled={saving}>
            <Save className="w-3 h-3 mr-1" /> {saving ? 'Saving...' : 'Save Medical History'}
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
