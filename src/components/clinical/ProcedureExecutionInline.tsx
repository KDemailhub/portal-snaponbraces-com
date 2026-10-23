import { fetchAllRows } from '@/lib/fetch-all-rows';
import { applyProjectPrices } from '@/lib/org-prices';
import { useState, useEffect, useRef, useCallback } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Textarea } from '@/components/ui/textarea';
import { Input } from '@/components/ui/input';
import ProcedurePickerCombobox from './ProcedurePickerCombobox';
import { Play, CheckCircle, Clock, DollarSign, Receipt, Syringe, Plus, ChevronDown, ChevronUp, Send } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { usePresetsLive } from '@/hooks/usePresetsLive';
import { useAuth } from '@/hooks/useAuth';
import { useEffectiveUser } from '@/hooks/useEffectiveUser';
import { useRole } from '@/hooks/useRole';
import { usePermissions } from '@/hooks/usePermissions';
import { canForwardToInvoicing } from '@/lib/billing-permissions';
import { toast } from 'sonner';
import { format } from 'date-fns';
import { useNavigate, useSearchParams } from '@/lib/router-compat';
import EditHistoryPopover from '../EditHistoryPopover';
import RelationalChip from '@/components/RelationalChip';
import { sendNotification } from '@/lib/notifications';
import { logStateChange } from '@/lib/state-change';
import { ReadFailure } from '@/components/ui/read-failure';
import { readErrorMessage } from '@/lib/read-error';
import { guardedTransition } from '@/lib/guarded-transition';
import ProcedureTaskButton from './ProcedureTaskButton';
import { ensurePerformer } from '@/lib/performer';
// ProcedureExecutionVoice was removed in favor of the unified Voice-to-Clinical
// recorder at the top of the Clinical Workflow panel — one mic, three intents.

interface ProcedureRecord {
  id: string;
  patient_id: string;
  procedure_name: string;
  procedure_code: string | null;
  tooth_numbers: string[] | null;
  status: string | null;
  fee: number | null;
  billing_status: string | null;
  treatment_option_id: string | null;
  provider_id: string | null;
  completed_by: string | null;
  completed_at: string | null;
  notes: string | null;
  created_at: string | null;
  invoice_id: string | null;
  performed_by_entity_id?: string | null;
  preset_id: string | null;
  provider_name?: string;
  plan_name?: string | null;
}

interface ProcedureExecutionInlineProps {
  patientId: string;
  patientName?: string;
  onBillingUpdate?: () => void;
  embedded?: boolean;
  /** Parent-driven reload trigger — bumped after plan finalise / chart quick-add. */
  reloadSignal?: number;
}

