import { fetchAllRows } from '@/lib/fetch-all-rows';
import { applyProjectPrices } from '@/lib/org-prices';
import { useState, useEffect, useRef, useCallback } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Plus, CheckCircle, Trash2, ClipboardList, FileText, Undo2, Pencil } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { usePresetsLive } from '@/hooks/usePresetsLive';
import { ReadFailure } from '@/components/ui/read-failure';
import { readErrorMessage } from '@/lib/read-error';
import { useAuth } from '@/hooks/useAuth';
import { useEffectiveUser } from '@/hooks/useEffectiveUser';
import { useRole } from '@/hooks/useRole';
import { toast } from 'sonner';
import { format } from 'date-fns';
import EditHistoryPopover from '../EditHistoryPopover';
import ConsentFormEditor from './ConsentFormEditor';
import { sendNotification } from '@/lib/notifications';
import ConfirmDialog from '@/components/ui/confirm-dialog';
import type { Finding } from './ClinicalFindingsPanel';
import { shortDescribe, buildPresetByCode } from '@/lib/clinical-labels';
import { useClinicalColorMap } from '@/hooks/useClinicalColorMap';
import { useClinicalCodes } from '@/hooks/useClinicalData';
import { useFocusTarget } from '@/hooks/useFocusTarget';
import UnquotedRegister from '@/components/billing/UnquotedRegister';

interface ProcedureItem {
  procedure_name: string;
  code: string;
  tooth_numbers: string[];
  fee: number;
  units: number;
  preset_id?: string | null;
}

interface PresetOption {
  id: string;
  name: string;
  description: string | null;
  unit_price: number | null;
  unit: string | null;
}

interface PlanOption {
  id: string;
  patient_id: string;
  finding_ids: string[];
  option_name: string;
  description: string | null;
  procedures: ProcedureItem[];
  total_estimate: number | null;
  status: string | null;
  finalized_at: string | null;
  finalized_by: string | null;
  created_at: string;
  created_by: string | null;
  updated_at?: string;
  updated_by?: string | null;
  is_deleted?: boolean | null;
  creator_name?: string;
}

interface TreatmentPlanOptionsPanelProps {
  patientId: string;
  findingIds?: string[];
  findings?: Finding[];
  onPlanFinalized?: (planOption: PlanOption) => void;
  autoShowForm?: boolean;
  embedded?: boolean;
  patientName?: string;
  doctorName?: string;
  patientAge?: string;
}

