/**
 * QuickProcedureDialog — express-lane single-procedure capture.
 *
 * Mirrors the walk-in flow from simpler chair-side apps:
 *   Appointment row → Quick procedure → pick code → teeth → Done → Send to Reception.
 *
 * Reuses the exact insert + invoice-prefill contract used by the rich
 * Clinical Workflow panel (ProcedureExecutionInline). No new tables, no
 * new RLS, no new event types.
 */
import { applyProjectPrices } from '@/lib/org-prices';
import { fetchAllRows } from '@/lib/fetch-all-rows';
import { useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { CheckCircle, Receipt, Loader2 } from 'lucide-react';
import { ensurePerformer } from '@/lib/performer';
import { toast } from 'sonner';
import { useNavigate } from '@/lib/router-compat';
import { supabase } from '@/integrations/supabase/client';
import { usePresetsLive } from '@/hooks/usePresetsLive';
import { useAuth } from '@/hooks/useAuth';
import { useEffectiveUser } from '@/hooks/useEffectiveUser';
import { usePermissions } from '@/hooks/usePermissions';
import { useRole } from '@/hooks/useRole';
import { canForwardToInvoicing } from '@/lib/billing-permissions';
import ProcedurePickerCombobox, { type ProcedurePresetOption } from './ProcedurePickerCombobox';
import { formatMoney } from '@/lib/money';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  patientId: string;
  patientName?: string;
  /** When present the procedure is recorded against this appointment (visit). */
  appointmentId?: string;
  /** Optional caller hook fired after a successful insert. */
  onSaved?: () => void;
}

