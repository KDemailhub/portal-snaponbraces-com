import { useState, useEffect } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { Label } from '@/components/ui/label';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { ArrowLeft, Save } from 'lucide-react';
import { toast } from 'sonner';

const JOB_TYPES = ['aligner', 'retainer', 'splint', 'model', 'other'];
const ARCH_OPTIONS = ['upper', 'lower', 'both'];
const PRIORITIES = ['normal', 'rush', 'urgent'];
const MATERIALS = ['PET-G', 'Zendura', 'Essix ACE', 'Duran', 'Biolon', 'Other'];

export default function ProductionJobEntry() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const isEdit = !!id && id !== 'new';

  const [form, setForm] = useState({
    job_type: 'aligner',
    arch: 'both',
    stage_count: 14,
    material: '',
    priority: 'normal',
    expected_ship_date: '',
    notes: '',
    case_request_id: '',
    display_id: '',
  });
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(isEdit);

  const [patientName, setPatientName] = useState('');
  const [caseDisplayId, setCaseDisplayId] = useState('');

  useEffect(() => {
    if (!isEdit) return;
    supabase.from('production_jobs').select('*, patients(patient_name), case_requests(display_id, patient_name)').eq('id', id).single().then(({ data }) => {
      if (data) {
        setForm({
          job_type: data.job_type,
          arch: data.arch,
          stage_count: data.stage_count,
          material: data.material || '',
          priority: data.priority,
          expected_ship_date: data.expected_ship_date || '',
          notes: data.notes || '',
          case_request_id: data.case_request_id || '',
          display_id: data.display_id || '',
        });
        setPatientName((data as any).patients?.patient_name || (data as any).case_requests?.patient_name || '');
        setCaseDisplayId((data as any).case_requests?.display_id || '');
      }
      setLoading(false);
    });
  }, [id, isEdit]);

  const handleSave = async () => {
    setSaving(true);
    const payload = {
      job_type: form.job_type,
      arch: form.arch,
      stage_count: form.stage_count,
      material: form.material || null,
      priority: form.priority,
      expected_ship_date: form.expected_ship_date || null,
      notes: form.notes || null,
      display_id: form.display_id || null,
      case_request_id: form.case_request_id || null,
      status: 'in_progress' as const,
      current_stage: 'scan_received',
      created_by: user?.id,
      updated_at: new Date().toISOString(),
    };

    if (isEdit) {
      const { error } = await supabase.from('production_jobs').update(payload).eq('id', id);
      if (error) { toast.error('Failed to update'); } else { toast.success('Job updated'); navigate('/production'); }
    } else {
      const { error } = await supabase.from('production_jobs').insert(payload);
      if (error) { toast.error('Failed to create: ' + error.message); } else { toast.success('Job created'); navigate('/production'); }
    }
    setSaving(false);
  };

  if (loading) {
    return <div className="p-6 flex items-center justify-center"><div className="animate-pulse text-muted-foreground">Loading...</div></div>;
  }

  return (
    <div className="p-4 md:p-6 max-w-2xl mx-auto space-y-6">
      <div className="flex items-center gap-2 flex-wrap">
        <Button variant="ghost" size="icon" onClick={() => navigate('/production')}>
          <ArrowLeft className="h-4 w-4" />
        </Button>
        <h1 className="text-xl font-bold">{isEdit ? 'Edit Production Job' : 'New Production Job'}</h1>
      </div>

      {/* Relational context badges */}
      {isEdit && (patientName || caseDisplayId) && (
        <div className="flex gap-2 flex-wrap">
          {patientName && (
            <Badge variant="outline" className="text-xs cursor-pointer hover:bg-accent" onClick={() => {
              const pid = form.case_request_id;
              if (pid) navigate(`/work-order/${pid}`);
            }}>
              👤 {patientName}
            </Badge>
          )}
          {caseDisplayId && (
            <Badge variant="outline" className="text-xs cursor-pointer hover:bg-accent" onClick={() => navigate(`/work-order/${form.case_request_id}`)}>
              📋 {caseDisplayId}
            </Badge>
          )}
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Job Details</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <Label>Job ID / Label</Label>
              <Input className="mt-1" placeholder="e.g. JOB-001" value={form.display_id} onChange={e => setForm(p => ({ ...p, display_id: e.target.value }))} />
            </div>
            <div>
              <Label>Job Type</Label>
              <Select value={form.job_type} onValueChange={v => setForm(p => ({ ...p, job_type: v }))}>
                <SelectTrigger className="mt-1"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {JOB_TYPES.map(t => <SelectItem key={t} value={t} className="capitalize">{t}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-4">
            <div>
              <Label>Arch</Label>
              <Select value={form.arch} onValueChange={v => setForm(p => ({ ...p, arch: v }))}>
                <SelectTrigger className="mt-1"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {ARCH_OPTIONS.map(a => <SelectItem key={a} value={a} className="capitalize">{a}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>Stages</Label>
              <Input type="number" className="mt-1" min={1} max={99} value={form.stage_count} onChange={e => setForm(p => ({ ...p, stage_count: parseInt(e.target.value) || 1 }))} />
            </div>
            <div>
              <Label>Priority</Label>
              <Select value={form.priority} onValueChange={v => setForm(p => ({ ...p, priority: v }))}>
                <SelectTrigger className="mt-1"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {PRIORITIES.map(p => <SelectItem key={p} value={p} className="capitalize">{p}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <Label>Material</Label>
              <Select value={form.material} onValueChange={v => setForm(p => ({ ...p, material: v }))}>
                <SelectTrigger className="mt-1"><SelectValue placeholder="Select material" /></SelectTrigger>
                <SelectContent>
                  {MATERIALS.map(m => <SelectItem key={m} value={m}>{m}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>Expected Ship Date</Label>
              <Input type="date" className="mt-1" value={form.expected_ship_date} onChange={e => setForm(p => ({ ...p, expected_ship_date: e.target.value }))} />
            </div>
          </div>

          <div>
            <Label>Notes</Label>
            <Textarea className="mt-1" rows={3} value={form.notes} onChange={e => setForm(p => ({ ...p, notes: e.target.value }))} placeholder="Special instructions, requirements..." />
          </div>

          <Button className="w-full" onClick={handleSave} disabled={saving}>
            <Save className="h-4 w-4 mr-2" /> {isEdit ? 'Update Job' : 'Create Job'}
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