export default function TreatmentPlanOptionsPanel({ patientId, findingIds = [], findings = [], onPlanFinalized, autoShowForm, embedded, patientName, doctorName, patientAge }: TreatmentPlanOptionsPanelProps) {
  useFocusTarget('option');
  const { user } = useAuth();
  const { effectiveUserId } = useEffectiveUser();
  const { isAdmin } = useRole();
  const { presets: presetCatalogue } = useClinicalColorMap();
  const { data: clinicalCodes = [] } = useClinicalCodes(true);
  const labelSources = (() => {
    const presetByCode = buildPresetByCode(presetCatalogue as any);
    const codeCatalogue = new Map<string, { description: string }>(
      (clinicalCodes as Array<{ code: string; description: string }>).map((c) => [c.code.toLowerCase(), { description: c.description }]),
    );
    return { presetByCode, codeCatalogue };
  })();
  const [options, setOptions] = useState<PlanOption[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const initialLoadDone = useRef(false);
  const [showForm, setShowForm] = useState(false);
  const [presets, setPresets] = useState<PresetOption[]>([]);

  // Form
  const [optionName, setOptionName] = useState('');
  const [procedures, setProcedures] = useState<ProcedureItem[]>([{ procedure_name: '', code: '', tooth_numbers: [], fee: 0, units: 1 }]);
  const [saving, setSaving] = useState(false);
  /** Set while editing an existing not-yet-finalised option, so Save updates it
   *  instead of creating a second option with the same content. */
  const [editingId, setEditingId] = useState<string | null>(null);
  const [pendingUnfinalizeId, setPendingUnfinalizeId] = useState<string | null>(null);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);

  const loadOptions = useCallback(async () => {
    if (!patientId) return;
    if (!initialLoadDone.current) setLoading(true);
    setLoadError(null);
    try {
      const { data, error } = await supabase.from('treatment_plan_options')
        .select('*')
        .eq('patient_id', patientId)
        .eq('is_deleted', false)
        .order('created_at', { ascending: false });
      if (error) throw error;
      const rows = data ?? [];
      // Render immediately
      setOptions(rows.map(d => ({
        ...d,
        finding_ids: (d.finding_ids as string[]) || [],
        procedures: (d.procedures as unknown as ProcedureItem[]) || [],
        creator_name: 'Loading...',
      })));
      setLoading(false);
      initialLoadDone.current = true;
      // Enrich names in background
      const userIds = [...new Set(rows.map(d => d.created_by).filter(Boolean))] as string[];
      const nameMap: Record<string, string> = {};
      if (userIds.length > 0) {
        const { data: profiles } = await supabase.from('profiles_public').select('user_id, display_name').in('user_id', userIds).limit(500);
        profiles?.forEach(p => { if (p.user_id) nameMap[p.user_id] = p.display_name || 'Unknown'; });
      }
      setOptions(rows.map(d => ({
        ...d,
        finding_ids: (d.finding_ids as string[]) || [],
        procedures: (d.procedures as unknown as ProcedureItem[]) || [],
        creator_name: d.created_by ? nameMap[d.created_by] || 'Unknown' : 'Unknown',
      })));
    } catch (err) {
      // Treatment options drive clinical decisions — a failed read must never
      // look like "this patient has no options".
      console.error('loadOptions failed', err);
      setOptions([]);
      setLoadError(readErrorMessage(err));
      setLoading(false);
      initialLoadDone.current = true;
    }
  }, [patientId]);

  useEffect(() => { loadOptions(); loadPresets(); }, [loadOptions]);

  // Refresh procedure/fee/item presets when Catalogue edits any row.
  const presetsTick = usePresetsLive('presets');
  useEffect(() => { if (presetsTick > 0) loadPresets(); }, [presetsTick]);

  // Auto-show form when triggered from findings
  useEffect(() => {
    if (autoShowForm && findingIds.length > 0) {
      setShowForm(true);
      const selectedFindings = findings.filter(f => findingIds.includes(f.id));
      const allTeeth = [...new Set(selectedFindings.flatMap(f => f.tooth_numbers || []))];
      if (allTeeth.length > 0 && procedures.length === 1 && !procedures[0].procedure_name) {
        setProcedures([{ procedure_name: '', code: '', tooth_numbers: allTeeth, fee: 0, units: 1 }]);
      }
    }
  }, [autoShowForm, findingIds]);

  const loadPresets = async () => {
    // Pull both fee + procedure presets so plan rows can map to CDT catalog with prices.
    const data = await fetchAllRows<any>((from, to) => supabase.from('presets')
      .select('id, name, description, unit_price, unit, code')
      .eq('is_deleted', false)
      .in('type', ['fee', 'procedure', 'item'])
      .order('name')
      .order('id')
      .range(from, to) as any);
    setPresets((await applyProjectPrices(patientId, data)) as any);
  };

  const addProcedureRow = () => {
    setProcedures(prev => [...prev, { procedure_name: '', code: '', tooth_numbers: [], fee: 0, units: 1 }]);
  };

  const updateProcedure = (idx: number, field: keyof ProcedureItem, value: any) => {
    setProcedures(prev => prev.map((p, i) => i === idx ? { ...p, [field]: value } : p));
  };

  const applyPreset = (idx: number, presetId: string) => {
    const preset = presets.find(p => p.id === presetId);
    if (!preset) return;
    setProcedures(prev => prev.map((p, i) => i === idx ? {
      ...p,
      preset_id: preset.id,
      procedure_name: preset.name,
      code: (preset as any).code || preset.description || '',
      fee: preset.unit_price || 0,
      units: 1,
    } : p));
  };

  const removeProcedure = (idx: number) => {
    setProcedures(prev => prev.filter((_, i) => i !== idx));
  };

  const totalEstimate = procedures.reduce((s, p) => s + (p.fee * p.units), 0);

  const resetForm = () => {
    setShowForm(false);
    setEditingId(null);
    setOptionName('');
    setProcedures([{ procedure_name: '', code: '', tooth_numbers: [], fee: 0, units: 1 }]);
  };

  /** Open the form on an existing not-yet-finalised option, pre-filled. */
  const startEditing = (opt: PlanOption) => {
    setEditingId(opt.id);
    setOptionName(opt.option_name);
    setProcedures(opt.procedures.length
      ? opt.procedures.map(p => ({ ...p, tooth_numbers: p.tooth_numbers || [], units: p.units || 1, fee: p.fee || 0 }))
      : [{ procedure_name: '', code: '', tooth_numbers: [], fee: 0, units: 1 }]);
    setShowForm(true);
  };

  const saveOption = async () => {
    if (!user || !optionName.trim()) { toast.error('Give the plan option a name'); return; }
    if (procedures.filter(p => p.procedure_name.trim()).length === 0) { toast.error('Add at least one procedure'); return; }
    setSaving(true);
    const validProcedures = procedures.filter(p => p.procedure_name.trim());
    const providerId = effectiveUserId || user.id;

    if (editingId) {
      // Editing a proposal changes that proposal — it never spawns a duplicate.
      const { data, error } = await supabase.from('treatment_plan_options')
        .update({
          option_name: optionName.trim(),
          procedures: validProcedures as any,
          total_estimate: totalEstimate,
          updated_by: providerId,
        })
        .eq('id', editingId)
        .neq('status', 'finalized')
        .select('id')
        .maybeSingle();
      setSaving(false);
      if (error) { toast.error(`Could not save the changes: ${error.message}`); return; }
      if (!data) { toast.error('These changes were not saved — the plan may have been finalised meanwhile, or it is not yours to change.'); loadOptions(); return; }
      toast.success('Plan option updated');
      resetForm();
      loadOptions();
      return;
    }

    const { data, error } = await supabase.from('treatment_plan_options').insert({
      patient_id: patientId,
      finding_ids: findingIds,
      option_name: optionName.trim(),
      procedures: validProcedures as any,
      total_estimate: totalEstimate,
      status: 'proposed',
      created_by: providerId,
    }).select('id').maybeSingle();
    setSaving(false);
    if (error) { toast.error(`Could not save: ${error.message}`); return; }
    if (!data) { toast.error('The plan option was not saved — you may not have access to this project.'); return; }
    toast.success('Treatment plan option created');
    resetForm();
    loadOptions();
  };

  const finalizePlan = async (optionId: string) => {
    if (!user) return;
    const providerId = effectiveUserId || user.id;
    // Only a plan that is still a proposal can be finalised, so a second click
    // or a stale screen cannot finalise twice and create duplicate procedures.
    const { data: finalizedRow, error } = await supabase.from('treatment_plan_options').update({
      status: 'finalized', finalized_at: new Date().toISOString(), finalized_by: providerId, updated_by: providerId
    }).eq('id', optionId).eq('status', 'proposed').select('id').maybeSingle();
    if (error) { toast.error(`Could not finalise: ${error.message}`); return; }
    if (!finalizedRow) {
      toast.error('This plan is no longer a proposal — refresh to see its current state.');
      loadOptions();
      return;
    }


    // Reject other proposed options
    const otherIds = options.filter(o => o.id !== optionId && o.status === 'proposed').map(o => o.id);
    if (otherIds.length > 0) {
      await supabase.from('treatment_plan_options').update({ status: 'rejected', updated_by: providerId }).in('id', otherIds);
    }

    // Create procedure_records for the finalized plan
    const finalizedOpt = options.find(o => o.id === optionId);
    if (finalizedOpt) {
      // Only procedures that are not already on the chart for this plan are
      // created, so re-finalising after an edit never doubles the list.
      const { data: existing } = await supabase
        .from('procedure_records')
        .select('procedure_name')
        .eq('treatment_option_id', optionId)
        .neq('is_deleted', true)
        .limit(500);
      const already = new Set((existing || []).map((r: any) => String(r.procedure_name).trim().toLowerCase()));
      const procRecords = finalizedOpt.procedures
        .filter(p => p.procedure_name && !already.has(p.procedure_name.trim().toLowerCase()))
        .map(p => ({
        patient_id: patientId,
        procedure_name: p.procedure_name,
        procedure_code: p.code || null,
        tooth_numbers: p.tooth_numbers || [],
        fee: p.fee * p.units,
        status: 'planned',
        treatment_option_id: optionId,
        provider_id: providerId,
        billing_status: 'unbilled',
        preset_id: p.preset_id || null,
      }));
      if (procRecords.length > 0) {
        const { error: procError } = await supabase.from('procedure_records').insert(procRecords);
        if (procError) {
          toast.error(`The plan was finalised but the procedures could not be created: ${procError.message}`);
          loadOptions();
          return;
        }
      }
    }
    // Always tell the parent, even when this screen no longer holds the option
    // locally — otherwise the procedures list below would stay stale until a
    // manual refresh.
    onPlanFinalized?.(finalizedOpt as PlanOption);


    toast.success('Treatment plan finalized — procedures created');
    sendNotification({
      eventType: 'plan_finalized',
      placeholders: { patient_name: patientName || '', plan_name: finalizedOpt?.option_name || '' },
      link: `/patient/${patientId}`,
      patientId,
    });
    loadOptions();
  };

  const unfinalizePlan = async (optionId: string) => {
    if (!user) return;
    const providerId = effectiveUserId || user.id;
    // Work that has already begun, finished, or been charged cannot be un-done
    // by reopening the plan. Only untouched planned rows are withdrawn.
    const { data: linked, error: linkErr } = await supabase
      .from('procedure_records')
      .select('id, status, billing_status, invoice_id')
      .eq('treatment_option_id', optionId)
      .neq('is_deleted', true)
      .limit(500);
    if (linkErr) { toast.error(`Could not check the linked procedures: ${linkErr.message}`); return; }
    const touched = (linked || []).filter((p: any) =>
      p.status !== 'planned' || p.invoice_id || (p.billing_status && p.billing_status !== 'unbilled'));
    if (touched.length > 0) {
      toast.error(`This plan cannot be reopened: ${touched.length} of its procedures have already been started, completed or billed.`);
      return;
    }
    const { data: reopened, error } = await supabase.from('treatment_plan_options').update({
      status: 'proposed', finalized_at: null, finalized_by: null, updated_by: providerId
    }).eq('id', optionId).eq('status', 'finalized').select('id').maybeSingle();
    if (error) { toast.error(`Could not reopen the plan: ${error.message}`); return; }
    if (!reopened) { toast.error('This plan is no longer finalised — refresh to see its current state.'); loadOptions(); return; }
    // Withdraw the untouched planned rows so editing and re-finalising is clean.
    const plannedIds = (linked || []).map((p: any) => p.id);
    if (plannedIds.length > 0) {
      await supabase.from('procedure_records').update({ is_deleted: true }).in('id', plannedIds);
    }
    toast.success('Plan reopened for editing — its untouched planned procedures were withdrawn');
    sendNotification({
      eventType: 'plan_unfinalized',
      placeholders: { patient_name: patientName || '', plan_name: options.find(o => o.id === optionId)?.option_name || '' },
      link: `/patient/${patientId}`,
      patientId,
    });
    loadOptions();
  };

  const deleteOption = async (id: string) => {
    const { error } = await supabase.from('treatment_plan_options').update({ is_deleted: true }).eq('id', id);
    if (error) { toast.error('Failed to delete'); return; }
    setOptions(prev => prev.filter(o => o.id !== id));
    toast.success('Deleted (restorable from Archives)');
  };

  const statusColor = (s: string | null) => s === 'finalized' ? 'bg-success/15 text-success' : s === 'rejected' ? 'bg-destructive/10 text-destructive' : 'bg-info/15 text-info';

  // Get linked findings info
  const getFindingBadges = (fids: string[]) => {
    return findings.filter(f => fids.includes(f.id)).map(f => {
      const codeArr = Array.isArray(f.icd10_codes) ? f.icd10_codes : [];
      const firstCode = codeArr
        .map((c: any) => (typeof c === 'string' ? c : c?.code))
        .find(Boolean) as string | undefined;
      const { label, title } = shortDescribe(firstCode, f.finding_description, labelSources);
      return {
        id: f.id,
        teeth: f.tooth_numbers?.join(', ') || '',
        label,
        title,
      };
    });
  };

  const Wrapper = embedded ? 'div' : Card;
  const ContentWrapper = embedded ? 'div' : CardContent;

  return (
    <>
    <Wrapper className={embedded ? 'p-3 space-y-3' : ''}>
      {!embedded && (
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between">
            <CardTitle className="text-sm">Treatment Plan Options</CardTitle>
            <Button size="sm" variant="outline" onClick={() => setShowForm(!showForm)} className="gap-1 text-xs">
              <Plus className="w-3 h-3" /> New Option
            </Button>
          </div>
        </CardHeader>
      )}
      <ContentWrapper className={embedded ? 'space-y-3' : 'space-y-3'}>
        {/* Plan options on a published plan that were never quoted to the client. */}
        <UnquotedRegister patientId={patientId} onQuoted={() => loadOptions()} />
        {embedded && (
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold flex items-center gap-1"><ClipboardList className="w-3 h-3" /> Plans</p>
            <Button size="sm" variant="outline" onClick={() => setShowForm(!showForm)} className="gap-1 text-[10px] h-6">
              <Plus className="w-3 h-3" /> New
            </Button>
          </div>
        )}
        {showForm && (
          <Card className="border-primary/20 bg-primary/5 p-4 space-y-3">
            <Input className="h-8 text-xs" placeholder="Plan option name (e.g. Option A - Conservative)" value={optionName} onChange={e => setOptionName(e.target.value)} />
            
            {/* Linked findings badges */}
            {findingIds.length > 0 && (
              <div className="flex gap-1 flex-wrap">
                <span className="text-[10px] text-muted-foreground">Linked findings:</span>
                {getFindingBadges(findingIds).map(fb => (
                  <Badge key={fb.id} variant="outline" className="text-[9px]" title={fb.title}>
                    🦷 {fb.teeth} · {fb.label}
                  </Badge>
                ))}
              </div>
            )}

            <div className="space-y-2">
              <p className="text-xs font-medium">Procedures</p>
              {procedures.map((p, idx) => (
                <div key={idx} className="space-y-1">
                  {presets.length > 0 && (
                    <SearchableSelect
                      value={null}
                      onValueChange={(v) => applyPreset(idx, v)}
                      className="h-6 text-[10px] w-full sm:w-48"
                      placeholder="Choose procedure..."
                      searchPlaceholder="Search procedures…"
                      options={presets.map(pr => ({ value: pr.id, label: pr.name, hint: pr.unit_price ? `$${pr.unit_price}` : undefined }))}
                    />
                  )}
                  {/* Two-row layout: full-width name on row 1, numbers + actions on row 2.
                      Avoids clipping inside the narrow right-rail (xl col-4). */}
                  <div className="space-y-1">
                    <Input className="h-7 text-xs w-full" placeholder="Procedure name" value={p.procedure_name} onChange={e => updateProcedure(idx, 'procedure_name', e.target.value)} />
                    <div className="flex items-center gap-1">
                      <Input className="h-7 text-xs flex-[1.2] min-w-0" placeholder="Code" value={p.code} onChange={e => updateProcedure(idx, 'code', e.target.value)} />
                      <Input
                        className={`h-7 text-xs flex-1 min-w-[64px] text-right tabular-nums ${(!p.fee && p.procedure_name) ? 'border-warning/30' : ''}`}
                        type="number" inputMode="decimal" placeholder="Fee"
                        value={p.fee || ''}
                        onChange={e => updateProcedure(idx, 'fee', parseFloat(e.target.value) || 0)}
                      />
                      <Input
                        className="h-7 text-xs w-14 text-right tabular-nums"
                        type="number" inputMode="numeric" placeholder="Qty"
                        value={p.units || ''}
                        onChange={e => updateProcedure(idx, 'units', parseInt(e.target.value) || 1)}
                      />
                      <div className="text-right text-[11px] font-semibold tabular-nums min-w-[64px] px-1">
                        ${(p.fee * p.units).toLocaleString()}
                      </div>
                      <Button variant="ghost" size="icon" className="h-7 w-7 shrink-0" onClick={() => removeProcedure(idx)} aria-label="Remove row">
                        <Trash2 className="w-3 h-3" />
                      </Button>
                    </div>
                  </div>
                  {!p.fee && p.procedure_name && (
                    <p className="text-[9px] text-warning">⚠ Fee is 0. Choose a procedure or enter a price, otherwise this invoice line will be 0.</p>
                  )}
                </div>
              ))}
              <Button size="sm" variant="ghost" className="text-xs h-6" onClick={addProcedureRow}>
                <Plus className="w-2.5 h-2.5 mr-1" /> Add Procedure
              </Button>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold">Total: ${totalEstimate.toLocaleString()}</span>
              <div className="flex gap-2">
                <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={resetForm}>Cancel</Button>
                <Button size="sm" className="h-7 text-xs" onClick={saveOption} disabled={saving}>{saving ? 'Saving...' : editingId ? 'Save changes' : 'Save Option'}</Button>
              </div>
            </div>
          </Card>
        )}

        {loading && !initialLoadDone.current ? (
          <p className="text-xs text-muted-foreground animate-pulse">Loading plan options...</p>
        ) : loadError ? (
          <ReadFailure
            what="treatment plan options"
            detail={loadError}
            onRetry={() => { setLoadError(null); loadOptions(); }}
          />
        ) : options.length === 0 ? (
          <p className="text-xs text-muted-foreground text-center py-4">No treatment plan options yet. Create one based on clinical findings.</p>
        ) : (
          <div className="space-y-3">
            {options.map(opt => (
              <Card key={opt.id} data-focus-id={opt.id} className={`p-3 ${opt.status === 'rejected' ? 'opacity-50' : ''}`}>
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-medium text-sm">{opt.option_name}</span>
                    <Badge className={`text-[9px] ${statusColor(opt.status)}`}>{opt.status}</Badge>
                    {opt.option_name?.startsWith('AI · ') && (
                      <Badge variant="outline" className="text-[9px] border-primary/40 text-primary gap-0.5">✨ AI proposed · review &amp; finalise</Badge>
                    )}
                    <EditHistoryPopover entityType="plan_option" entityId={opt.id} />
                  </div>
                  <div className="flex items-center gap-1 flex-wrap justify-end">
                    {/* A proposal stays editable until it is finalised. */}
                    {opt.status !== 'finalized' && (isAdmin || opt.created_by === user?.id) && (
                      <Button size="sm" variant="outline" className="h-6 text-[10px] gap-1" onClick={() => startEditing(opt)}>
                        <Pencil className="w-3 h-3" /> Edit
                      </Button>
                    )}
                    {opt.status === 'proposed' && (
                      <Button size="sm" variant="default" className="h-6 text-[10px] gap-1" onClick={() => finalizePlan(opt.id)}>
                        <CheckCircle className="w-3 h-3" /> Finalize
                      </Button>
                    )}
                    {opt.status === 'finalized' && isAdmin && (
                      <Button size="sm" variant="outline" className="h-6 text-[10px] gap-1 text-warning" onClick={() => setPendingUnfinalizeId(opt.id)}>
                        <Undo2 className="w-3 h-3" /> Un-finalize
                      </Button>
                    )}
                    {(isAdmin || opt.created_by === user?.id) && opt.status !== 'finalized' && (
                      <Button variant="ghost" size="icon" className="h-5 w-5 text-destructive" onClick={() => setPendingDeleteId(opt.id)}>
                        <Trash2 className="w-3 h-3" />
                      </Button>
                    )}
                  </div>
                </div>
                {/* Linked findings */}
                {opt.finding_ids.length > 0 && (
                  <div className="flex gap-1 flex-wrap mb-1">
                    {getFindingBadges(opt.finding_ids).map(fb => (
                      <Badge key={fb.id} variant="secondary" className="text-[8px]">🦷 {fb.teeth}</Badge>
                    ))}
                  </div>
                )}
                {/* Procedures table */}
                <div className="text-[10px] space-y-0.5">
                  {opt.procedures.map((p, i) => (
                    <div key={i} className="flex items-center justify-between py-0.5 border-b border-border/20">
                      <div className="flex items-center gap-2">
                        <span>{p.procedure_name}</span>
                        {p.code && <Badge variant="outline" className="text-[8px] h-3">{p.code}</Badge>}
                      </div>
                      <span className="font-medium">${(p.fee * p.units).toLocaleString()} ({p.units}×${p.fee})</span>
                    </div>
                  ))}
                  <div className="flex justify-between pt-1 font-semibold text-xs">
                    <span>Total Estimate</span>
                    <span>${(opt.total_estimate ?? 0).toLocaleString()}</span>
                  </div>
                </div>
                <p className="text-[10px] text-muted-foreground mt-1">
                  {opt.creator_name} · {format(new Date(opt.created_at), 'dd/MM/yyyy HH:mm')}
                  {opt.finalized_at && ` · Finalized ${format(new Date(opt.finalized_at), 'dd/MM/yyyy HH:mm')}`}
                </p>
              </Card>
            ))}
          </div>
        )}

        {/* Consent Forms Section */}
        {patientName && (
          <div className="border-t border-border/30 pt-3 mt-3">
            <ConsentFormEditor
              patientId={patientId}
              patientName={patientName}
              doctorName={doctorName || ''}
              patientAge={patientAge || ''}
            />
          </div>
        )}
      </ContentWrapper>
    </Wrapper>
    <ConfirmDialog
      open={!!pendingUnfinalizeId}
      onOpenChange={(o) => !o && setPendingUnfinalizeId(null)}
      title="Reopen this plan for editing?"
      description="Only procedures that have not been started, completed or billed are withdrawn. If any have, the plan stays finalised."
      confirmLabel="Un-finalize"
      onConfirm={async () => { if (pendingUnfinalizeId) await unfinalizePlan(pendingUnfinalizeId); setPendingUnfinalizeId(null); }}
    />
    <ConfirmDialog
      open={!!pendingDeleteId}
      onOpenChange={(o) => !o && setPendingDeleteId(null)}
      title="Delete this plan option?"
      description="The option will be moved to Archives and can be restored later."
      confirmLabel="Delete"
      destructive
      onConfirm={async () => { if (pendingDeleteId) await deleteOption(pendingDeleteId); setPendingDeleteId(null); }}
    />
    </>
  );
}