export default function QuickProcedureDialog({ open, onOpenChange, patientId, patientName, appointmentId, onSaved }: Props) {
  const { user } = useAuth();
  const { effectiveUserId } = useEffectiveUser();
  const { role } = useRole();
  const { can } = usePermissions();
  const canExecute = can('clinical', 'edit', 'procedures') || can('clinical', 'edit') || can('clinical', 'create');
  const canForward = canForwardToInvoicing(role);
  const navigate = useNavigate();

  const [presets, setPresets] = useState<ProcedurePresetOption[]>([]);
  const [presetId, setPresetId] = useState('');
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [teeth, setTeeth] = useState('');
  const [qty, setQty] = useState(1);
  const [fee, setFee] = useState(0);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  const presetTick = usePresetsLive('presets');
  useEffect(() => {
    if (!open) return;
    if (presets.length > 0 && presetTick === 0) return;
    fetchAllRows<ProcedurePresetOption>((from, to) => supabase
      .from('presets')
      .select('id, name, code, unit_price, specialty_group')
      .in('type', ['procedure', 'fee', 'item'])
      .eq('active', true)
      .eq('is_deleted', false)
      .order('code', { ascending: true })
      .order('id', { ascending: true })
      .range(from, to) as any)
      .then(async (data) => setPresets(await applyProjectPrices(patientId, data)))
      .catch(() => toast.error('Could not load the procedure list'));
  }, [open, presetTick, patientId]);

  // Reset form whenever the dialog reopens for a fresh entry.
  useEffect(() => {
    if (!open) return;
    setPresetId(''); setName(''); setCode('');
    setTeeth(''); setQty(1); setFee(0); setNote('');
  }, [open]);

  const applyPreset = (p: ProcedurePresetOption) => {
    setPresetId(p.id);
    setName(p.name);
    setCode(p.code || '');
    setFee(Number(p.unit_price ?? 0));
  };

  const insertAndMaybeForward = async (forward: boolean) => {
    if (!user) { toast.error('Sign in to add procedure'); return; }
    if (!name.trim()) { toast.error('Pick a procedure or type a name'); return; }
    const providerId = effectiveUserId || user.id;
    const teethList = teeth.split(',').map(t => t.trim()).filter(Boolean);
    const q = Math.max(1, Number(qty) || 1);
    const lineFee = Number(fee) || 0;
    const nowIso = new Date().toISOString();
    const performer = await ensurePerformer(providerId, null, name.trim());
    if (!performer) { toast.error('Pick who performed it to mark the procedure done.'); return; }
    setSaving(true);
    try {
      const { data, error } = await supabase
        .from('procedure_records')
        .insert({
          patient_id: patientId,
          appointment_id: appointmentId ?? null,
          procedure_name: name.trim(),
          procedure_code: code || null,
          tooth_numbers: teethList,
          status: 'completed',
          billing_status: 'unbilled',
          provider_id: providerId,
          completed_by: providerId,
          completed_at: nowIso,
          performed_by_entity_id: performer,
          fee: lineFee * q,
          preset_id: presetId || null,
          notes: note ? `${note}${q > 1 ? ` · qty ${q}` : ''}` : (q > 1 ? `Qty ${q}` : null),
        } as never)
        .select('id')
        .maybeSingle();
      if (error) { toast.error(`Could not add the procedure: ${error.message}`); return; }
      // No row back means the save was refused (no access to this project).
      // Say so and keep the form filled instead of claiming success.
      if (!data) {
        toast.error('Could not add the procedure — you do not have access to this project.');
        return;
      }
      toast.success('Procedure added & marked done');
      onSaved?.();
      onOpenChange(false);
      if (forward && canForward) {
        const procId = (data as { id?: string } | null)?.id || '';
        const items = `${name.trim()}:${lineFee * q}:${teethList.join('|')}:${presetId || ''}`;
        navigate(
          `/billing/new?patientId=${patientId}` +
          `&patientName=${encodeURIComponent(patientName || '')}` +
          `&prefill=${encodeURIComponent(items)}` +
          `&procedureIds=${encodeURIComponent(procId)}` +
          (appointmentId ? `&appointmentId=${appointmentId}` : '') +
          `&awaitingReception=1`
        );
      }
    } finally {
      setSaving(false);
    }
  };

  if (!canExecute) return null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-sm">
            Quick procedure{patientName ? ` · ${patientName}` : ''}
          </DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1">
            <Label className="text-[10px] text-muted-foreground">Procedure</Label>
            {presets.length > 0 ? (
              <ProcedurePickerCombobox
                options={presets}
                value={presetId}
                onSelect={applyPreset}
                triggerClassName="h-8"
              />
            ) : (
              <Input className="h-8 text-xs" placeholder="Procedure name"
                value={name} onChange={e => setName(e.target.value)} />
            )}
            {presets.length > 0 && (
              <Input className="h-7 text-[11px]" placeholder="…or type a custom name"
                value={name}
                onChange={e => { setName(e.target.value); setPresetId(''); }} />
            )}
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div className="space-y-1">
              <Label className="text-[10px] text-muted-foreground">Qty</Label>
              <Input type="number" min={1} className="h-8 text-xs"
                value={qty} onChange={e => setQty(Number(e.target.value) || 1)} />
            </div>
            <div className="space-y-1 col-span-2">
              <Label className="text-[10px] text-muted-foreground">Fee (each)</Label>
              <Input type="number" step="0.01" className="h-8 text-xs"
                value={fee} onChange={e => setFee(Number(e.target.value) || 0)} />
            </div>
          </div>
          <div className="space-y-1">
            <Label className="text-[10px] text-muted-foreground">Teeth (comma sep, optional)</Label>
            <Input className="h-8 text-xs" placeholder="e.g. 16, 26"
              value={teeth} onChange={e => setTeeth(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label className="text-[10px] text-muted-foreground">Note (optional)</Label>
            <Input className="h-8 text-xs"
              value={note} onChange={e => setNote(e.target.value)} />
          </div>
          <p className="text-[10px] text-muted-foreground">
            Line total: <span className="text-foreground font-medium">{formatMoney((Number(fee) || 0) * (Number(qty) || 1))}</span>
          </p>
        </div>
        <DialogFooter className="gap-1">
          <Button variant="ghost" size="sm" onClick={() => onOpenChange(false)} disabled={saving}>Cancel</Button>
          <Button variant="outline" size="sm" className="gap-1" onClick={() => insertAndMaybeForward(false)} disabled={saving || !name.trim()}>
            {saving ? <Loader2 className="w-3 h-3 animate-spin" /> : <CheckCircle className="w-3 h-3" />}
            Done
          </Button>
          {canForward && (
            <Button size="sm" className="gap-1" onClick={() => insertAndMaybeForward(true)} disabled={saving || !name.trim()}>
              {saving ? <Loader2 className="w-3 h-3 animate-spin" /> : <Receipt className="w-3 h-3" />}
              Done &amp; send to reception
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}