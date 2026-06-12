/**
 * StartVisitDialog — lightweight clinical encounter capture.
 *
 * Lets a clinician log a visit (ICD-10 purpose chips + note + procedures)
 * without first building a treatment plan. Procedures are recorded as
 * `procedure_records` linked to the new `visits` row; optionally forwards
 * the unbilled total as a DRAFT invoice into reception's queue.
 */
import { useEffect, useState } from 'react';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Checkbox } from '@/components/ui/checkbox';
import { Trash2, Plus, Stethoscope } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { useEffectiveUser } from '@/hooks/useEffectiveUser';
import ICD10Picker from '@/components/ICD10Picker';
import { listPresets, type PresetRow } from '@/lib/preset-catalog';
import { useNavigate } from 'react-router-dom';

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  patientId: string;
  patientName?: string;
  onSaved?: () => void;
}

interface VisitProcedure {
  preset_id: string | null;
  procedure_name: string;
  procedure_code: string | null;
  qty: number;
  fee: number;
}

const emptyProc: VisitProcedure = { preset_id: null, procedure_name: '', procedure_code: null, qty: 1, fee: 0 };

export default function StartVisitDialog({ open, onOpenChange, patientId, patientName, onSaved }: Props) {
  const { user } = useAuth();
  const { effectiveUserId } = useEffectiveUser();
  const navigate = useNavigate();
  const [icd10, setIcd10] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const [procedures, setProcedures] = useState<VisitProcedure[]>([{ ...emptyProc }]);
  const [forwardToReception, setForwardToReception] = useState(true);
  const [saving, setSaving] = useState(false);
  const [presets, setPresets] = useState<PresetRow[]>([]);

  useEffect(() => {
    if (!open) return;
    setIcd10([]); setNote(''); setProcedures([{ ...emptyProc }]); setForwardToReception(true);
    listPresets({ module: 'clinical', activeOnly: true })
      .then(rows => setPresets(rows.filter(r => r.type === 'procedure' || r.type === 'fee' || r.type === 'item')))
      .catch(() => setPresets([]));
  }, [open]);

  const updateProc = (i: number, patch: Partial<VisitProcedure>) =>
    setProcedures(prev => prev.map((p, idx) => idx === i ? { ...p, ...patch } : p));

  const addRow = () => setProcedures(prev => [...prev, { ...emptyProc }]);
  const removeRow = (i: number) => setProcedures(prev => prev.filter((_, idx) => idx !== i));

  const pickPreset = (i: number, presetId: string) => {
    const p = presets.find(x => x.id === presetId);
    if (!p) return;
    updateProc(i, {
      preset_id: p.id,
      procedure_name: p.name,
      procedure_code: (p as any).code || null,
      fee: Number((p as any).unit_price || 0),
    });
  };

  const validRows = procedures.filter(p => p.procedure_name.trim().length > 0);
  const total = validRows.reduce((s, p) => s + (p.fee * p.qty), 0);

  const submit = async () => {
    if (!user) return;
    if (validRows.length === 0) { toast.error('Add at least one procedure'); return; }
    setSaving(true);
    const providerId = effectiveUserId || user.id;
    try {
      // 1. Create visit row
      const { data: visit, error: vErr } = await supabase
        .from('visits' as any)
        .insert({
          patient_id: patientId,
          provider_id: providerId,
          purpose_icd10: icd10.map(c => ({ code: c })) as any,
          note: note || null,
          status: 'completed',
          created_by: user.id,
        } as any)
        .select()
        .single();
      if (vErr) throw vErr;
      const visitId = (visit as any).id;

      // 2. Create procedure_records (status=completed, billing_status=unbilled)
      const now = new Date().toISOString();
      const procRows = validRows.flatMap(p => Array.from({ length: Math.max(1, p.qty) }).map(() => ({
        patient_id: patientId,
        visit_id: visitId,
        procedure_name: p.procedure_name,
        procedure_code: p.procedure_code,
        preset_id: p.preset_id,
        fee: p.fee,
        provider_id: providerId,
        completed_by: providerId,
        completed_at: now,
        start_time: now,
        end_time: now,
        status: 'completed',
        billing_status: 'unbilled',
        notes: note || null,
      })));
      const { data: insertedProcs, error: pErr } = await supabase
        .from('procedure_records')
        .insert(procRows as any)
        .select('id');
      if (pErr) throw pErr;

      toast.success(`Visit logged — ${validRows.length} procedure${validRows.length !== 1 ? 's' : ''}`);

      // 3. Optionally forward to reception
      if (forwardToReception && total > 0) {
        const procIds = (insertedProcs || []).map((r: any) => r.id).join(',');
        const prefill = validRows.map(p => `${p.procedure_name}:${p.fee}::${p.preset_id || ''}`).join(',');
        onOpenChange(false);
        onSaved?.();
        navigate(`/billing/new?patientId=${patientId}&patientName=${encodeURIComponent(patientName || '')}&prefill=${encodeURIComponent(prefill)}&procedureIds=${encodeURIComponent(procIds)}&awaitingReception=1`);
        return;
      }

      onOpenChange(false);
      onSaved?.();
    } catch (e: any) {
      console.error('Start visit failed', e);
      toast.error(e.message || 'Failed to save visit');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Stethoscope className="w-4 h-4 text-primary" /> Start Visit</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1">
            <Label className="text-xs">Purpose (ICD-10 codes, optional)</Label>
            <ICD10Picker selectedCodes={icd10} onCodesChange={setIcd10} />
          </div>

          <div className="space-y-1">
            <Label className="text-xs">Visit Note</Label>
            <Textarea rows={2} className="text-sm text-foreground bg-background" value={note} onChange={e => setNote(e.target.value)} placeholder="What was done in this visit?" />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label className="text-xs">Procedures</Label>
              <Button size="sm" variant="ghost" className="h-7 text-xs gap-1" onClick={addRow}><Plus className="w-3 h-3" /> Add row</Button>
            </div>
            <div className="space-y-2">
              {procedures.map((p, i) => (
                <div key={i} className="grid grid-cols-12 gap-2 items-center border rounded p-2">
                  <div className="col-span-5">
                    <Select value={p.preset_id || ''} onValueChange={v => pickPreset(i, v)}>
                      <SelectTrigger className="h-8 text-xs">
                        <SelectValue placeholder="Pick procedure preset…" />
                      </SelectTrigger>
                      <SelectContent>
                        {presets.map(pr => (
                          <SelectItem key={pr.id} value={pr.id}>
                            {pr.name}{(pr as any).unit_price ? ` ($${(pr as any).unit_price})` : ''}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {!p.preset_id && (
                      <Input className="h-7 text-xs text-foreground bg-background mt-1" placeholder="Or type procedure name" value={p.procedure_name} onChange={e => updateProc(i, { procedure_name: e.target.value })} />
                    )}
                  </div>
                  <Input type="number" min={1} className="col-span-2 h-8 text-xs text-foreground bg-background text-center" placeholder="Qty" value={p.qty || ''} onChange={e => updateProc(i, { qty: parseInt(e.target.value) || 1 })} />
                  <Input type="number" step="0.01" className="col-span-2 h-8 text-xs text-foreground bg-background text-right" placeholder="Fee" value={p.fee || ''} onChange={e => updateProc(i, { fee: parseFloat(e.target.value) || 0 })} />
                  <div className="col-span-2 text-right text-xs text-foreground font-medium">${(p.fee * p.qty).toLocaleString()}</div>
                  <Button size="icon" variant="ghost" className="col-span-1 h-7 w-7 text-destructive" onClick={() => removeRow(i)} disabled={procedures.length === 1}>
                    <Trash2 className="w-3 h-3" />
                  </Button>
                </div>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between border-t pt-3">
            <label className="flex items-center gap-2 text-xs cursor-pointer">
              <Checkbox checked={forwardToReception} onCheckedChange={v => setForwardToReception(!!v)} />
              Forward to reception as draft invoice
            </label>
            <div className="text-sm font-semibold">
              Total: <span className="text-foreground">${total.toLocaleString()}</span>
            </div>
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" size="sm" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button size="sm" onClick={submit} disabled={saving || validRows.length === 0}>
            {saving ? 'Saving…' : forwardToReception ? 'Save & Send to Reception' : 'Save Visit'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}