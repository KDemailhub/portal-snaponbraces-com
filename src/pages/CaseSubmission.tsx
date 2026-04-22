import { useState, useEffect, useRef } from 'react';
import { formatDateTime } from '@/lib/utils';
import { useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '@/hooks/useAuth';
import { useRole } from '@/hooks/useRole';
import { useUserScope } from '@/hooks/useUserScope';
import { supabase } from '@/integrations/supabase/client';
import { getCompanyPeers } from '@/lib/company-scope';
import Header from '@/components/Header';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import { toast } from 'sonner';
import { FileUp, X, Loader2, ArrowLeft, FileText, Image, Film, Music, Box, CheckCircle2, XCircle, Play, Pause, CircleCheck, Ban, ExternalLink, Download, UserPlus, Trash2, Plus, Hash, Library } from 'lucide-react';
import { logAction } from '@/lib/audit';
import { sendNotification } from '@/lib/notifications';
import { FileAttachment, Preset, CaseRequest } from '@/types';
import FilePreviewModal from '@/components/FilePreviewModal';
import ToothChartSelector, { ToothSelection } from '@/components/ToothChartSelector';
import ServicePickerGrid from '@/components/case-submission/ServicePickerGrid';
import OrderSummaryRail from '@/components/case-submission/OrderSummaryRail';
import UnifiedToothChart, { ToothChartMap } from '@/components/case-submission/UnifiedToothChart';
import CaseTemplatePicker, { TemplateApply } from '@/components/case-submission/CaseTemplatePicker';
import CaseItemEditor, { CaseItemDraft } from '@/components/case-submission/CaseItemEditor';
import { getItemSpec } from '@/lib/item-spec';
import { convertCaseToProject } from '@/lib/case-conversion';
import { resolveCrmContacts } from '@/lib/crm-resolve';
import { mergeUserIds, parseAssignmentSelection } from '@/lib/case-assignment';
import { AssigneeOption, formatAssigneeLabel, loadAssignableProfiles } from '@/lib/assignee-options';
import { format, formatDistanceToNow } from 'date-fns';
import AssetPickerDialog from '@/components/AssetPickerDialog';
import TagSelector from '@/components/TagSelector';
import DraftsTray from '@/components/case-submission/DraftsTray';
import VoiceCaseCapture, { ExtractedCase } from '@/components/case-submission/VoiceCaseCapture';
import PageDropZone from '@/components/case-submission/PageDropZone';
import PatientResolver from '@/components/case-submission/PatientResolver';
import { useDraftAutosave } from '@/hooks/useDraftAutosave';
import { Check, Cloud, CloudOff, Loader2 as Loader2Icon, Sparkles } from 'lucide-react';

export default function CaseSubmission() {
  const { id } = useParams();
  const { user } = useAuth();
  const { isAdmin, loading: roleLoading } = useRole();
  const { allowedClinics, allowedDoctors, allowedLabs, allowedCompanies, canAccessPatient, loading: scopeLoading } = useUserScope();
  const navigate = useNavigate();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [presets, setPresets] = useState<Preset[]>([]);
  const [presetsReady, setPresetsReady] = useState(false);
  const [caseData, setCaseData] = useState<CaseRequest | null>(null);
  const [isViewMode, setIsViewMode] = useState(false);
  const [formData, setFormData] = useState({
    patient_name: '', patient_age: '', patient_sex: 'male',
    request_type: '', request_name: '', notes: '', status: 'draft',
    clinic_name: '', doctor_name: '', lab_name: '', company_name: '',
  });
  const [existingAttachments, setExistingAttachments] = useState<FileAttachment[]>([]);
  const [files, setFiles] = useState<File[]>([]);
  const [previewFile, setPreviewFile] = useState<{ name: string; url: string; type: string; size: number } | null>(null);
  const [assetPickerOpen, setAssetPickerOpen] = useState(false);
  const [fileTags, setFileTags] = useState<Map<number, string[]>>(new Map());

  // Rules-driven case-request items (one row per service)
  const [items, setItems] = useState<CaseItemDraft[]>([]);
  const [billingDiscountPct, setBillingDiscountPct] = useState<number>(0);
  const [billingTaxPct, setBillingTaxPct] = useState<number>(0);
  const [unifiedToothChart, setUnifiedToothChart] = useState<ToothChartMap>({});

  // Existing patient search for linking
  const [patientSearch, setPatientSearch] = useState('');
  const [patientResults, setPatientResults] = useState<{ id: string; patient_name: string; patient_id_label?: string | null; doctor_name: string | null; clinic_name: string | null; lab_name?: string | null; company_name?: string | null }[]>([]);
  const [selectedPatientId, setSelectedPatientId] = useState<string | null>(null);
  const [patientSearchFocused, setPatientSearchFocused] = useState(false);
  const [patientSearching, setPatientSearching] = useState(false);

  // Settings entities for dropdowns
  const [settingsEntities, setSettingsEntities] = useState<{ entity_name: string; entity_type: string }[]>([]);
  const [allProfiles, setAllProfiles] = useState<AssigneeOption[]>([]);
  const [assignedPrimaryUserId, setAssignedPrimaryUserId] = useState<string | null>(null);
  const [assignedSecondaryUserIds, setAssignedSecondaryUserIds] = useState<string[]>([]);
  const lastSyncedRequestType = useRef('');
  const itemIdCounter = useRef(0);
  const loadedCaseId = useRef<string | null>(null);
  const autoFilledScope = useRef(false);
  const presetsRef = useRef<Preset[]>([]);

  /** Build a fresh CaseItemDraft from a preset, applying spec defaults. */
  const buildItemFromPreset = (preset: Preset, sortOrder = 0): CaseItemDraft => {
    const spec = getItemSpec(preset);
    const defaultParams: Record<string, any> = {};
    ((preset as any).fields as any[] | undefined)?.forEach((f: any) => {
      if (f.default !== undefined) defaultParams[f.label] = f.default;
    });
    return {
      id: `it-${itemIdCounter.current++}-${Date.now()}`,
      presetId: preset.id,
      itemCode: spec.code,
      name: preset.name,
      qty: spec.qty_rule.kind === 'fixed' ? (spec.qty_rule.value ?? 1) : 1,
      rate: preset.fee_usd ?? preset.unit_price ?? 0,
      unit: spec.billing.unit,
      archScope: null,
      toothSelection: [],
      parameters: defaultParams,
      notes: '',
      sortOrder,
    };
  };

  const patchItem = (id: string, patch: Partial<CaseItemDraft>) => {
    setItems(prev => prev.map(it => it.id === id ? { ...it, ...patch } : it));
  };

  const removeItem = (id: string) => {
    setItems(prev => prev.filter(it => it.id !== id).map((it, i) => ({ ...it, sortOrder: i })));
  };

  const duplicateItem = (id: string) => {
    setItems(prev => {
      const idx = prev.findIndex(it => it.id === id);
      if (idx < 0) return prev;
      const clone: CaseItemDraft = {
        ...prev[idx],
        id: `it-${itemIdCounter.current++}-${Date.now()}`,
      };
      const next = [...prev.slice(0, idx + 1), clone, ...prev.slice(idx + 1)];
      return next.map((it, i) => ({ ...it, sortOrder: i }));
    });
  };

  /** Toggle a service preset on/off (used by ServicePickerGrid). */
  const toggleServicePreset = (preset: Preset) => {
    setItems(prev => {
      const exists = prev.find(it => it.presetId === preset.id);
      if (exists) return prev.filter(it => it.id !== exists.id).map((it, i) => ({ ...it, sortOrder: i }));
      return [...prev, buildItemFromPreset(preset, prev.length)];
    });
  };

  /**
   * Hydrate from a case template — adds resolved services (no duplicates by presetId)
   * and applies billing overrides if the manifest provides them.
   */
  const applyCaseTemplate = (applied: TemplateApply) => {
    setItems(prev => {
      const existingPresetIds = new Set(prev.map(it => it.presetId).filter(Boolean));
      const additions: CaseItemDraft[] = [];
      applied.services.forEach((s, i) => {
        if (existingPresetIds.has(s.presetId)) return;
        const preset = presetsRef.current.find(p => p.id === s.presetId);
        if (!preset) return;
        const draft = buildItemFromPreset(preset, prev.length + additions.length);
        draft.qty = s.qty || draft.qty;
        draft.rate = s.fee || draft.rate;
        additions.push(draft);
      });
      return [...prev, ...additions];
    });
    if (typeof applied.discountPct === 'number') setBillingDiscountPct(applied.discountPct);
    if (typeof applied.taxPct === 'number') setBillingTaxPct(applied.taxPct);
    toast.success(`Loaded "${applied.templateName}" — ${applied.services.length} service(s) added`);
  };

  // Effect 1: Load presets and settings entities (run ONCE on mount)
  useEffect(() => {
    supabase.from('presets').select('*').order('name').then(({ data }) => {
      const p = (data || []) as unknown as Preset[];
      presetsRef.current = p;
      setPresets(p);
      setPresetsReady(true);
    });
    supabase.from('settings_entities').select('entity_name, entity_type').eq('is_deleted', false).order('entity_name').then(({ data }) => {
      setSettingsEntities(data || []);
    });

  }, []);

  useEffect(() => {
    if (roleLoading) return;

    let isActive = true;
    loadAssignableProfiles(user?.id, isAdmin).then((profiles) => {
      if (isActive) setAllProfiles(profiles);
    });

    return () => {
      isActive = false;
    };
  }, [user?.id, isAdmin, roleLoading]);

  // Effect 2: Auto-fill for single-assignment non-admin users (run once when scope loads)
  useEffect(() => {
    if (scopeLoading || isAdmin || id || autoFilledScope.current) return;
    autoFilledScope.current = true;
    setFormData(prev => {
      const updates: Partial<typeof prev> = {};
      if (allowedClinics && allowedClinics.length === 1) updates.clinic_name = allowedClinics[0];
      if (allowedDoctors && allowedDoctors.length === 1) updates.doctor_name = allowedDoctors[0];
      if (allowedLabs && allowedLabs.length === 1) updates.lab_name = allowedLabs[0];
      if (allowedCompanies && allowedCompanies.length === 1) updates.company_name = allowedCompanies[0];
      if (Object.keys(updates).length === 0) return prev;
      return { ...prev, ...updates };
    });
  }, [scopeLoading, isAdmin, id, allowedClinics, allowedDoctors, allowedLabs, allowedCompanies]);

  // Effect 3: Load existing case data (run once per case ID)
  useEffect(() => {
    if (!id || id === loadedCaseId.current) return;
    loadedCaseId.current = id;
    supabase.from('case_requests').select('*').eq('id', id).single().then(({ data }) => {
      if (data) {
        const typed = data as unknown as CaseRequest;
        const savedDynamic = ((typed.dynamic_data || {}) as Record<string, any>);
        const savedAssignments = parseAssignmentSelection(savedDynamic);
        const savedWorkOrderForms = savedDynamic.work_order_forms && typeof savedDynamic.work_order_forms === 'object'
          ? savedDynamic.work_order_forms as Record<string, Record<string, any>>
          : null;
        const legacyDynamic = { ...savedDynamic };
        delete legacyDynamic.work_order_forms;
        const legacyToothChart = Array.isArray(legacyDynamic.tooth_chart) ? legacyDynamic.tooth_chart : undefined;
        delete legacyDynamic.tooth_chart;
        delete legacyDynamic.company_name;
        // Restore billing-overrides (discount/tax %) if previously saved
        if (savedDynamic.billing_overrides && typeof savedDynamic.billing_overrides === 'object') {
          setBillingDiscountPct(Number(savedDynamic.billing_overrides.discount_pct) || 0);
          setBillingTaxPct(Number(savedDynamic.billing_overrides.tax_pct) || 0);
        }
        delete legacyDynamic.billing_overrides;

        // Restore unified tooth-chart (new shape) or migrate from legacy/per-WO ToothSelection[]
        if (savedDynamic.tooth_chart_unified && typeof savedDynamic.tooth_chart_unified === 'object') {
          setUnifiedToothChart(savedDynamic.tooth_chart_unified as ToothChartMap);
        } else {
          const migrated: ToothChartMap = {};
          const ingestSelections = (sels: any[]) => {
            sels.forEach((s: any) => {
              const flag = (s.workType || '').toLowerCase().includes('extract')
                ? 'extraction'
                : (s.workType || '').toLowerCase().includes('implant')
                ? 'extraction'
                : 'restoration';
              (s.teeth || []).forEach((t: string) => {
                const existing = migrated[t]?.flags || [];
                migrated[t] = { flags: existing.includes(flag as any) ? existing : [...existing, flag as any] };
              });
            });
          };
          if (legacyToothChart) ingestSelections(legacyToothChart);
          if (savedWorkOrderForms) {
            Object.values(savedWorkOrderForms).forEach((wf: any) => {
              if (Array.isArray(wf?.tooth_chart)) ingestSelections(wf.tooth_chart);
            });
          }
          if (Object.keys(migrated).length > 0) setUnifiedToothChart(migrated);
        }
        delete legacyDynamic.tooth_chart_unified;

        setCaseData(typed);
        setFormData({
          patient_name: data.patient_name || '', patient_age: data.patient_age?.toString() || '',
          patient_sex: data.patient_sex || 'male', request_type: data.request_type || '',
          request_name: (data as any).request_name || '',
          notes: data.notes || '', status: data.status || 'draft',
          clinic_name: data.clinic_name || '', doctor_name: data.doctor_name || '', lab_name: data.lab_name || '',
          company_name: savedDynamic.company_name || '',
        });
        setExistingAttachments((data.attachments as unknown as FileAttachment[]) || []);
        setSelectedPatientId(data.patient_id || null);
        lastSyncedRequestType.current = data.request_type || '';
        const currentPresets = presetsRef.current;

        // Load structured items from case_request_items (preferred) with legacy fallback
        supabase.from('case_request_items').select('*').eq('case_request_id', id).order('sort_order').then(({ data: rows }) => {
          if (rows && rows.length > 0) {
            const loaded: CaseItemDraft[] = rows.map((r: any, idx: number) => ({
              id: `it-${itemIdCounter.current++}-${r.id}`,
              presetId: r.preset_id || '',
              itemCode: r.item_code || '',
              name: r.item_name,
              qty: Number(r.qty) || 1,
              rate: Number(r.rate) || 0,
              unit: r.unit || undefined,
              archScope: (r.arch_scope as any) || null,
              toothSelection: Array.isArray(r.tooth_selection) ? r.tooth_selection.map(String) : [],
              parameters: (r.parameters && typeof r.parameters === 'object') ? r.parameters : {},
              notes: r.notes || '',
              sortOrder: r.sort_order ?? idx,
            }));
            setItems(loaded);
            return;
          }
          // Legacy fallback — synthesize from request_items + work_order_forms
          const legacyItems = (((data as any).request_items as any[]) || []);
          if (legacyItems.length > 0) {
            const loaded: CaseItemDraft[] = legacyItems.map((it: any, idx: number) => {
              const preset = currentPresets.find(p => p.id === it.preset_id) ||
                currentPresets.find(p => p.category === 'request_type' && p.name === it.request_type);
              const draft = preset
                ? buildItemFromPreset(preset, idx)
                : {
                    id: `it-${itemIdCounter.current++}-leg-${idx}`,
                    presetId: '', itemCode: '', name: it.request_type || 'Item',
                    qty: 1, rate: 0, archScope: null, toothSelection: [], parameters: {}, notes: '', sortOrder: idx,
                  } as CaseItemDraft;
              draft.qty = Number(it.qty) || draft.qty;
              draft.rate = Number(it.rate) || draft.rate;
              if (savedWorkOrderForms?.[draft.id]) draft.parameters = savedWorkOrderForms[draft.id];
              return draft;
            });
            setItems(loaded);
          } else if (data.request_type) {
            const preset = currentPresets.find(p => p.category === 'request_type' && p.name === data.request_type);
            if (preset) setItems([buildItemFromPreset(preset, 0)]);
          }
        });

        setAssignedPrimaryUserId(savedAssignments.primaryUserId);
        setAssignedSecondaryUserIds(savedAssignments.secondaryUserIds);
        if (data.status !== 'draft') {
          setIsViewMode(true);
        }
      }
    });
  }, [id]);

  useEffect(() => {
    const syncAssignments = async () => {
      const crm = await resolveCrmContacts({
        clinic_name: formData.clinic_name || null,
        doctor_name: formData.doctor_name || null,
        lab_name: formData.lab_name || null,
        company_name: formData.company_name || null,
      });

      if (!assignedPrimaryUserId && crm.primaryUserId) {
        setAssignedPrimaryUserId(crm.primaryUserId);
      }

      const mergedSecondary = mergeUserIds(assignedSecondaryUserIds, crm.entityCircleUserIds, formData.doctor_name ? null : user?.id || null)
        .filter(userId => userId !== (assignedPrimaryUserId || crm.primaryUserId));
      setAssignedSecondaryUserIds(mergedSecondary);
    };

    if (!formData.clinic_name && !formData.doctor_name && !formData.lab_name && !formData.company_name) return;
    syncAssignments();
  }, [formData.clinic_name, formData.doctor_name, formData.lab_name, formData.company_name]);

  const profileLabel = formatAssigneeLabel;

  // Auto-sync: when request_type scalar changes (legacy entry point), append it to items as a new draft.
  useEffect(() => {
    if (!formData.request_type || formData.request_type === 'Other') return;
    if (formData.request_type === lastSyncedRequestType.current) return;
    if (!presetsReady) return;
    lastSyncedRequestType.current = formData.request_type;
    setItems(prev => {
      const preset = presetsRef.current.find(p => p.category === 'request_type' && p.name === formData.request_type);
      if (!preset) return prev;
      if (prev.some(it => it.presetId === preset.id)) return prev;
      return [...prev, buildItemFromPreset(preset, prev.length)];
    });
  }, [formData.request_type, presetsReady]);

  // Patient search (RBAC-scoped) — show dropdown on focus, filter as user types
  useEffect(() => {
    if (!patientSearchFocused) { setPatientResults([]); setPatientSearching(false); return; }
    setPatientSearching(true);
    const t = setTimeout(async () => {
      let query = supabase.from('patients').select('id, patient_name, patient_id_label, doctor_name, clinic_name, lab_name, company_name, user_id, primary_user_id, secondary_user_id');
      if (patientSearch.length >= 1) {
        query = query.or(`patient_name.ilike.%${patientSearch}%,patient_id_label.ilike.%${patientSearch}%`);
      }
      const { data } = await query.limit(20);
      const results = (data || []).filter(p => canAccessPatient(p));
      setPatientResults(results.slice(0, 10));
      setPatientSearching(false);
    }, 200);
    return () => clearTimeout(t);
  }, [patientSearch, patientSearchFocused, canAccessPatient]);

  const selectExistingPatient = async (p: typeof patientResults[0]) => {
    setSelectedPatientId(p.id);
    // Fetch full patient data including age and sex for auto-population
    const { data: fullPatient } = await supabase.from('patients').select('patient_name, doctor_name, clinic_name, lab_name, company_name, patient_age, patient_sex').eq('id', p.id).single();
    if (fullPatient) {
      setFormData(prev => ({
        ...prev,
        patient_name: fullPatient.patient_name || prev.patient_name,
        doctor_name: fullPatient.doctor_name || prev.doctor_name,
        clinic_name: fullPatient.clinic_name || prev.clinic_name,
        lab_name: fullPatient.lab_name || prev.lab_name,
        company_name: fullPatient.company_name || prev.company_name,
        patient_age: fullPatient.patient_age?.toString() || prev.patient_age,
        patient_sex: fullPatient.patient_sex || prev.patient_sex,
      }));
    } else {
      setFormData(prev => ({
        ...prev,
        patient_name: p.patient_name,
        doctor_name: p.doctor_name || prev.doctor_name,
        clinic_name: p.clinic_name || prev.clinic_name,
        lab_name: p.lab_name || prev.lab_name,
        company_name: p.company_name || prev.company_name,
      }));
    }
    setPatientSearch('');
    setPatientResults([]);
    setPatientSearchFocused(false);
  };

  // Track current draft id (URL param or newly-created by autosave)
  const [autosaveCaseId, setAutosaveCaseId] = useState<string | null>(id || null);
  useEffect(() => { setAutosaveCaseId(id || null); }, [id]);
  const [draftRefreshKey, setDraftRefreshKey] = useState(0);

  const buildDraftPayload = () => ({
    patient_name: formData.patient_name,
    patient_age: formData.patient_age ? parseInt(formData.patient_age) : null,
    patient_sex: formData.patient_sex,
    request_type: formData.request_type || (items[0]?.name ?? ''),
    request_name: formData.request_name,
    notes: formData.notes,
    clinic_name: formData.clinic_name,
    doctor_name: formData.doctor_name,
    lab_name: formData.lab_name,
    attachments: existingAttachments,
    patient_id: selectedPatientId,
    // Legacy mirror for back-compat readers
    request_items: items.map(it => ({
      request_type: it.name, qty: it.qty, rate: it.rate, preset_id: it.presetId,
    })),
    dynamic_data: {
      ...(Object.keys(unifiedToothChart).length > 0
        ? { tooth_chart_unified: unifiedToothChart }
        : {}),
      ...(billingDiscountPct || billingTaxPct
        ? { billing_overrides: { discount_pct: billingDiscountPct, tax_pct: billingTaxPct } }
        : {}),
    },
  });

  const { status: autosaveStatus, savedAt, scheduleSave } = useDraftAutosave({
    enabled: !isViewMode,
    caseId: autosaveCaseId,
    userId: user?.id || null,
    getPayload: buildDraftPayload,
    onCreated: (newId) => { setAutosaveCaseId(newId); setDraftRefreshKey(k => k + 1); },
    delay: 2000,
  });

  useEffect(() => {
    if (isViewMode) return;
    scheduleSave();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [formData, existingAttachments, selectedRequestTypes, dynamicFormData, selectedPatientId, billingDiscountPct, billingTaxPct, unifiedToothChart]);

  useEffect(() => {
    if (autosaveStatus === 'saved') setDraftRefreshKey(k => k + 1);
  }, [autosaveStatus, savedAt]);

  const handleVoiceExtracted = (data: ExtractedCase) => {
    setFormData(prev => ({
      ...prev,
      patient_name: data.patient_name || prev.patient_name,
      patient_age: data.patient_age ? String(data.patient_age) : prev.patient_age,
      patient_sex: data.patient_sex || prev.patient_sex,
      request_type: data.request_type || prev.request_type,
      notes: [data.chief_complaint, data.notes].filter(Boolean).join('\n\n') || prev.notes,
      clinic_name: data.clinic_name || prev.clinic_name,
      doctor_name: data.doctor_name || prev.doctor_name,
    }));
  };

  const autoTagImage = async (publicUrl: string, attachmentIndex: number) => {
    try {
      const { data, error } = await supabase.functions.invoke('auto-tag-image', {
        body: { image_url: publicUrl },
      });
      if (error || !data?.tag) return;
      setFileTags(prev => {
        const next = new Map(prev);
        const key = -(attachmentIndex + 1);
        const existing = next.get(key) || [];
        if (!existing.includes(data.tag)) next.set(key, [...existing, data.tag]);
        return next;
      });
    } catch (e) { console.warn('auto-tag failed', e); }
  };

  const handlePageDrop = async (dropped: File[]) => {
    if (!user || isViewMode) return;
    toast.loading(`Uploading ${dropped.length} file${dropped.length > 1 ? 's' : ''}…`, { id: 'drop-upload' });
    const newAttachments: FileAttachment[] = [];
    for (const file of dropped) {
      try {
        const path = `${user.id}/case-requests/${Date.now()}_${file.name}`;
        const { error: upErr } = await supabase.storage.from('case-files').upload(path, file);
        if (upErr) { console.error(upErr); continue; }
        const { data: urlData } = supabase.storage.from('case-files').getPublicUrl(path);
        newAttachments.push({ name: file.name, url: urlData.publicUrl, type: file.type, size: file.size });
      } catch (e) { console.error(e); }
    }
    if (newAttachments.length === 0) {
      toast.error('Upload failed', { id: 'drop-upload' });
      return;
    }
    const baseIndex = existingAttachments.length;
    setExistingAttachments(prev => [...prev, ...newAttachments]);
    toast.success(`Attached ${newAttachments.length} file${newAttachments.length > 1 ? 's' : ''}`, { id: 'drop-upload' });
    newAttachments.forEach((att, i) => {
      if (att.type.startsWith('image/')) autoTagImage(att.url, baseIndex + i);
    });
  };

  const knownRequestTypes = presets.filter(p => p.category === 'request_type').map(p => p.name);

  const SaveIndicator = () => {
    if (isViewMode) return null;
    if (autosaveStatus === 'saving') return (
      <span className="text-xs text-muted-foreground flex items-center gap-1"><Loader2Icon className="h-3 w-3 animate-spin" />Saving…</span>
    );
    if (autosaveStatus === 'error') return (
      <span className="text-xs text-destructive flex items-center gap-1"><CloudOff className="h-3 w-3" />Save failed</span>
    );
    if (autosaveStatus === 'saved' && savedAt) return (
      <span className="text-xs text-muted-foreground flex items-center gap-1"><Cloud className="h-3 w-3" />Saved {formatDistanceToNow(savedAt, { addSuffix: true })}</span>
    );
    return null;
  };

  const handleSubmit = async (isSubmitted: boolean) => {
    if (isSubmitting || !user) return;
    if (!formData.patient_name || !formData.request_type) {
      toast.error('Please fill required fields'); return;
    }
    setIsSubmitting(true);
    try {
      const attachments = [...existingAttachments];
      for (const file of files) {
        const path = `${user.id}/case-requests/${Date.now()}_${file.name}`;
        const { error: uploadError } = await supabase.storage.from('case-files').upload(path, file);
        if (uploadError) {
          toast.error(`Upload failed: ${file.name}`);
          setIsSubmitting(false);
          return;
        }
        const { data: urlData } = supabase.storage.from('case-files').getPublicUrl(path);
        attachments.push({ name: file.name, url: urlData.publicUrl, type: file.type, size: file.size });
      }

      // Build request_items from selectedRequestTypes
      const requestItems = selectedRequestTypes.map(rt => ({
        request_type: rt.name,
        qty: rt.qty,
        rate: rt.fee,
        preset_id: rt.presetId,
      }));

      const cleanedWorkOrderForms = Object.fromEntries(
        Object.entries(dynamicFormData)
          .map(([formKey, values]) => {
            const cleanedValues = Object.fromEntries(
              Object.entries(values || {}).filter(([, value]) => {
                if (Array.isArray(value)) return value.length > 0;
                return value !== '' && value !== null && value !== undefined;
              }),
            );
            return [formKey, cleanedValues];
          })
          .filter(([, values]) => Object.keys(values).length > 0),
      );

      const payload: any = {
        patient_name: formData.patient_name,
        patient_age: formData.patient_age ? parseInt(formData.patient_age) : null,
        patient_sex: formData.patient_sex,
        request_type: formData.request_type,
        request_name: formData.request_name || formData.patient_name,
        request_items: requestItems.length > 0 ? requestItems : null,
        notes: formData.notes,
        attachments: attachments as any,
        status: isSubmitted ? 'pending' : 'draft',
        user_id: user.id,
        is_submitted: isSubmitted,
        clinic_name: formData.clinic_name,
        doctor_name: formData.doctor_name,
        lab_name: formData.lab_name,
        patient_id: selectedPatientId,
        work_order_type: formData.request_type || null,
        dynamic_data: {
          ...(formData.company_name ? { company_name: formData.company_name } : {}),
          ...(assignedPrimaryUserId ? { primary_user_id: assignedPrimaryUserId } : {}),
          ...(assignedSecondaryUserIds.length > 0 ? { secondary_user_ids: assignedSecondaryUserIds } : {}),
          ...(Object.keys(cleanedWorkOrderForms).length > 0 ? { work_order_forms: cleanedWorkOrderForms } : {}),
          ...(Object.keys(unifiedToothChart).length > 0 ? { tooth_chart_unified: unifiedToothChart } : {}),
          ...(billingDiscountPct || billingTaxPct
            ? { billing_overrides: { discount_pct: billingDiscountPct, tax_pct: billingTaxPct } }
            : {}),
        } as any,
      };

      let saveError: any = null;
      if (id) {
        const { error } = await supabase.from('case_requests').update(payload).eq('id', id);
        saveError = error;
      } else {
        const { error } = await supabase.from('case_requests').insert(payload);
        saveError = error;
      }

      if (saveError) {
        toast.error('Failed to save case request');
        console.error('Save error:', saveError);
        setIsSubmitting(false);
        return;
      }

      if (isSubmitted) {
        await logAction({
          action: 'Submit Case Request', target_type: 'case_request',
          target_id: id || 'new', target_name: formData.patient_name,
          user_id: user.id, user_name: user.email || '',
          details: 'Case request submitted for review.',
        });
      }

      toast.success(isSubmitted ? 'Case submitted!' : 'Draft saved!');
      navigate('/submitted-cases');
    } catch (error) {
      toast.error('Failed to submit case');
      console.error(error);
    } finally { setIsSubmitting(false); }
  };

  const updateStatus = async (newStatus: CaseRequest['status']) => {
    if (!id || !user || !caseData) return;
    const historyEntry = {
      id: crypto.randomUUID(),
      action: `Status changed to ${newStatus}`,
      user_name: user?.email || 'Admin',
      created_at: new Date().toISOString(),
    };
    const currentHistory = (caseData?.history || []) as any[];

    // If accepting, use shared conversion utility
    let patientIdToLink = caseData.patient_id || selectedPatientId;
    if (newStatus === 'accepted') {
      const result = await convertCaseToProject(caseData, presets, user.id);
      if (result) {
        patientIdToLink = result.patientId;
        toast.success('Project, phase, plan, and draft invoice created');
        navigate(`/patient/${result.patientId}`);
      } else {
        toast.error('Failed to convert case to project');
        return;
      }
    }

    const { error } = await supabase.from('case_requests').update({
      status: newStatus,
      history: [...currentHistory, historyEntry] as any,
      patient_id: patientIdToLink || null,
    }).eq('id', id);
    if (!error) {
      setCaseData(prev => prev ? { ...prev, status: newStatus, patient_id: patientIdToLink || undefined, history: [...currentHistory, historyEntry] } : prev);
      if (newStatus !== 'accepted') toast.success(`Case ${newStatus.replace('_', ' ')}`);

      await logAction({
        action: `Case ${newStatus.replace('_', ' ')}`, target_type: 'case_request',
        target_id: id, target_name: caseData?.patient_name || '',
        user_id: user.id, user_name: user.email || '',
        details: `Case request status changed to ${newStatus}`,
        old_value: caseData?.status, new_value: newStatus,
      });

      if (caseData?.user_id && caseData.user_id !== user.id) {
        await sendNotification({
          userId: caseData.user_id,
          eventType: `case_${newStatus}`,
          placeholders: { patient_name: caseData.patient_name, case_status: newStatus },
          link: `/case-submission/${id}`,
        });
      }
    }
  };

  const getFileIcon = (type: string) => {
    if (type.startsWith('image/')) return <Image className="w-4 h-4 text-blue-500" />;
    if (type.startsWith('video/')) return <Film className="w-4 h-4 text-purple-500" />;
    if (type.startsWith('audio/')) return <Music className="w-4 h-4 text-green-500" />;
    if (type.includes('pdf')) return <FileText className="w-4 h-4 text-red-500" />;
    if (type.includes('stl') || type.includes('model')) return <Box className="w-4 h-4 text-orange-500" />;
    return <FileText className="w-4 h-4 text-muted-foreground" />;
  };

  const formatSize = (bytes: number) => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  const statusColor = (s: string) => {
    const map: Record<string, string> = {
      draft: 'bg-muted text-muted-foreground', pending: 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-400',
      accepted: 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400',
      rejected: 'bg-destructive/10 text-destructive', in_progress: 'bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-400',
      on_hold: 'bg-orange-100 text-orange-800 dark:bg-orange-900/30 dark:text-orange-400',
      completed: 'bg-primary/10 text-primary', discarded: 'bg-destructive/10 text-destructive',
    };
    return map[s] || 'bg-muted text-muted-foreground';
  };

  const getScopedEntities = (type: string, allowed: string[] | null | undefined) => {
    if (isAdmin) {
      // Admin sees all entities from settings_entities for this type
      const typed = settingsEntities.filter(entity => entity.entity_type === type);
      return Array.from(new Map(typed.map(entity => [entity.entity_name, entity])).values());
    }
    // Non-admin: show entities from their assignments directly
    // This ensures users see their assigned entities even if not in settings_entities
    if (!allowed || allowed.length === 0) return [];
    return allowed.map(name => ({ entity_name: name, entity_type: type }));
  };

  const doctorEntities = getScopedEntities('doctor', allowedDoctors);
  const clinicEntities = getScopedEntities('clinic', allowedClinics);
  const labEntities = getScopedEntities('lab', allowedLabs);
  const companyEntities = getScopedEntities('company', allowedCompanies);

  // ─── VIEW MODE (submitted case detail) ───
  if (isViewMode && caseData) {
    const allAttachments = caseData.attachments || [];
    const history = (caseData.history || []) as { id: string; action: string; user_name: string; created_at: string }[];

    return (
      <div className="min-h-screen bg-background">
        <Header title="Case Detail" leftActions={
          <Button variant="ghost" size="icon" onClick={() => navigate('/submitted-cases')}><ArrowLeft className="w-4 h-4" /></Button>
        } />
        <main className="container mx-auto px-4 py-6 max-w-3xl space-y-4">
          {/* Status + Actions Header */}
          <Card>
            <CardContent className="p-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2 className="text-lg font-bold">{caseData.patient_name}</h2>
                    <Badge className={statusColor(caseData.status)}>{caseData.status.replace('_', ' ')}</Badge>
                    {(caseData as any).display_id && (
                      <span className="text-xs font-mono text-muted-foreground">{(caseData as any).display_id}</span>
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Submitted {formatDistanceToNow(new Date(caseData.created_at), { addSuffix: true })}
                    {' • '}{caseData.request_type}
                    {caseData.doctor_name && ` • Dr. ${caseData.doctor_name}`}
                    {caseData.clinic_name && ` • ${caseData.clinic_name}`}
                  </p>
                  {caseData.patient_id && (
                    <Button variant="link" size="sm" className="h-auto p-0 text-xs text-primary" onClick={() => navigate(`/patient/${caseData.patient_id}`)}>
                      View linked project →
                    </Button>
                  )}
                </div>

                {isAdmin && (
                  <div className="flex flex-wrap gap-1">
                    {caseData.status === 'pending' && (
                      <>
                        <Button size="sm" variant="outline" className="text-green-600 border-green-200" onClick={() => updateStatus('accepted')}>
                          <CheckCircle2 className="w-3.5 h-3.5 mr-1" /> Accept
                        </Button>
                        <Button size="sm" variant="outline" className="text-destructive border-destructive/30" onClick={() => updateStatus('rejected')}>
                          <XCircle className="w-3.5 h-3.5 mr-1" /> Reject
                        </Button>
                      </>
                    )}
                    {caseData.status === 'accepted' && (
                      <Button size="sm" variant="outline" className="text-blue-600" onClick={() => updateStatus('in_progress')}>
                        <Play className="w-3.5 h-3.5 mr-1" /> Start
                      </Button>
                    )}
                    {(caseData.status === 'in_progress' || caseData.status === 'accepted') && (
                      <Button size="sm" variant="outline" className="text-orange-500" onClick={() => updateStatus('on_hold')}>
                        <Pause className="w-3.5 h-3.5 mr-1" /> Hold
                      </Button>
                    )}
                    {(caseData.status === 'in_progress' || caseData.status === 'on_hold') && (
                      <Button size="sm" variant="outline" className="text-primary" onClick={() => updateStatus('completed')}>
                        <CircleCheck className="w-3.5 h-3.5 mr-1" /> Done
                      </Button>
                    )}
                    {!['discarded', 'completed'].includes(caseData.status) && (
                      <Button size="sm" variant="outline" className="text-destructive" onClick={() => updateStatus('discarded')}>
                        <Ban className="w-3.5 h-3.5 mr-1" /> Discard
                      </Button>
                    )}
                    {!caseData.patient_id && ['accepted', 'in_progress', 'completed'].includes(caseData.status) && (
                      <Button size="sm" variant="outline" className="text-primary" onClick={async () => {
                        const result = await convertCaseToProject(caseData, presets, user!.id);
                        if (result) {
                          toast.success('Project created with phase, plan, and draft invoice');
                          navigate(`/patient/${result.patientId}`);
                        } else { toast.error('Failed to create project'); }
                      }}>
                        <UserPlus className="w-3.5 h-3.5 mr-1" /> Convert to Project
                      </Button>
                    )}
                    <Button size="sm" variant="outline" className="text-destructive" onClick={async () => {
                      const { error } = await supabase.from('case_requests').update({ is_deleted: true }).eq('id', id);
                      if (!error) { toast.success('Moved to archives'); navigate('/submitted-cases'); }
                      else toast.error('Failed to delete');
                    }}>
                      <Trash2 className="w-3.5 h-3.5 mr-1" /> Delete
                    </Button>
                  </div>
                )}
              </div>
            </CardContent>
          </Card>

          {/* Case Details */}
          <Card>
            <CardHeader className="pb-3"><CardTitle className="text-sm">Case Information</CardTitle></CardHeader>
            <CardContent className="space-y-3">
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-sm">
                  <div><span className="text-muted-foreground text-xs block">Project</span><span className="font-medium">{caseData.patient_name}</span></div>
                {caseData.patient_age && <div><span className="text-muted-foreground text-xs block">Age</span><span>{caseData.patient_age}y</span></div>}
                {caseData.patient_sex && <div><span className="text-muted-foreground text-xs block">Sex</span><span className="capitalize">{caseData.patient_sex}</span></div>}
                <div><span className="text-muted-foreground text-xs block">Type</span><span>{caseData.request_type}</span></div>
                {caseData.doctor_name && <div><span className="text-muted-foreground text-xs block">Doctor</span><span>{caseData.doctor_name}</span></div>}
                {caseData.clinic_name && <div><span className="text-muted-foreground text-xs block">Clinic</span><span>{caseData.clinic_name}</span></div>}
                {caseData.lab_name && <div><span className="text-muted-foreground text-xs block">Lab</span><span>{caseData.lab_name}</span></div>}
                  {((caseData.dynamic_data as any)?.company_name) && <div><span className="text-muted-foreground text-xs block">Company</span><span>{(caseData.dynamic_data as any).company_name}</span></div>}
                {assignedPrimaryUserId && <div><span className="text-muted-foreground text-xs block">Primary User</span><span>{allProfiles.find(p => p.user_id === assignedPrimaryUserId)?.display_name || allProfiles.find(p => p.user_id === assignedPrimaryUserId)?.email || assignedPrimaryUserId}</span></div>}
              </div>
              {assignedSecondaryUserIds.length > 0 && (
                <div>
                  <span className="text-muted-foreground text-xs block mb-1">Secondary Users</span>
                  <div className="flex flex-wrap gap-1">
                    {assignedSecondaryUserIds.map(uid => (
                      <Badge key={uid} variant="secondary" className="text-[10px]">
                        {allProfiles.find(p => p.user_id === uid)?.display_name || allProfiles.find(p => p.user_id === uid)?.email || uid}
                      </Badge>
                    ))}
                  </div>
                </div>
              )}
              {caseData.notes && (
                <>
                  <Separator />
                  <div><span className="text-muted-foreground text-xs block mb-1">Notes</span><p className="text-sm whitespace-pre-wrap">{caseData.notes}</p></div>
                </>
              )}
            </CardContent>
          </Card>

          {/* Attachments */}
          {allAttachments.length > 0 && (
            <Card>
              <CardHeader className="pb-3"><CardTitle className="text-sm">Attachments ({allAttachments.length})</CardTitle></CardHeader>
              <CardContent>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {allAttachments.map((file, i) => (
                    <div key={i} className="flex items-center gap-3 p-3 rounded-lg border border-border/50 hover:bg-accent/50 cursor-pointer transition-colors"
                      onClick={() => setPreviewFile(file)}>
                      {file.type.startsWith('image/') ? (
                        <img src={file.url} alt={file.name} className="w-16 h-16 rounded-lg object-cover shrink-0" />
                      ) : (
                        <div className="w-16 h-16 rounded-lg bg-muted/50 flex items-center justify-center shrink-0">
                          {getFileIcon(file.type)}
                        </div>
                      )}
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium truncate">{file.name}</p>
                        <p className="text-xs text-muted-foreground">{formatSize(file.size)}</p>
                      </div>
                      <div className="flex gap-1">
                        <Button variant="ghost" size="icon" className="h-7 w-7" onClick={e => { e.stopPropagation(); window.open(file.url, '_blank'); }}>
                          <ExternalLink className="w-3 h-3" />
                        </Button>
                        <Button variant="ghost" size="icon" className="h-7 w-7" asChild onClick={e => e.stopPropagation()}>
                          <a href={file.url} download={file.name}><Download className="w-3 h-3" /></a>
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          )}

          {/* Dynamic Data */}
          {caseData.dynamic_data && Object.keys(caseData.dynamic_data).length > 0 && (
            <Card>
              <CardHeader className="pb-3"><CardTitle className="text-sm">Additional Details</CardTitle></CardHeader>
              <CardContent className="space-y-4">
                {Object.entries(caseData.dynamic_data).map(([key, val]) => {
                  if (key === 'work_order_forms' && val && typeof val === 'object' && !Array.isArray(val)) {
                    return (
                      <div key={key} className="space-y-3">
                        <span className="text-muted-foreground text-xs block capitalize">Work Order Forms</span>
                        {Object.entries(val as Record<string, Record<string, any>>).map(([formKey, fields]) => (
                          <Card key={formKey} className="border-border/50">
                            <CardContent className="p-4 space-y-3">
                              <p className="text-sm font-medium">{formKey === 'main' ? 'Primary Work Order' : `Request Item ${formKey.slice(-6)}`}</p>
                              {Object.entries(fields || {}).map(([fieldKey, fieldValue]) => {
                                if (fieldKey === 'tooth_chart' && Array.isArray(fieldValue)) {
                                  return (
                                    <div key={fieldKey}>
                                      <span className="text-muted-foreground text-xs block capitalize mb-2">Tooth Chart</span>
                                      <ToothChartSelector value={fieldValue as ToothSelection[]} onChange={() => {}} readOnly />
                                    </div>
                                  );
                                }
                                return (
                                  <div key={fieldKey} className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                                    <div>
                                      <span className="text-muted-foreground text-xs block capitalize">{fieldKey.replace(/_/g, ' ')}</span>
                                      <span>{Array.isArray(fieldValue) ? fieldValue.join(', ') : String(fieldValue)}</span>
                                    </div>
                                  </div>
                                );
                              })}
                            </CardContent>
                          </Card>
                        ))}
                      </div>
                    );
                  }
                  if (key === 'tooth_chart' && Array.isArray(val)) {
                    return (
                      <div key={key}>
                        <span className="text-muted-foreground text-xs block capitalize mb-2">Tooth Chart</span>
                        <ToothChartSelector value={val as ToothSelection[]} onChange={() => {}} readOnly />
                      </div>
                    );
                  }
                  if (Array.isArray(val)) {
                    return (
                      <div key={key}>
                        <span className="text-muted-foreground text-xs block capitalize">{key.replace(/_/g, ' ')}</span>
                        <span className="text-sm">{val.join(', ')}</span>
                      </div>
                    );
                  }
                  return (
                    <div key={key} className="grid grid-cols-2 gap-3 text-sm">
                      <div><span className="text-muted-foreground text-xs block capitalize">{key.replace(/_/g, ' ')}</span><span>{String(val)}</span></div>
                    </div>
                  );
                })}
              </CardContent>
            </Card>
          )}

          {/* History */}
          {history.length > 0 && (
            <Card>
              <CardHeader className="pb-3"><CardTitle className="text-sm">History</CardTitle></CardHeader>
              <CardContent>
                <div className="space-y-2">
                  {history.map(h => (
                    <div key={h.id} className="flex items-start gap-3 text-sm">
                      <div className="w-2 h-2 rounded-full bg-primary mt-1.5 shrink-0" />
                      <div>
                        <p className="font-medium text-xs">{h.action}</p>
                        <p className="text-xs text-muted-foreground">{h.user_name} • {formatDateTime(h.created_at)}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          )}
        </main>

        {previewFile && (
          <FilePreviewModal
            isOpen={!!previewFile}
            onClose={() => setPreviewFile(null)}
            file={previewFile}
          />
        )}
      </div>
    );
  }

  // ─── EDIT / CREATE FORM ───
  return (
    <div className="min-h-screen bg-background">
      <PageDropZone onFilesDropped={handlePageDrop} disabled={isViewMode} />
      <Header
        title={id ? 'Edit Case Request' : 'New Case Request'}
        leftActions={
          <Button variant="ghost" size="icon" onClick={() => navigate('/submitted-cases')}><ArrowLeft className="w-4 h-4" /></Button>
        }
      >
        {!isViewMode && (
          <div className="flex items-center gap-2">
            <SaveIndicator />
            <DraftsTray currentId={autosaveCaseId} refreshKey={draftRefreshKey} />
          </div>
        )}
      </Header>
      <main className="container mx-auto px-4 py-6 max-w-7xl">
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,2fr)_minmax(280px,1fr)] gap-4">
          <Card>
          <CardHeader>
            <CardTitle>{id ? 'Edit Case Request' : 'Submit New Case Request'}</CardTitle>
            <CardDescription>Fill in project details — drop files anywhere to attach</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {!isViewMode && (
              <VoiceCaseCapture onExtracted={handleVoiceExtracted} knownRequestTypes={knownRequestTypes} />
            )}
              {/* Link to existing project */}
            <div className="space-y-2">
                <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Link to Existing Project (Optional)</Label>
              <div className="relative">
                <Input
                    placeholder="Search existing projects..."
                  value={patientSearch}
                  onChange={e => setPatientSearch(e.target.value)}
                  onFocus={() => setPatientSearchFocused(true)}
                  onBlur={() => setTimeout(() => setPatientSearchFocused(false), 200)}
                />
                {patientSearchFocused && (
                  <div className="absolute z-10 w-full mt-1 bg-popover border rounded-md shadow-md max-h-48 overflow-y-auto">
                    {patientSearching ? (
                      <div className="px-3 py-2 text-sm text-muted-foreground flex items-center gap-2"><Loader2 className="w-3 h-3 animate-spin" /> Loading...</div>
                    ) : patientResults.length > 0 ? patientResults.map(p => (
                      <div key={p.id} className="px-3 py-2 text-sm hover:bg-accent cursor-pointer" onClick={() => selectExistingPatient(p)}>
                        <span className="font-medium">{p.patient_name}</span>
                          {p.patient_id_label && <span className="text-muted-foreground text-xs"> • {p.patient_id_label}</span>}
                        {p.doctor_name && <span className="text-muted-foreground"> • {p.doctor_name}</span>}
                        {p.clinic_name && <span className="text-muted-foreground text-xs"> • {p.clinic_name}</span>}
                      </div>
                    )) : (
                        <div className="px-3 py-2 text-sm text-muted-foreground">No projects found</div>
                    )}
                  </div>
                )}
              </div>
              {selectedPatientId && (
                <div className="flex items-center gap-2">
                  <Badge variant="secondary" className="text-xs">
                    <UserPlus className="w-3 h-3 mr-1" /> Linked project: {formData.patient_name}
                  </Badge>
                  <Button variant="ghost" size="icon" className="h-5 w-5" onClick={() => setSelectedPatientId(null)}><X className="w-3 h-3" /></Button>
                </div>
              )}
            </div>

            <Separator />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Request Name</Label>
                <Input value={formData.request_name} onChange={e => setFormData(p => ({ ...p, request_name: e.target.value }))} placeholder="e.g. Upper Arch Aligners" />
              </div>
              <div className="space-y-2">
                <Label>Project Name *</Label>
                <Input value={formData.patient_name} onChange={e => setFormData(p => ({ ...p, patient_name: e.target.value }))} placeholder="Project name" />
              </div>
              <div className="space-y-2">
                <Label>Request Type *</Label>
                <Select value={formData.request_type} onValueChange={v => {
                  setFormData(p => ({ ...p, request_type: v }));
                  // Load linked work order form fields
                  const reqType = presets.find(p => p.category === 'request_type' && p.name === v);
                  if (reqType && reqType.unit) {
                    // unit stores linked work order ID
                    const wo = presets.find(p => p.id === reqType.unit);
                    if (wo?.fields) {
                      // Pre-populate dynamic form keys
                      const keys: Record<string, any> = {};
                      (wo.fields as any[]).forEach((f: any) => { keys[f.label] = f.type === 'checkbox' ? [] : ''; });
                      setDynamicFormData(prev => ({
                        ...prev,
                        main: {
                          ...keys,
                          ...(prev.main || {}),
                        },
                      }));
                    }
                  }
                }}>
                  <SelectTrigger><SelectValue placeholder="Select type..." /></SelectTrigger>
                  <SelectContent>
                    {presets.filter(p => p.category === 'request_type').map(p => (
                      <SelectItem key={`rt-${p.id}`} value={p.name}>{p.name}{p.fee_usd ? ` (${p.fee_usd})` : ''}</SelectItem>
                    ))}
                    <SelectItem value="Other">Other</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Age</Label>
                <Input type="number" value={formData.patient_age} onChange={e => setFormData(p => ({ ...p, patient_age: e.target.value }))} />
              </div>
              <div className="space-y-2">
                <Label>Sex</Label>
                <Select value={formData.patient_sex} onValueChange={v => setFormData(p => ({ ...p, patient_sex: v }))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="male">Male</SelectItem>
                    <SelectItem value="female">Female</SelectItem>
                    <SelectItem value="other">Other</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Doctor</Label>
                <Select value={formData.doctor_name || '__none__'} onValueChange={v => setFormData(p => ({ ...p, doctor_name: v === '__none__' ? '' : v }))}>
                  <SelectTrigger><SelectValue placeholder="Select doctor..." /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">None</SelectItem>
                    {doctorEntities.map(e => <SelectItem key={`doctor-${e.entity_name}`} value={e.entity_name}>{e.entity_name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Clinic</Label>
                <Select value={formData.clinic_name || '__none__'} onValueChange={v => setFormData(p => ({ ...p, clinic_name: v === '__none__' ? '' : v }))}>
                  <SelectTrigger><SelectValue placeholder="Select clinic..." /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">None</SelectItem>
                    {clinicEntities.map(e => <SelectItem key={`clinic-${e.entity_name}`} value={e.entity_name}>{e.entity_name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Lab</Label>
                <Select value={formData.lab_name || '__none__'} onValueChange={v => setFormData(p => ({ ...p, lab_name: v === '__none__' ? '' : v }))}>
                  <SelectTrigger><SelectValue placeholder="Select lab..." /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">None</SelectItem>
                    {labEntities.map(e => <SelectItem key={`lab-${e.entity_name}`} value={e.entity_name}>{e.entity_name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Company</Label>
                <Select value={formData.company_name || '__none__'} onValueChange={v => setFormData(p => ({ ...p, company_name: v === '__none__' ? '' : v }))}>
                  <SelectTrigger><SelectValue placeholder="Select company..." /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">None</SelectItem>
                    {companyEntities.map(e => <SelectItem key={`company-${e.entity_name}`} value={e.entity_name}>{e.entity_name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            </div>

            {allProfiles.length > 0 && (
              <Card className="border-border/50">
                <CardContent className="p-4 space-y-3">
                  <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Assignments</Label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-2">
                      <Label>Primary User</Label>
                      <Select value={assignedPrimaryUserId || '__none__'} onValueChange={v => setAssignedPrimaryUserId(v === '__none__' ? null : v)}>
                        <SelectTrigger><SelectValue placeholder="Select primary user..." /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="__none__">None</SelectItem>
                          {allProfiles.map(profile => <SelectItem key={profile.user_id} value={profile.user_id}>{profileLabel(profile)}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-2">
                      <Label>Secondary Users</Label>
                      <Select value="__add__" onValueChange={v => {
                        if (v === '__add__') return;
                        setAssignedSecondaryUserIds(prev => mergeUserIds(prev, v).filter(userId => userId !== assignedPrimaryUserId));
                      }}>
                        <SelectTrigger><SelectValue placeholder="Add secondary user..." /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="__add__">Add secondary user...</SelectItem>
                          {allProfiles.filter(profile => profile.user_id !== assignedPrimaryUserId && !assignedSecondaryUserIds.includes(profile.user_id)).map(profile => (
                            <SelectItem key={profile.user_id} value={profile.user_id}>{profileLabel(profile)}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                  {assignedSecondaryUserIds.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {assignedSecondaryUserIds.map(uid => (
                        <Badge key={uid} variant="secondary" className="text-[10px] gap-1">
                          {allProfiles.find(profile => profile.user_id === uid)?.display_name || allProfiles.find(profile => profile.user_id === uid)?.email || uid}
                          <button type="button" onClick={() => setAssignedSecondaryUserIds(prev => prev.filter(id => id !== uid))}>×</button>
                        </Badge>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            )}

            {/* Service Picker — chip-card grid grouped by subcategory */}
            {!isViewMode && (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Select Services</Label>
                  <CaseTemplatePicker
                    presets={presets}
                    onApply={applyCaseTemplate}
                    disabled={isViewMode}
                  />
                </div>
                <ServicePickerGrid
                  presets={presets}
                  selected={selectedRequestTypes}
                  onToggle={toggleServicePreset}
                  onQtyChange={(itemId, qty) => patchSelectedItem(itemId, { qty })}
                  currency="USD"
                />
              </div>
            )}

            {/* Unified Tooth Chart — single Palmer chart with clinical flag toolbar */}
            <Card className="border-primary/20 bg-primary/5">
              <CardContent className="p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                    🦷 Tooth Chart — Clinical Flags
                  </Label>
                  <span className="text-[10px] text-muted-foreground hidden sm:inline">
                    Pick teeth → choose a flag → Apply. Flags sync to findings on conversion.
                  </span>
                </div>
                <UnifiedToothChart
                  value={unifiedToothChart}
                  onChange={setUnifiedToothChart}
                  readOnly={isViewMode}
                />
              </CardContent>
            </Card>

            {/* Request Items (qty + billing) */}
            <Card className="border-border/50">
              <CardContent className="p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Request Items (Qty &amp; Billing)</Label>
                  <Button variant="outline" size="sm" className="h-7 text-xs" onClick={() => {
                    const reqTypePresets = presets.filter(p => p.category === 'request_type');
                    if (reqTypePresets.length > 0) {
                      const first = reqTypePresets[0];
                        setSelectedRequestTypes(prev => [...prev, createRequestTypeItem(first.name, first.id, 1, first.fee_usd || first.unit_price || 0)]);
                    } else {
                        setSelectedRequestTypes(prev => [...prev, createRequestTypeItem(formData.request_type || 'Service', '', 1, 0)]);
                    }
                  }}>
                    <Plus className="w-3 h-3 mr-1" /> Add Item
                  </Button>
                </div>
                {selectedRequestTypes.length === 0 && (
                  <p className="text-xs text-muted-foreground">No items added. Click "Add Item" to include request types with quantities for billing.</p>
                )}
                {selectedRequestTypes.map((rt, idx) => (
                  <div key={rt.id} className="flex items-center gap-2">
                    <Select value={rt.name} onValueChange={v => {
                      const preset = presets.find(p => p.category === 'request_type' && p.name === v);
                      setSelectedRequestTypes(prev => prev.map((r, i) => i === idx ? { ...r, name: v, presetId: preset?.id || '', fee: preset?.fee_usd || preset?.unit_price || r.fee } : r));
                    }}>
                      <SelectTrigger className="flex-1 h-8 text-xs"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {presets.filter(p => p.category === 'request_type').map(p => (
                          <SelectItem key={p.id} value={p.name}>{p.name}</SelectItem>
                        ))}
                        <SelectItem value="Other">Other</SelectItem>
                      </SelectContent>
                    </Select>
                    <div className="flex items-center gap-1">
                      <Label className="text-[10px] text-muted-foreground">Qty</Label>
                      <Input type="number" className="w-16 h-8 text-xs" min={1} value={rt.qty}
                        onChange={e => setSelectedRequestTypes(prev => prev.map((r, i) => i === idx ? { ...r, qty: parseInt(e.target.value) || 1 } : r))} />
                    </div>
                    <div className="flex items-center gap-1">
                      <Label className="text-[10px] text-muted-foreground">Rate</Label>
                      <Input type="number" className="w-20 h-8 text-xs" value={rt.fee}
                        onChange={e => setSelectedRequestTypes(prev => prev.map((r, i) => i === idx ? { ...r, fee: parseFloat(e.target.value) || 0 } : r))} />
                    </div>
                    <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive shrink-0"
                      onClick={() => removeRequestTypeItem(rt.id)}>
                      <Trash2 className="w-3 h-3" />
                    </Button>
                  </div>
                ))}
                {selectedRequestTypes.length > 0 && (
                  <div className="text-xs text-right text-muted-foreground">
                    Total: {selectedRequestTypes.reduce((s, r) => s + r.qty * r.fee, 0).toFixed(2)}
                  </div>
                )}
              </CardContent>
            </Card>

            <div className="space-y-2">
              <Label>Notes</Label>
              <Textarea value={formData.notes} onChange={e => setFormData(p => ({ ...p, notes: e.target.value }))} rows={4} placeholder="Treatment notes, special instructions..." />
            </div>

            {/* Dynamic Work Order Form Fields — multi-item tabs */}
            {(() => {
              // Collect all work order forms from selectedRequestTypes + formData.request_type
              const woForms: { id: string; name: string; wo: Preset }[] = [];
              
              // From selected request items
              selectedRequestTypes.forEach((rt) => {
                const reqType = presets.find(p => p.category === 'request_type' && p.name === rt.name);
                const linkedWoId = reqType?.unit;
                const wo = linkedWoId ? presets.find(p => p.id === linkedWoId) : presets.find(p => p.category === 'work_order' && p.name === rt.name);
                if (wo?.fields && (wo.fields as any[]).length > 0) {
                  woForms.push({ id: rt.id, name: rt.name, wo });
                }
              });

              // Fallback: if no items but request_type is set
              if (woForms.length === 0 && formData.request_type) {
                const reqType = presets.find(p => p.category === 'request_type' && p.name === formData.request_type);
                const linkedWoId = reqType?.unit;
                const wo = linkedWoId ? presets.find(p => p.id === linkedWoId) : presets.find(p => p.category === 'work_order' && p.name === formData.request_type);
                if (wo?.fields && (wo.fields as any[]).length > 0) {
                  woForms.push({ id: 'main', name: formData.request_type, wo });
                }
              }

              if (woForms.length === 0) return null;

              const renderWoFields = (wo: Preset, dataKey: string) => (
                <div className="space-y-3">
                  {(wo.fields as any[]).map((field: any) => {
                      const fieldValue = dynamicFormData[dataKey]?.[field.label];
                      if (field.type === 'tooth_chart') {
                        return (
                          <div key={field.id} className="space-y-1">
                            <Label className="text-xs">{field.label || 'Tooth Selection'}</Label>
                            <ToothChartSelector value={(dynamicFormData[dataKey]?.tooth_chart as ToothSelection[]) || []} onChange={value => setWorkOrderFieldValue(dataKey, 'tooth_chart', value)} />
                          </div>
                        );
                      }
                      if (field.type === 'radio' && field.options) {
                        return (
                          <div key={field.id} className="space-y-1">
                            <Label className="text-xs">{field.label}{field.required && ' *'}</Label>
                            <Select value={fieldValue || ''} onValueChange={v => setWorkOrderFieldValue(dataKey, field.label, v)}>
                              <SelectTrigger className="h-8 text-xs"><SelectValue placeholder="Select..." /></SelectTrigger>
                              <SelectContent>{field.options.map((o: string) => <SelectItem key={o} value={o}>{o}</SelectItem>)}</SelectContent>
                            </Select>
                          </div>
                        );
                      }
                      if (field.type === 'dropdown' && field.options) {
                        return (
                          <div key={field.id} className="space-y-1">
                            <Label className="text-xs">{field.label}{field.required && ' *'}</Label>
                            <Select value={fieldValue || ''} onValueChange={v => setWorkOrderFieldValue(dataKey, field.label, v)}>
                              <SelectTrigger className="h-8 text-xs"><SelectValue placeholder="Select..." /></SelectTrigger>
                              <SelectContent>{field.options.map((o: string) => <SelectItem key={o} value={o}>{o}</SelectItem>)}</SelectContent>
                            </Select>
                          </div>
                        );
                      }
                      if (field.type === 'checkbox' && field.options) {
                        const selectedValues = Array.isArray(fieldValue) ? fieldValue : [];
                        return (
                          <div key={field.id} className="space-y-1">
                            <Label className="text-xs">{field.label}</Label>
                            <div className="flex flex-wrap gap-2">
                              {field.options.map((o: string) => (
                                <label key={o} className="flex items-center gap-1 text-xs">
                                  <input type="checkbox" checked={selectedValues.includes(o)} onChange={e => {
                                    const current = Array.isArray(dynamicFormData[dataKey]?.[field.label]) ? dynamicFormData[dataKey][field.label] : [];
                                    setWorkOrderFieldValue(dataKey, field.label, e.target.checked ? [...current, o] : current.filter((x: string) => x !== o));
                                  }} />
                                  {o}
                                </label>
                              ))}
                            </div>
                          </div>
                        );
                      }
                      if (field.type === 'textarea') {
                        return (
                          <div key={field.id} className="space-y-1">
                            <Label className="text-xs">{field.label}{field.required && ' *'}</Label>
                            <Textarea className="text-xs" rows={3} value={fieldValue || ''} onChange={e => setWorkOrderFieldValue(dataKey, field.label, e.target.value)} />
                          </div>
                        );
                      }
                      return (
                        <div key={field.id} className="space-y-1">
                          <Label className="text-xs">{field.label}{field.required && ' *'}</Label>
                          <Input className="h-8 text-xs" value={fieldValue || ''} onChange={e => setWorkOrderFieldValue(dataKey, field.label, e.target.value)} />
                        </div>
                      );
                    })}
                </div>
              );

              if (woForms.length === 1) {
                const { wo, id: dataKey } = woForms[0];
                return (
                  <Card className="border-primary/20 bg-primary/5">
                    <CardContent className="p-4 space-y-3">
                      <h4 className="text-sm font-semibold">📋 {wo.name} — Work Order Form</h4>
                      {renderWoFields(wo, dataKey)}
                    </CardContent>
                  </Card>
                );
              }

              // Multiple work order forms in tabs
              return (
                <Card className="border-primary/20 bg-primary/5">
                  <CardContent className="p-4 space-y-3">
                    <Tabs defaultValue={woForms[0]?.id}>
                      <TabsList className="w-full flex-wrap h-auto">
                        {woForms.map((wf) => (
                          <TabsTrigger key={wf.id} value={wf.id} className="text-xs">{wf.name}</TabsTrigger>
                        ))}
                      </TabsList>
                      {woForms.map((wf) => (
                        <TabsContent key={wf.id} value={wf.id}>
                          <h4 className="text-sm font-semibold mb-2">📋 {wf.wo.name}</h4>
                          {renderWoFields(wf.wo, wf.id)}
                        </TabsContent>
                      ))}
                    </Tabs>
                  </CardContent>
                </Card>
              );
            })()}

            {/* File Upload */}
            <div className="space-y-2">
              <Label>Attachments</Label>
              <div className="flex gap-2">
                <label className="flex-1 flex flex-col items-center justify-center h-24 border-2 border-dashed rounded-lg cursor-pointer hover:bg-accent/50 transition-colors">
                  <FileUp className="w-6 h-6 text-muted-foreground mb-1" />
                  <span className="text-xs text-muted-foreground">Drop files or click to upload</span>
                  <input type="file" className="hidden" multiple onChange={e => {
                    if (e.target.files) setFiles(prev => [...prev, ...Array.from(e.target.files!)]);
                  }} />
                </label>
                <Button type="button" variant="outline" className="h-24 w-24 flex-col gap-1" onClick={() => setAssetPickerOpen(true)}>
                  <Library className="w-5 h-5" />
                  <span className="text-[10px]">Library</span>
                </Button>
              </div>
              {(files.length > 0 || existingAttachments.length > 0) && (
                <div className="space-y-1 mt-2">
                  {existingAttachments.map((f, i) => (
                    <div key={`existing-${i}`} className="flex items-center gap-2 p-2 rounded-lg bg-muted/30 text-sm cursor-pointer" onClick={() => setPreviewFile(f)}>
                      {getFileIcon(f.type)}
                      <span className="flex-1 truncate text-xs">{f.name}</span>
                      <span className="text-[10px] text-muted-foreground">{formatSize(f.size)}</span>
                      <TagSelector
                        popover
                        selectedTags={fileTags.get(-(i + 1)) || []}
                        onChange={tags => setFileTags(prev => new Map(prev).set(-(i + 1), tags))}
                      />
                      <Button variant="ghost" size="icon" className="h-6 w-6" onClick={e => { e.stopPropagation(); setExistingAttachments(prev => prev.filter((_, j) => j !== i)); }}><X className="w-3 h-3" /></Button>
                    </div>
                  ))}
                  {files.map((f, i) => (
                    <div key={`new-${i}`} className="flex items-center gap-2 p-2 rounded-lg bg-accent/30 text-sm">
                      {getFileIcon(f.type)}
                      <span className="flex-1 truncate text-xs">{f.name}</span>
                      <span className="text-[10px] text-muted-foreground">{formatSize(f.size)}</span>
                      <TagSelector
                        popover
                        selectedTags={fileTags.get(i) || []}
                        onChange={tags => setFileTags(prev => new Map(prev).set(i, tags))}
                      />
                      <Button variant="ghost" size="icon" className="h-6 w-6" onClick={() => setFiles(prev => prev.filter((_, j) => j !== i))}><X className="w-3 h-3" /></Button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="flex gap-2 pt-2">
              <Button variant="outline" onClick={() => handleSubmit(false)} disabled={isSubmitting}>
                {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin mr-1" /> : null} Save Draft
              </Button>
              <Button onClick={() => handleSubmit(true)} disabled={isSubmitting}>
                {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin mr-1" /> : null} Submit for Review
              </Button>
            </div>
          </CardContent>
        </Card>

        {!isViewMode && (
          <div>
            <OrderSummaryRail
              services={selectedRequestTypes}
              onUpdate={(idItem, patch) => patchSelectedItem(idItem, patch)}
              onRemove={removeRequestTypeItem}
              archScope={(() => {
                // Derive arch from unified tooth-chart (preferred) + legacy per-WO selections
                const archs = new Set<string>();
                const addFromTooth = (t: string) => {
                  const q = t.charAt(0);
                  if (q === '1' || q === '2' || q === '5' || q === '6') archs.add('Upper');
                  else if (q === '3' || q === '4' || q === '7' || q === '8') archs.add('Lower');
                };
                Object.keys(unifiedToothChart).forEach(addFromTooth);
                Object.values(dynamicFormData).forEach((d: any) => {
                  const tc = d?.tooth_chart;
                  if (Array.isArray(tc)) tc.forEach((s: any) => (s.teeth || []).forEach(addFromTooth));
                });
                return archs.size === 0 ? '—' : Array.from(archs).join(' + ');
              })()}
              currency="USD"
              discountPct={billingDiscountPct}
              onDiscountChange={setBillingDiscountPct}
              taxPct={billingTaxPct}
              onTaxChange={setBillingTaxPct}
            />
          </div>
        )}
        </div>
      </main>

      {previewFile && (
        <FilePreviewModal isOpen={!!previewFile} onClose={() => setPreviewFile(null)} file={previewFile} />
      )}

      <AssetPickerDialog
        open={assetPickerOpen}
        onClose={() => setAssetPickerOpen(false)}
        multiSelect
        onSelect={(picked) => {
          const newAttachments: FileAttachment[] = picked.map(p => ({
            name: p.name,
            url: p.url,
            type: p.type,
            size: p.size || 0,
          }));
          setExistingAttachments(prev => [...prev, ...newAttachments]);
        }}
      />
    </div>
  );
}