export default function ProcedureExecutionInline({ patientId, patientName, onBillingUpdate, embedded, reloadSignal }: ProcedureExecutionInlineProps) {
  const { user } = useAuth();
  const { effectiveUserId } = useEffectiveUser();
  const { isAdmin, isReceptionist, isAccounts, role } = useRole();
  const { can } = usePermissions();
  const canExecuteProc = can('clinical', 'edit', 'procedures') || can('clinical', 'edit') || can('clinical', 'create');
  const canForward     = canForwardToInvoicing(role);
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const planIdFromUrl = searchParams.get('planId') || searchParams.get('plan_id') || null;
  const [procedures, setProcedures] = useState<ProcedureRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [readError, setReadError] = useState<string | null>(null);
  const initialLoadDone = useRef(false);
  const [completionNotes, setCompletionNotes] = useState<Record<string, string>>({});

  // Ad-hoc procedure entry — for follow-up visits where no plan exists.
  // Form is collapsed by default; expand to add a one-line procedure that
  // immediately becomes "completed + unbilled" and is ready to forward to billing.
  const [adHocOpen, setAdHocOpen] = useState(false);
  // Express-lane default: when a patient has no procedures yet (walk-in /
  // follow-up with no plan), auto-open the ad-hoc row so staff can capture
  // the procedure in one tap. Once they add anything, we leave it as-is.
  const adHocAutoOpenedRef = useRef(false);
  useEffect(() => {
    if (adHocAutoOpenedRef.current) return;
    if (!initialLoadDone.current) return;
    if (procedures.length === 0 && canExecuteProc) {
      adHocAutoOpenedRef.current = true;
      setAdHocOpen(true);
    }
  }, [procedures.length, canExecuteProc]);
  const [presets, setPresets] = useState<Array<{ id: string; name: string; code: string | null; unit_price: number | null; specialty_group?: string | null }>>([]);
  const [adHoc, setAdHoc] = useState<{ presetId: string; name: string; code: string; qty: number; fee: number; teeth: string; note: string }>({
    presetId: '', name: '', code: '', qty: 1, fee: 0, teeth: '', note: '',
  });
  const presetTick = usePresetsLive('presets');
  useEffect(() => {
    if (!adHocOpen) return;
    if (presets.length > 0 && presetTick === 0) return;
    fetchAllRows<any>((from, to) => supabase.from('presets')
      .select('id, name, code, unit_price, specialty_group')
      .in('type', ['procedure', 'fee', 'item'])
      .eq('active', true)
      .eq('is_deleted', false)
      .order('code', { ascending: true })
      .order('id', { ascending: true })
      .range(from, to) as any)
      .then(async (data) => setPresets((await applyProjectPrices(patientId, data)) as any))
      .catch(() => {});
  }, [adHocOpen, presetTick, patientId]);
  const applyPreset = (id: string) => {
    const p = presets.find(x => x.id === id);
    if (!p) { setAdHoc(prev => ({ ...prev, presetId: '' })); return; }
    setAdHoc(prev => ({ ...prev, presetId: p.id, name: p.name, code: p.code || '', fee: Number(p.unit_price ?? 0) }));
  };
  const submitAdHoc = async () => {
    if (!user) { toast.error('Sign in to add procedure'); return; }
    if (!adHoc.name.trim()) { toast.error('Pick a procedure or enter a name'); return; }
    const providerId = effectiveUserId || user.id;
    const teeth = adHoc.teeth.split(',').map(t => t.trim()).filter(Boolean);
    const qty = Math.max(1, Number(adHoc.qty) || 1);
    const fee = Number(adHoc.fee) || 0;
    const nowIso = new Date().toISOString();
    const performer = await ensurePerformer(providerId, null, adHoc.name.trim());
    if (!performer) { toast.error('Pick who performed it to mark the procedure done.'); return; }
    // A silent refusal used to look like success here. We ask for the new row
    // back and only report success when a row actually exists.
    const { data: inserted, error } = await supabase.from('procedure_records').insert({
      patient_id: patientId,
      procedure_name: adHoc.name.trim(),
      procedure_code: adHoc.code || null,
      tooth_numbers: teeth,
      status: 'completed',
      billing_status: 'unbilled',
      provider_id: providerId,
      completed_by: providerId,
      completed_at: nowIso,
      performed_by_entity_id: performer,
      fee: fee * qty,
      preset_id: adHoc.presetId || null,
      notes: adHoc.note ? `${adHoc.note}${qty > 1 ? ` · qty ${qty}` : ''}` : (qty > 1 ? `Qty ${qty}` : null),
    } as any).select('id').maybeSingle();
    // The typed values stay on screen on failure — re-typing a procedure at the
    // chair is the worst possible recovery step.
    if (error) { toast.error(`Could not add the procedure: ${error.message}`); return; }
    if (!inserted) {
      toast.error('The procedure was not saved. You may not have access to this project, or you are not recorded as the treating clinician.');
      return;
    }
    toast.success('Procedure added and marked completed');
    setAdHoc({ presetId: '', name: '', code: '', qty: 1, fee: 0, teeth: '', note: '' });
    setAdHocOpen(false);
    onBillingUpdate?.();
    loadProcedures();
  };

  const requestIdRef = useRef(0);
  const loadProcedures = useCallback(async () => {
    if (!patientId) return;
    const reqId = ++requestIdRef.current;
    if (!initialLoadDone.current) setLoading(true);
    setReadError(null);
    try {
      const { data, error } = await supabase.from('procedure_records')
        .select('*')
        .eq('patient_id', patientId)
        .eq('is_deleted', false)
        .order('created_at', { ascending: false })
        .limit(500);
      if (error) throw error;
      if (reqId !== requestIdRef.current) return;
      const rows = data ?? [];
      // Render immediately
      setProcedures(rows.map(d => ({
        ...d,
        provider_name: d.provider_id ? 'Loading...' : 'Unassigned',
        plan_name: undefined,
      })));
      setLoading(false);
      initialLoadDone.current = true;
      // Enrich names + plan refs in parallel (background)
      const userIds = [...new Set([...rows.map(d => d.provider_id), ...rows.map(d => d.completed_by)].filter(Boolean))] as string[];
      const optionIds = [...new Set(rows.map(d => d.treatment_option_id).filter(Boolean))] as string[];
      const [profRes, optRes] = await Promise.all([
        userIds.length > 0
          ? supabase.from('profiles_public').select('user_id, display_name').in('user_id', userIds)
          : Promise.resolve({ data: [] as any[] }),
        optionIds.length > 0
          ? supabase.from('treatment_plan_options').select('id, option_name').in('id', optionIds)
          : Promise.resolve({ data: [] as any[] }),
      ]);
      if (reqId !== requestIdRef.current) return;
      const nameMap: Record<string, string> = {};
      const planMap: Record<string, string> = {};
      profRes.data?.forEach((p: any) => { nameMap[p.user_id] = p.display_name || 'Unknown'; });
      optRes.data?.forEach((o: any) => { planMap[o.id] = o.option_name; });
      setProcedures(rows.map(d => ({
        ...d,
        provider_name: d.provider_id ? nameMap[d.provider_id] || 'Unknown' : 'Unassigned',
        plan_name: d.treatment_option_id ? planMap[d.treatment_option_id] || undefined : undefined,
      })));
    } catch (err) {
      console.error('loadProcedures failed', err);
      if (reqId === requestIdRef.current) {
        // "No procedures yet" and "we could not read them" are opposite facts on
        // a clinical screen — never render the failure as the empty state.
        setProcedures([]);
        setReadError(readErrorMessage(err));
        setLoading(false);
        initialLoadDone.current = true;
      }
    }
  }, [patientId]);

  useEffect(() => { loadProcedures(); }, [loadProcedures]);

  // Parent can force a refetch by bumping `reloadSignal` (e.g. plan finalised,
  // chart quick-add). Realtime should already cover most cases, but this
  // guarantees an immediate refresh inside the same client session even when
  // realtime is throttled / disconnected.
  useEffect(() => {
    if (reloadSignal === undefined) return;
    loadProcedures();
  }, [reloadSignal, loadProcedures]);

  // Realtime: any change to this patient's procedure_records (made elsewhere —
  // plan finalize, voice intent, another user, DB trigger) refreshes the list
  // immediately, so users don't have to reload the page to see the new state.
  useEffect(() => {
    if (!patientId) return;
    const nonce = typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `${Date.now()}_${Math.random().toString(36).slice(2)}`;
    const channel = supabase
      .channel(`procrec_${patientId}_${nonce}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'procedure_records', filter: `patient_id=eq.${patientId}` },
        () => loadProcedures(),
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'treatment_plan_options', filter: `patient_id=eq.${patientId}` },
        () => loadProcedures(),
      )
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [patientId, loadProcedures]);

  // Both transitions go through the same guarded write: the row must still be in
  // the state this screen is showing. A refused or stale move writes no history,
  // no alert and no billing state — it just says so.
  const startProcedure = async (id: string) => {
    if (!user) return;
    const providerId = effectiveUserId || user.id;
    const proc = procedures.find(p => p.id === id);
    const moved = await guardedTransition({
      table: 'procedure_records',
      id,
      from: proc?.status ?? 'planned',
      to: 'in_progress',
      patch: { start_time: new Date().toISOString(), provider_id: providerId },
    });
    if (!moved.ok) {
      toast.error(moved.stale
        ? 'This procedure already moved on — refresh to see where it is now.'
        : `Could not start this procedure: ${moved.message}`);
      loadProcedures();
      return;
    }
    await supabase.from('edit_history').insert({
      entity_type: 'procedure', entity_id: id, field_name: 'status',
      old_value: proc?.status ?? 'planned', new_value: 'in_progress', edited_by: user.id
    });
    toast.success('Procedure started');
    sendNotification({
      eventType: 'procedure_started',
      placeholders: { patient_name: patientName || '', procedure_name: proc?.procedure_name || '' },
      link: `/patient/${patientId}`,
      patientId,
    });
    loadProcedures();
  };

  const completeProcedure = async (id: string) => {
    if (!user) return;
    const providerId = effectiveUserId || user.id;
    const notes = completionNotes[id]?.trim() || null;
    const proc = procedures.find(p => p.id === id);
    const performer = await ensurePerformer(providerId, proc?.performed_by_entity_id, proc?.procedure_name);
    if (!performer) { toast.error('Pick who performed it to complete the procedure.'); return; }
    const moved = await guardedTransition({
      table: 'procedure_records',
      id,
      from: proc?.status ?? 'in_progress',
      to: 'completed',
      patch: {
        end_time: new Date().toISOString(),
        completed_by: providerId,
        completed_at: new Date().toISOString(),
        billing_status: 'unbilled',
        performed_by_entity_id: performer,
        ...(notes ? { notes } : {}),
      },
    });
    if (!moved.ok) {
      toast.error(moved.stale
        ? 'This procedure is no longer in progress — refresh to see its current state.'
        : `Could not complete this procedure: ${moved.message}`);
      loadProcedures();
      return;
    }
    await supabase.from('edit_history').insert({
      entity_type: 'procedure', entity_id: id, field_name: 'status',
      old_value: proc?.status ?? 'in_progress', new_value: 'completed', edited_by: user.id
    });
    setCompletionNotes(prev => { const next = { ...prev }; delete next[id]; return next; });
    toast.success('Procedure completed — waiting to be billed');
    sendNotification({
      eventType: 'procedure_completed',
      placeholders: { patient_name: patientName || '', procedure_name: proc?.procedure_name || '' },
      link: `/patient/${patientId}`,
      patientId,
    });
    // Emit unified timeline event so Plan/Patient timelines reflect the completion.
    try {
      await logStateChange({
        entity_type: 'treatment_plan',
        entity_id: proc?.treatment_option_id || planIdFromUrl || patientId,
        patient_id: patientId,
        action: 'procedure.completed',
        reason: notes || 'Procedure completed',
        old_value: 'in_progress',
        new_value: 'completed',
        link: `/patient/${patientId}?tab=clinical`,
      });
    } catch (e) { console.warn('logStateChange procedure.completed failed', e); }
    onBillingUpdate?.();
    loadProcedures();
  };

  const statusIcon = (s: string | null) => {
    if (s === 'completed') return <CheckCircle className="w-3 h-3 text-success" />;
    if (s === 'in_progress') return <Play className="w-3 h-3 text-warning" />;
    return <Clock className="w-3 h-3 text-muted-foreground" />;
  };

  const statusColor = (s: string | null) => s === 'completed' ? 'bg-success/15 text-success' : s === 'in_progress' ? 'bg-warning/15 text-warning' : 'bg-muted text-muted-foreground';
  const billingColor = (s: string | null) => s === 'billed' ? 'bg-success/15 text-success' : s === 'unbilled' ? 'bg-warning/15 text-warning' : 'bg-muted text-muted-foreground';

  const unbilledProcedures = procedures.filter(p => p.status === 'completed' && p.billing_status === 'unbilled');
  const unbilledTotal = unbilledProcedures.reduce((s, p) => s + (p.fee || 0), 0);

  // Group by plan
  const grouped: Record<string, ProcedureRecord[]> = {};
  procedures.forEach(p => {
    const key = p.plan_name || 'Standalone Procedures';
    if (!grouped[key]) grouped[key] = [];
    grouped[key].push(p);
  });

  const canGenerateInvoice = canForward;

  const generateInvoice = async () => {
    // Re-resolve missing fees from the preset catalog (by preset_id, then by procedure_code)
    // before handing off to Billing — guards against $0 lines from earlier zero-fee plans.
    const needLookup = unbilledProcedures.filter(p => (!p.fee || p.fee === 0));
    const presetIds = [...new Set(needLookup.map(p => p.preset_id).filter(Boolean))] as string[];
    const codes = [...new Set(needLookup.map(p => p.procedure_code).filter(Boolean))] as string[];
    const lookups: Record<string, number> = {};
    if (presetIds.length || codes.length) {
      const orParts: string[] = [];
      if (presetIds.length) orParts.push(`id.in.(${presetIds.join(',')})`);
      if (codes.length) orParts.push(`code.in.(${codes.map(c => `"${c}"`).join(',')})`);
      const { data: presetRows } = await supabase.from('presets')
        .select('id, code, unit_price')
        .eq('is_deleted', false)
        .or(orParts.join(','));
      (presetRows || []).forEach(r => {
        if (r.id && r.unit_price != null) lookups[`id:${r.id}`] = Number(r.unit_price);
        if (r.code && r.unit_price != null) lookups[`code:${r.code.toLowerCase()}`] = Number(r.unit_price);
      });
    }

    let resolvedAny = false;
    const procIds = unbilledProcedures.map(p => p.id).join(',');
    const items = unbilledProcedures
      .map(p => {
        let fee = Number(p.fee || 0);
        if (!fee) {
          const v = (p.preset_id && lookups[`id:${p.preset_id}`]) ?? (p.procedure_code && lookups[`code:${p.procedure_code.toLowerCase()}`]);
          if (v) { fee = v; resolvedAny = true; }
        }
        const teeth = (p.tooth_numbers || []).join('|');
        return `${p.procedure_name}:${fee}:${teeth}:${p.preset_id || ''}`;
      })
      .join(',');
    if (resolvedAny) toast.success('Fees resolved from catalog for $0 procedures');
    const optionId = unbilledProcedures.find(p => p.treatment_option_id)?.treatment_option_id;
    navigate(`/billing/new?patientId=${patientId}&patientName=${encodeURIComponent(patientName || '')}&prefill=${encodeURIComponent(items)}&procedureIds=${encodeURIComponent(procIds)}${optionId ? `&planOptionId=${optionId}` : ''}&awaitingReception=1`);
  };

  const Wrapper = embedded ? 'div' : Card;
  const ContentWrapper = embedded ? 'div' : CardContent;

  return (
    <Wrapper className={embedded ? 'p-3 space-y-3' : ''}>
      {!embedded && (
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <CardTitle className="text-sm">Procedure Execution</CardTitle>
            <div className="flex items-center gap-2">
              {unbilledTotal > 0 && (
                <Badge className="bg-warning/15 text-warning gap-1">
                  <DollarSign className="w-3 h-3" /> ${unbilledTotal.toLocaleString()} unbilled
                </Badge>
              )}
              {unbilledProcedures.length > 0 && canGenerateInvoice && (
                <Button size="sm" variant="outline" className="h-6 text-[10px] gap-1" onClick={generateInvoice}>
                  <Receipt className="w-3 h-3" /> Generate Invoice
                </Button>
              )}
            </div>
          </div>
        </CardHeader>
      )}
      <ContentWrapper>
        {embedded && (
          <div className="flex items-center justify-between flex-wrap gap-1 mb-2">
            <p className="text-xs font-semibold flex items-center gap-1"><Syringe className="w-3 h-3" /> Execution</p>
            <div className="flex items-center gap-1">
              {unbilledTotal > 0 && (
                <Badge className="bg-warning/15 text-warning gap-1 text-[9px]">
                  ${unbilledTotal.toLocaleString()} unbilled
                </Badge>
              )}
              {unbilledProcedures.length > 0 && canGenerateInvoice && (
                <Button size="sm" variant="outline" className="h-5 text-[9px] gap-1" onClick={generateInvoice}>
                  <Receipt className="w-3 h-3" /> Invoice
                </Button>
              )}
            </div>
          </div>
        )}
        {/* The voice hint now lives with the voice transcripts section. */}


        {/* Ad-hoc procedure entry — for follow-ups / standalone visits.
            Adds a completed + unbilled procedure that can be forwarded to invoicing. */}
        {canExecuteProc && (
          <div className="mb-3 rounded-md border bg-muted/20">
            <button
              type="button"
              onClick={() => setAdHocOpen(v => !v)}
              className="w-full flex items-center justify-between px-2 py-1.5 text-[11px] font-medium hover:bg-muted/40 rounded-md"
            >
              <span className="flex items-center gap-1.5"><Plus className="w-3 h-3" /> Add procedure to ledger (no plan needed)</span>
              {adHocOpen ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
            </button>
            {adHocOpen && (
              <div className="p-2 space-y-2 border-t">
                <div className="grid grid-cols-1 sm:grid-cols-[1fr_70px_90px] gap-2">
                  <div className="space-y-1">
                    <label className="text-[10px] text-muted-foreground">Procedure</label>
                    {presets.length > 0 ? (
                      <ProcedurePickerCombobox
                        options={presets}
                        value={adHoc.presetId}
                        onSelect={(p) => applyPreset(p.id)}
                        triggerClassName="h-7"
                      />
                    ) : (
                      <Input className="h-7 text-xs text-foreground bg-background" placeholder="Procedure name"
                        value={adHoc.name} onChange={e => setAdHoc(prev => ({ ...prev, name: e.target.value }))} />
                    )}
                    {presets.length > 0 && (
                      <Input className="h-6 text-[11px] text-foreground bg-background" placeholder="…or type a custom name"
                        value={adHoc.name} onChange={e => setAdHoc(prev => ({ ...prev, name: e.target.value, presetId: '' }))} />
                    )}
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] text-muted-foreground">Qty</label>
                    <Input type="number" min={1} className="h-7 text-xs text-foreground bg-background"
                      value={adHoc.qty} onChange={e => setAdHoc(prev => ({ ...prev, qty: Number(e.target.value) || 1 }))} />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] text-muted-foreground">Fee (each)</label>
                    <Input type="number" step="0.01" className="h-7 text-xs text-foreground bg-background"
                      value={adHoc.fee} onChange={e => setAdHoc(prev => ({ ...prev, fee: Number(e.target.value) || 0 }))} />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <Input className="h-7 text-xs text-foreground bg-background" placeholder="Teeth (comma sep, optional) e.g. 16, 26"
                    value={adHoc.teeth} onChange={e => setAdHoc(prev => ({ ...prev, teeth: e.target.value }))} />
                  <Input className="h-7 text-xs text-foreground bg-background" placeholder="Comment / note (optional)"
                    value={adHoc.note} onChange={e => setAdHoc(prev => ({ ...prev, note: e.target.value }))} />
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] text-muted-foreground">
                    Line total: <span className="text-foreground font-medium">${((Number(adHoc.fee) || 0) * (Number(adHoc.qty) || 1)).toLocaleString()}</span>
                  </span>
                  <div className="flex gap-1">
                    <Button size="sm" variant="ghost" className="h-6 text-[10px]" onClick={() => setAdHocOpen(false)}>Cancel</Button>
                    <Button size="sm" className="h-6 text-[10px] gap-1" onClick={submitAdHoc}>
                      <CheckCircle className="w-3 h-3" /> Add &amp; mark done
                    </Button>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {loading ? (
          <p className="text-xs text-muted-foreground animate-pulse">Loading procedures...</p>
        ) : readError ? (
          <ReadFailure what="procedures" detail={readError} onRetry={() => { setLoading(true); loadProcedures(); }} />
        ) : procedures.length === 0 ? (
          <div className="text-xs text-muted-foreground text-center py-4 space-y-2">
            <p>No procedures yet.</p>
            <p className="text-[10px]">Procedures can be added directly here (no plan required) or generated by finalising a treatment plan. For follow-up visits, jump straight to execution.</p>
          </div>
        ) : (
          <div className="space-y-4">
            {Object.entries(grouped).map(([groupName, procs]) => (
              <div key={groupName} className="space-y-2">
                <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">{groupName}</p>
                {procs.map(proc => (
                  <div key={proc.id} className="p-3 border rounded-lg space-y-2">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2 flex-wrap">
                        {statusIcon(proc.status)}
                        <span className="text-sm font-medium">{proc.procedure_name}</span>
                        {proc.procedure_code && <Badge variant="outline" className="text-[9px] font-mono">{proc.procedure_code}</Badge>}
                        <Badge className={`text-[9px] ${statusColor(proc.status)}`}>{proc.status}</Badge>
                        {proc.status === 'completed' && (
                          <Badge className={`text-[9px] ${billingColor(proc.billing_status)}`}>{proc.billing_status}</Badge>
                        )}
                        {proc.invoice_id && (
                          <RelationalChip type="invoice" id={proc.invoice_id} label="Invoice" className="text-[9px]" />
                        )}
                        <EditHistoryPopover entityType="procedure" entityId={proc.id} />
                      </div>
                      <span className="text-xs font-medium text-foreground bg-background px-1.5 py-0.5 rounded border">${(proc.fee || 0).toLocaleString()}</span>
                    </div>

                    {(proc.tooth_numbers?.length ?? 0) > 0 && (
                      <div className="flex gap-1 flex-wrap">
                        {proc.tooth_numbers?.map(t => <Badge key={t} variant="secondary" className="text-[9px]">🦷 {t}</Badge>)}
                      </div>
                    )}

                    {proc.notes && <p className="text-xs text-muted-foreground">{proc.notes}</p>}

                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                      <p className="text-[10px] text-muted-foreground">
                        {proc.provider_name} · {proc.created_at ? format(new Date(proc.created_at), 'dd/MM/yyyy HH:mm') : '—'}
                        {proc.completed_at && ` · Completed ${format(new Date(proc.completed_at), 'dd/MM/yyyy HH:mm')}`}
                      </p>
                      <div className="flex gap-1 flex-wrap">
                        {proc.status === 'planned' && canExecuteProc && (
                          <Button size="sm" variant="outline" className="h-6 text-[10px] gap-1" onClick={() => startProcedure(proc.id)}>
                            <Play className="w-3 h-3" /> Start
                          </Button>
                        )}
                        {proc.status === 'in_progress' && canExecuteProc && (
                          <div className="flex items-center gap-1 flex-wrap">
                            <Textarea className="text-[10px] h-6 min-h-0 w-full sm:w-40" placeholder="Completion notes..."
                              value={completionNotes[proc.id] || ''}
                              onChange={e => setCompletionNotes(prev => ({ ...prev, [proc.id]: e.target.value }))} />
                            <Button size="sm" className="h-6 text-[10px] gap-1" onClick={() => completeProcedure(proc.id)}>
                              <CheckCircle className="w-3 h-3" /> Complete
                            </Button>
                          </div>
                        )}
                        {/* Follow-up work lives next to the procedure it belongs to, so a
                            completed procedure is never a dead end. The task it creates can
                            be pointed at a person, and that task is what gets handed over
                            later — a procedure itself is not a hand-over record. */}
                        <ProcedureTaskButton
                          patientId={patientId}
                          procedureName={proc.procedure_name}
                          className="h-6 px-1.5 text-[10px]"
                        />
                        {/* Whoever may not bill is told who does, instead of seeing nothing. */}
                        {proc.status === 'completed' && proc.billing_status === 'unbilled' && !proc.invoice_id && !canGenerateInvoice && (
                          <span className="text-[10px] text-muted-foreground self-center">
                            Waiting to be billed by accounts
                          </span>
                        )}
                        {proc.status === 'completed' && proc.billing_status === 'unbilled' && !proc.invoice_id && canGenerateInvoice && (
                          <Button
                            size="sm"
                            className="h-6 text-[10px] gap-1"
                            title="Send this procedure to reception for billing"
                            onClick={() => {
                              const items = `${proc.procedure_name}:${proc.fee || 0}:${(proc.tooth_numbers || []).join('|')}:${proc.preset_id || ''}`;
                              navigate(
                                `/billing/new?patientId=${patientId}` +
                                `&patientName=${encodeURIComponent(patientName || '')}` +
                                `&prefill=${encodeURIComponent(items)}` +
                                `&procedureIds=${encodeURIComponent(proc.id)}` +
                                (proc.treatment_option_id ? `&planOptionId=${proc.treatment_option_id}` : '') +
                                `&awaitingReception=1`
                              );
                            }}
                          >
                            <Send className="w-3 h-3" /> Send to reception
                          </Button>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            ))}
          </div>
        )}
      </ContentWrapper>
    </Wrapper>
  );
}
