import BackButton from '@/components/BackButton';
import { useState, useEffect } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Plus, Play, CheckCircle, Search, Stethoscope, ArrowLeft } from 'lucide-react';
import { useNavigate } from '@/lib/router-compat';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { toast } from 'sonner';
import { format } from 'date-fns';
import ICD10Picker from '@/components/ICD10Picker';
import ProcedureStopwatch from '@/components/clinical/ProcedureStopwatch';
import { ReadFailure } from '@/components/ui/read-failure';
import { readErrorMessage } from '@/lib/read-error';
import { LoadMoreBar } from '@/components/ui/load-more';
import { ensurePerformer } from '@/lib/performer';



const PROCEDURE_STATUSES = ['planned', 'in_progress', 'completed'];
const STATUS_COLORS: Record<string, string> = {
  planned: 'bg-info/10 text-info',
  in_progress: 'bg-warning/10 text-warning',
  completed: 'bg-success/10 text-success',
};

interface ProcedureExecutionProps {
  patientId?: string;
}

export default function ProcedureExecution({ patientId }: ProcedureExecutionProps) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [procedures, setProcedures] = useState<any[]>([]);
  const [patients, setPatients] = useState<{id: string; patient_name: string}[]>([]);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [readError, setReadError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [filterStatus, setFilterStatus] = useState('all');
  const [limit, setLimit] = useState(300);



  // Form
  const [formPatientId, setFormPatientId] = useState(patientId || '');
  const [formName, setFormName] = useState('');
  const [formCode, setFormCode] = useState('');
  const [formTeeth, setFormTeeth] = useState('');
  const [formSurface, setFormSurface] = useState('');
  const [formAnesthesia, setFormAnesthesia] = useState('');
  const [formFee, setFormFee] = useState('');
  const [formNotes, setFormNotes] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => { loadData(); }, [patientId, limit]);

  const loadData = async () => {
    setReadError(null);
    let query = supabase.from('procedure_records').select('*').order('created_at', { ascending: false }).limit(limit);
    if (patientId) query = query.eq('patient_id', patientId);
    const { data, error } = await query;
    // A refused/failed procedure read must never look like "no procedures".
    if (error) { setReadError(readErrorMessage(error)); return; }
    setProcedures(data || []);

    const { data: pts } = await supabase.from('patients').select('id, patient_name').order('patient_name').limit(500);
    setPatients(pts || []);
  };


  const createProcedure = async () => {
    if (!user || !formName || !formPatientId) return;
    setSaving(true);
    const { createProcedureRecord } = await import('@/services/clinical');
    const res = await createProcedureRecord({
      patient_id: formPatientId,
      procedure_name: formName,
      procedure_code: formCode || null,
      tooth_numbers: formTeeth ? formTeeth.split(',').map(t => t.trim()) : [],
      surface: formSurface || null,
      anesthesia_type: formAnesthesia || null,
      fee: formFee ? parseFloat(formFee) : 0,
      notes: formNotes || null,
      provider_id: user.id,
      status: 'planned',
    });
    if (!res.saved) toast.error('Failed to create procedure');
    else { toast.success('Procedure created'); setDialogOpen(false); loadData(); }
    setSaving(false);
  };

  const updateStatus = async (id: string, status: string) => {
    const updates: any = { status };
    if (status === 'in_progress') updates.start_time = new Date().toISOString();
    if (status === 'completed') updates.end_time = new Date().toISOString();
    const proc = procedures.find(p => p.id === id);
    if (status === 'completed') {
      const performer = await ensurePerformer(user?.id ?? '', (proc as any)?.performed_by_entity_id, proc?.procedure_name);
      if (!performer) { toast.error('Pick who performed it to complete the procedure.'); return; }
      updates.performed_by_entity_id = performer;
    }
    const { updateProcedureStatus } = await import('@/services/clinical');
    const res = await updateProcedureStatus(id, updates, { patientId: (proc as any)?.patient_id ?? null });
    if (!res.saved) {
      toast.error(res.error?.includes('performer') ? 'A performer must be attributed before completing this procedure.' : 'Could not update procedure');
      return;
    }
    loadData();
  };

  const getPatientName = (id: string) => patients.find(p => p.id === id)?.patient_name || 'Unknown';

  const filtered = procedures.filter(p => {
    if (filterStatus !== 'all' && p.status !== filterStatus) return false;
    if (search && !p.procedure_name.toLowerCase().includes(search.toLowerCase()) && !getPatientName(p.patient_id).toLowerCase().includes(search.toLowerCase())) return false;
    return true;
  });

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <BackButton fallback="/" />
          <div>
            <h1 className="text-xl font-bold flex items-center gap-2"><Stethoscope className="w-5 h-5 text-primary" /> Procedures</h1>
            <p className="text-sm text-muted-foreground">{filtered.length} procedure{filtered.length !== 1 ? 's' : ''}</p>
          </div>
        </div>
        <Button size="sm" onClick={() => setDialogOpen(true)} className="gap-1"><Plus className="w-3 h-3" /> New</Button>
      </div>

      <div className="flex gap-2">
        <div className="relative flex-1">
          <Search className="absolute left-2 top-2 h-3.5 w-3.5 text-muted-foreground" />
          <Input className="pl-8 h-8 text-xs" placeholder="Search..." value={search} onChange={e => setSearch(e.target.value)} />
        </div>
        <Select value={filterStatus} onValueChange={setFilterStatus}>
          <SelectTrigger className="w-32 h-8 text-xs"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Status</SelectItem>
            {PROCEDURE_STATUSES.map(s => <SelectItem key={s} value={s} className="capitalize">{s.replace('_', ' ')}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>

      <div className="space-y-2">
        {filtered.map(proc => (
          <Card key={proc.id}>
            <CardContent className="p-3">
              <div className="flex items-center justify-between">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium">{proc.procedure_name}</span>
                    {proc.procedure_code && <Badge variant="outline" className="text-[9px] font-mono">{proc.procedure_code}</Badge>}
                    <Badge className={`text-[9px] ${STATUS_COLORS[proc.status] || ''}`}>{proc.status}</Badge>
                    {proc.status === 'in_progress' && <ProcedureStopwatch startTime={proc.start_time} />}
                  </div>
                  {!patientId && <p className="text-xs text-muted-foreground">{getPatientName(proc.patient_id)}</p>}
                  <div className="flex items-center gap-2 mt-1 text-[10px] text-muted-foreground">
                    {proc.tooth_numbers?.length > 0 && <span>Teeth: {proc.tooth_numbers.join(', ')}</span>}
                    {proc.surface && <span>Surface: {proc.surface}</span>}
                    {proc.fee > 0 && <span className="font-medium">${proc.fee}</span>}
                  </div>
                </div>
                <div className="flex gap-1">
                  {proc.status === 'planned' && (
                    <Button size="sm" variant="outline" className="h-7 text-xs gap-1" onClick={() => updateStatus(proc.id, 'in_progress')}>
                      <Play className="w-3 h-3" /> Start
                    </Button>
                  )}
                  {proc.status === 'in_progress' && (
                    <Button size="sm" className="h-7 text-xs gap-1" onClick={() => updateStatus(proc.id, 'completed')}>
                      <CheckCircle className="w-3 h-3" /> Complete
                    </Button>
                  )}
                </div>
              </div>
            </CardContent>
          </Card>
        ))}
        {readError ? (
          <ReadFailure what="procedures" detail={readError} onRetry={loadData} />
        ) : filtered.length === 0 ? (
          <Card className="p-8 text-center"><p className="text-muted-foreground text-sm">No procedures found</p></Card>
        ) : null}
        {!readError && <LoadMoreBar loaded={procedures.length} limit={limit} onMore={() => setLimit(l => l + 300)} label="procedures" />}


      </div>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>New Procedure</DialogTitle></DialogHeader>
          <div className="space-y-3">
            {!patientId && (
              <div className="space-y-1">
                <Label className="text-xs">Patient</Label>
                <SearchableSelect
                  value={formPatientId}
                  onValueChange={setFormPatientId}
                  className="h-8 text-xs"
                  placeholder="Select project"
                  searchPlaceholder="Search projects…"
                  options={patients.map(p => ({ value: p.id, label: p.patient_name }))}
                />
              </div>
            )}
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <Label className="text-xs">Procedure Name</Label>
                <Input className="h-8 text-xs" value={formName} onChange={e => setFormName(e.target.value)} placeholder="e.g. Extraction" />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Code</Label>
                <Input className="h-8 text-xs" value={formCode} onChange={e => setFormCode(e.target.value)} placeholder="CDT code" />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <Label className="text-xs">Tooth Numbers</Label>
                <Input className="h-8 text-xs" value={formTeeth} onChange={e => setFormTeeth(e.target.value)} placeholder="18, 28" />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Surface</Label>
                <Input className="h-8 text-xs" value={formSurface} onChange={e => setFormSurface(e.target.value)} placeholder="MOD" />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <Label className="text-xs">Anesthesia</Label>
                <Input className="h-8 text-xs" value={formAnesthesia} onChange={e => setFormAnesthesia(e.target.value)} placeholder="Local" />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Fee</Label>
                <Input type="number" className="h-8 text-xs" value={formFee} onChange={e => setFormFee(e.target.value)} />
              </div>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Notes</Label>
              <Textarea className="text-xs" rows={2} value={formNotes} onChange={e => setFormNotes(e.target.value)} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" size="sm" onClick={() => setDialogOpen(false)}>Cancel</Button>
            <Button size="sm" onClick={createProcedure} disabled={saving || !formName}>{saving ? 'Creating...' : 'Create'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
