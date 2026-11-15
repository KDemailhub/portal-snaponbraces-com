import BackButton from '@/components/BackButton';
import { uploadAsset, linkAssetTo } from '@/services/assets';
import { friendlyUploadError, snapshotPickedFile } from '@/lib/upload-errors';
import { useState, useEffect, useRef, useMemo } from 'react';
import { useSubmitGuard } from '@/lib/submit-guard';
import { SubmitButton } from '@/components/ui/submit-button';
import { formatDateTime } from '@/lib/utils';
import { useNavigate, useParams, useLocation } from '@/lib/router-compat';
import { useAuth } from '@/hooks/useAuth';
import { useRole } from '@/hooks/useRole';
import { useUserScope } from '@/hooks/useUserScope';
import { supabase } from '@/integrations/supabase/client';
import { useServerFn } from '@tanstack/react-start';
import { autoTagImage as autoTagImageServerFn } from '@/lib/auto-tag-image.functions';
import { getCompanyPeers } from '@/lib/company-scope';
import Header from '@/components/Header';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import { toast } from 'sonner';
import { FileUp, X, Loader2, ArrowLeft, FileText, Image, Film, Music, Box, CheckCircle2, XCircle, Play, Pause, CircleCheck, Ban, ExternalLink, Download, UserPlus, Trash2, Plus, Hash, Library, Pencil, Lock } from 'lucide-react';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { logAction } from '@/lib/audit';
import { sendNotification } from '@/lib/notifications';
import { FileAttachment, Preset, CaseRequest } from '@/types';
import FilePreviewModal from '@/components/FilePreviewModal';
import PendingFilePreview from '@/components/PendingFilePreview';
import { useAssetPolicy } from '@/hooks/useAssetPolicy';
import { resolveAssetAccess } from '@/lib/asset-access';
import ToothChartSelector, { ToothSelection } from '@/components/ToothChartSelector';
import ServicePickerCombobox from '@/components/case-submission/ServicePickerCombobox';
import OrderSummaryRail from '@/components/case-submission/OrderSummaryRail';
import ParameterChart, { ToothParamMap } from '@/components/case-submission/ParameterChart';
import CaseItemEditor, { CaseItemDraft } from '@/components/case-submission/CaseItemEditor';
import SubmittedItemsCard, { SubmittedItem } from '@/components/case-submission/SubmittedItemsCard';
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
import InlineEntityCreate from '@/components/InlineEntityCreate';
import { useDraftAutosave } from '@/hooks/useDraftAutosave';
import { Check, Cloud, CloudOff, Loader2 as Loader2Icon, Sparkles } from 'lucide-react';
import { undoToast } from '@/lib/undo-toast';
import { usePresetsLive } from '@/hooks/usePresetsLive';
import CancelExitButton from '@/components/CancelExitButton';
import DownloadAllButton from '@/components/case-submission/DownloadAllButton';
import { notifyCaseSubmitted } from '@/lib/request-notify.functions';
import { openAttachment, downloadAttachment } from '@/lib/attachment-download';
import { SignedImage } from '@/components/SignedImage';

const normalizePresetForCaseRequest = (preset: any): Preset => ({
  ...preset,
  fields: Array.isArray(preset?.fields) ? preset.fields : [],
  applicable_modules: Array.isArray(preset?.applicable_modules) ? preset.applicable_modules : [],
  applies_to: preset?.applies_to && typeof preset.applies_to === 'object' && !Array.isArray(preset.applies_to) ? preset.applies_to : {},
});

export default function CaseSubmission() {
  const autoTagImageFn = useServerFn(autoTagImageServerFn);
  const notifyCaseSubmittedFn = useServerFn(notifyCaseSubmitted);
  const { id } = useParams();
  const { user } = useAuth();
  const { isAdmin, loading: roleLoading } = useRole();
  const { allowedClinics, allowedDoctors, allowedLabs, allowedCompanies, canAccessPatient, loading: scopeLoading } = useUserScope();
  const navigate = useNavigate();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const draftGuard = useSubmitGuard();
  const submitGuard = useSubmitGuard();
  const statusGuard = useSubmitGuard();
  const convertGuard = useSubmitGuard();
  const archiveGuard = useSubmitGuard();
  const [presets, setPresets] = useState<Preset[]>([]);
  const [presetsReady, setPresetsReady] = useState(false);
  const presetsTick = usePresetsLive('presets');
  const [caseData, setCaseData] = useState<CaseRequest | null>(null);
  // Per-asset access for previews. Owner = case requester (case_requests.user_id).
  // In edit/create flows, caseData is null → treat current user as owner.
  const [isViewMode, setIsViewMode] = useState(false);
  const [formData, setFormData] = useState({
    patient_name: '', patient_age: '', patient_sex: 'male',
    request_type: '', request_name: '', notes: '', status: 'draft',
    clinic_name: '', doctor_name: '', lab_name: '', company_name: '',
  });
  const [existingAttachments, setExistingAttachments] = useState<FileAttachment[]>([]);
  const [files, setFiles] = useState<File[]>([]);
  /** Per-attempt upload failures, keyed by staged-file index. Cleared whenever
   *  the staged list changes and at the start of every attempt, so re-adding a
   *  file always starts clean. */
  const [fileErrors, setFileErrors] = useState<Record<number, string>>({});
  const [stagingFiles, setStagingFiles] = useState(false);
  const [previewFile, setPreviewFile] = useState<{ name: string; url: string; type: string; size: number } | null>(null);
  const { policy: assetPolicy } = useAssetPolicy();
  const previewOwnerId = caseData?.user_id || user?.id || null;
  const previewAccess = resolveAssetAccess(
    { uploaded_by: previewOwnerId },
    user?.id,
    assetPolicy,
    isAdmin,
  );
  const [assetPickerOpen, setAssetPickerOpen] = useState(false);
  const [fileTags, setFileTags] = useState<Map<number, string[]>>(new Map());

  // Rules-driven case-request items (one row per service)
  const [items, setItems] = useState<CaseItemDraft[]>([]);
  const [submittedItems, setSubmittedItems] = useState<SubmittedItem[]>([]);
  const [billingDiscountPct, setBillingDiscountPct] = useState<number>(0);
  const [billingTaxPct, setBillingTaxPct] = useState<number>(0);
  // Unified Palmer chart — one tooth → many { itemId, paramKey } tags.
  const [toothParamMap, setToothParamMap] = useState<ToothParamMap>({});

  // Existing patient search for linking
  const [patientSearch, setPatientSearch] = useState('');
  const [patientResults, setPatientResults] = useState<{ id: string; patient_name: string; patient_id_label?: string | null; doctor_name: string | null; clinic_name: string | null; lab_name?: string | null; company_name?: string | null }[]>([]);
  const [selectedPatientId, setSelectedPatientId] = useState<string | null>(null);
  const [patientSearchFocused, setPatientSearchFocused] = useState(false);
  const [patientSearching, setPatientSearching] = useState(false);
  const [confirmUnlinkOpen, setConfirmUnlinkOpen] = useState(false);

  // Settings entities for dropdowns
  const [settingsEntities, setSettingsEntities] = useState<{ id?: string; entity_name: string; entity_type: string }[]>([]);
  /** Step B-0: resolve a picked display name to its entity id. Returns null
   *  when the name is unknown OR matches more than one entity (never guess);
   *  the database resolver then queues it for review. */
  const entityIdFor = (type: string, name: string | null | undefined): string | null => {
    if (!name) return null;
    const hits = settingsEntities.filter(e => e.entity_type === type && e.entity_name === name && e.id);
    return hits.length === 1 ? hits[0].id! : null;
  };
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
    const rawFields = (preset as any)?.fields;
    if (Array.isArray(rawFields)) {
      rawFields.forEach((f: any) => {
        if (f && f.default !== undefined && f.label) defaultParams[f.label] = f.default;
      });
    }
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

  /**
   * Append a service from the picker (no-op if already present).
   * Replaces the older toggle-card grid behaviour — duplicates use the
   * per-item Duplicate button instead of tapping a card twice.
   */
  const addServicePreset = (preset: Preset) => {
    setItems(prev => {
      if (prev.some(it => it.presetId === preset.id)) return prev;
      return [...prev, buildItemFromPreset(preset, prev.length)];
    });
  };

  // Effect 1: Load presets and settings entities (run ONCE on mount)
  useEffect(() => {
    supabase.from('presets').select('*').eq('is_deleted', false).order('name').limit(2000).then(({ data }) => {
      const p = ((data || []) as any[]).map(normalizePresetForCaseRequest);
      presetsRef.current = p;
      setPresets(p);
      setPresetsReady(true);
    });
    loadEntities();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [presetsTick]);

  const loadEntities = () => {
    supabase.from('settings_entities').select('id, entity_name, entity_type').eq('is_deleted', false).order('entity_name').then(({ data }) => {
      setSettingsEntities(data || []);
    });
  };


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

  // Clinic staff (e.g. reception) may pick any doctor affiliated with their practice.
  const [practiceDoctors, setPracticeDoctors] = useState<string[]>([]);
  useEffect(() => {
    if (scopeLoading || isAdmin || !allowedClinics || allowedClinics.length === 0) { setPracticeDoctors([]); return; }
    let cancelled = false;
    (async () => {
      const { data } = await (supabase as any).rpc('my_practice_doctors');
      if (cancelled) return;
      const names = ((data as any[]) || [])
        .filter(r => r.doctor_name && allowedClinics.includes(r.clinic_name))
        .map(r => r.doctor_name as string);
      setPracticeDoctors(Array.from(new Set(names)));
    })();
    return () => { cancelled = true; };
  }, [scopeLoading, isAdmin, allowedClinics]);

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

        // Restore unified tooth-parameter map (saved as `tooth_param_map`).
        // Legacy `tooth_chart_unified` / per-WO `tooth_chart` migrate after items load.
        const legacyToothParamMapRaw = savedDynamic.tooth_param_map;
        const legacyUnifiedChart = savedDynamic.tooth_chart_unified;
        delete legacyDynamic.tooth_param_map;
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
        setExistingAttachments(Array.isArray(data.attachments) ? (data.attachments as unknown as FileAttachment[]) : []);
        setSelectedPatientId(data.patient_id || null);
        lastSyncedRequestType.current = data.request_type || '';
        const currentPresets = presetsRef.current;

        // Load structured items from case_request_items (preferred) with legacy fallback
        supabase.from('case_request_items').select('*').eq('case_request_id', id).order('sort_order').then(({ data: rows }) => {
          if (rows && rows.length > 0) {
            setSubmittedItems(rows.map((r: any) => ({
              id: r.id,
              preset_id: r.preset_id,
              item_code: r.item_code,
              item_name: r.item_name,
              qty: Number(r.qty) || 0,
              unit: r.unit,
              rate: Number(r.rate) || 0,
              arch_scope: r.arch_scope,
              tooth_selection: Array.isArray(r.tooth_selection) ? r.tooth_selection.map(String) : [],
              parameters: (r.parameters && typeof r.parameters === 'object') ? r.parameters : {},
              notes: r.notes,
              sort_order: r.sort_order ?? 0,
              linked_phase_id: r.linked_phase_id,
              linked_invoice_id: r.linked_invoice_id,
            })));
            const loaded: CaseItemDraft[] = rows.map((r: any, idx: number) => ({
              id: `it-${itemIdCounter.current++}-${r.id}`,
              dbId: r.id,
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
          const rawLegacyItems = (data as any).request_items;
          const legacyItems = Array.isArray(rawLegacyItems) ? rawLegacyItems : [];
          const finalItems: CaseItemDraft[] = (() => {
            if (legacyItems.length > 0) {
              return legacyItems.map((it: any, idx: number) => {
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
                // Restore the richer fields the autosave mirror now carries.
                if (it.item_code) draft.itemCode = it.item_code;
                if (it.unit) draft.unit = it.unit;
                if (it.arch_scope) draft.archScope = it.arch_scope;
                if (Array.isArray(it.tooth_selection) && it.tooth_selection.length > 0) {
                  draft.toothSelection = it.tooth_selection.map(String);
                }
                if (it.parameters && typeof it.parameters === 'object' && Object.keys(it.parameters).length > 0) {
                  draft.parameters = { ...(draft.parameters || {}), ...it.parameters };
                }
                if (it.notes) draft.notes = it.notes;
                if (typeof it.sort_order === 'number') draft.sortOrder = it.sort_order;
                if (savedWorkOrderForms?.[draft.id]) draft.parameters = savedWorkOrderForms[draft.id];
                return draft;

              });
            }
            if (data.request_type) {
              const preset = currentPresets.find(p => p.category === 'request_type' && p.name === data.request_type);
              if (preset) return [buildItemFromPreset(preset, 0)];
            }
            return [];
          })();
          setItems(finalItems);

          // Hydrate the unified Palmer tooth-parameter map after items exist.
          if (legacyToothParamMapRaw && typeof legacyToothParamMapRaw === 'object') {
            setToothParamMap(legacyToothParamMapRaw as ToothParamMap);
          } else if (legacyUnifiedChart && typeof legacyUnifiedChart === 'object' && finalItems.length > 0) {
            // Migrate `tooth_chart_unified` → `tooth_param_map` by attaching each
            // flag to the first item (best-effort; older data didn't track item links).
            const firstItemId = finalItems[0].id;
            const migrated: ToothParamMap = {};
            Object.entries(legacyUnifiedChart as Record<string, { flags?: string[] }>).forEach(([tooth, entry]) => {
              const flags = Array.isArray(entry?.flags) ? entry.flags : [];
              migrated[tooth] = flags.map(f => ({ itemId: firstItemId, paramKey: f }));
            });
            setToothParamMap(migrated);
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

  // Reflect unified toothParamMap → per-item toothSelection so qty derivation
  // (units_follow_teeth) updates live as the user tags teeth on the chart.
  // Skips items flagged qtyLocked (manual qty override) until user re-syncs.
  useEffect(() => {
    const teethByItem = new Map<string, string[]>();
    Object.entries(toothParamMap).forEach(([tooth, tags]) => {
      const tagList = Array.isArray(tags) ? tags : [];
      tagList.forEach(tg => {
        const arr = teethByItem.get(tg.itemId) || [];
        if (!arr.includes(tooth)) arr.push(tooth);
        teethByItem.set(tg.itemId, arr);
      });
    });
    setItems(prev => {
      let changed = false;
      const next = prev.map(it => {
        if ((it as any).qtyLocked) return it;
        const teeth = (teethByItem.get(it.id) || []).slice().sort();
        const cur = (it.toothSelection || []).slice().sort();
        if (cur.length === teeth.length && cur.every((t, i) => t === teeth[i])) return it;
        changed = true;
        return { ...it, toothSelection: teeth };
      });
      return changed ? next : prev;
    });
  }, [toothParamMap]);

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

  // Started from a project page: link the new request to that project.
  // Visibility is enforced by RLS — a project the user can't read returns nothing.
  // Reactive to the URL: navigating to a plain /case-submission (e.g. the
  // sidebar "New Case Request" link) while this form is mounted must un-pin
  // the project — same-route navigation does not remount the component.
  const location = useLocation();
  const prefillProjectId = useMemo(() => {
    if (id) return null;
    // Read the router's location, not window.location: on same-route
    // navigation window.location is still stale during render. Strip leading
    // "?" — the router's searchStr may already carry one.
    return new URLSearchParams(location.search.replace(/^\?+/, '')).get('project');
  }, [id, location.search]);
  const prefilledRef = useRef<string | null>(null);
  useEffect(() => {
    if (prefilledRef.current === prefillProjectId) return;
    prefilledRef.current = prefillProjectId;
    if (!prefillProjectId) {
      // Param removed (or never present): drop any pinned project so the
      // form is a fresh, editable new case request.
      setSelectedPatientId(null);
      setFormData(prev => ({ ...prev, patient_name: '', patient_age: '', patient_sex: '' }));
      return;
    }
    (async () => {
      const { data } = await supabase.from('patients')
        .select('id, patient_name, patient_id_label, doctor_name, clinic_name, lab_name, company_name')
        .eq('id', prefillProjectId).maybeSingle();
      if (data) await selectExistingPatient(data as any);
      else toast.error('That project is not available to you.');
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefillProjectId]);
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
    // Legacy mirror for back-compat readers — carries the FULL item shape so an
    // autosaved draft (which does not write case_request_items) reopens intact.
    request_items: items.map((it, idx) => ({
      request_type: it.name, qty: it.qty, rate: it.rate, preset_id: it.presetId,
      item_code: it.itemCode || null,
      unit: it.unit || null,
      arch_scope: it.archScope || null,
      tooth_selection: it.toothSelection || [],
      parameters: it.parameters || {},
      notes: it.notes || '',
      sort_order: it.sortOrder ?? idx,
    })),

    dynamic_data: {
      ...(Object.keys(toothParamMap).length > 0
        ? { tooth_param_map: toothParamMap }
        : {}),
      ...(billingDiscountPct || billingTaxPct
        ? { billing_overrides: { discount_pct: billingDiscountPct, tax_pct: billingTaxPct } }
        : {}),
    },
  });

  const { status: autosaveStatus, savedAt, scheduleSave, cancel: cancelAutosave } = useDraftAutosave({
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
  }, [formData, existingAttachments, items, selectedPatientId, billingDiscountPct, billingTaxPct, toothParamMap]);

  useEffect(() => {
    if (autosaveStatus === 'saved') setDraftRefreshKey(k => k + 1);
  }, [autosaveStatus, savedAt]);

  const handleVoiceExtracted = (data: ExtractedCase) => {
    setFormData(prev => ({
      ...prev,
      patient_name: selectedPatientId ? prev.patient_name : (data.patient_name || prev.patient_name),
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
      const data = await autoTagImageFn({ data: { image_url: publicUrl } });
      if (!data?.tag) return;
      setFileTags(prev => {
        const next = new Map(prev);
        const key = -(attachmentIndex + 1);
        const existing = next.get(key) || [];
        if (!existing.includes(data.tag)) next.set(key, [...existing, data.tag]);
        return next;
      });
    } catch (e) { console.warn('auto-tag failed', e); }
  };

  /**
   * Stages picked files. The bytes are copied into memory straight away: a
   * phone can release its reference to a photo between picking and submitting,
   * and reading it later is what produced "the object can not be found here".
   */
  const stageFiles = async (picked: File[]) => {
    if (!picked.length) return;
    setStagingFiles(true);
    const ready: File[] = [];
    const unreadable: string[] = [];
    for (const f of picked) {
      try {
        ready.push(await snapshotPickedFile(f));
      } catch (e: any) {
        console.error('[case-request stage failed]', f.name, e);
        unreadable.push(e?.message || friendlyUploadError(e, f.name));
      }
    }
    setStagingFiles(false);
    if (ready.length) {
      setFiles(prev => [...prev, ...ready]);
      setFileErrors({});
    }
    unreadable.forEach(msg => toast.error(msg));
  };

  const handlePageDrop = async (dropped: File[]) => {
    if (!user || isViewMode) return;
    toast.loading(`Uploading ${dropped.length} file${dropped.length > 1 ? 's' : ''}…`, { id: 'drop-upload' });
    const newAttachments: FileAttachment[] = [];
    const failures: { name: string; reason: string }[] = [];
    for (const file of dropped) {
      try {
        const safe = await snapshotPickedFile(file);
        const up = await uploadAsset(safe, {
          context: 'case_request',
          caseId: null,
          folder: `case-requests/${user.id}`,
          tags: ['case-request', 'drop'],
        });
        newAttachments.push({ name: up.name, url: up.file_url, type: up.mime, size: up.size });
      } catch (e: any) {
        console.error('[case-request drop upload failed]', file.name, e);
        failures.push({ name: file.name, reason: friendlyUploadError(e, file.name) });
      }
    }
    if (newAttachments.length === 0) {
      toast.error(failures[0]?.reason || friendlyUploadError(null, dropped[0]?.name), { id: 'drop-upload' });
      return;
    }
    if (failures.length > 0) {
      toast.warning(`${failures.length} file${failures.length > 1 ? 's' : ''} not attached: ${failures.map(f => f.reason).join(' ')}`);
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
    if (!formData.patient_name || items.length === 0) {
      toast.error('Please fill the project name and select at least one service');
      return;
    }
    cancelAutosave();
    setIsSubmitting(true);
    setFileErrors({});
    try {
      const attachments = [...existingAttachments];
      // Each file is an independent attempt. Successes are kept even when a
      // sibling fails, so nothing is ever uploaded twice, and a single bad file
      // never strands the whole form.
      const stillFailing: File[] = [];
      const failureMsgs: Record<number, string> = {};
      for (const file of files) {
        try {
          const up = await uploadAsset(file, {
            context: 'case_request',
            caseId: null,
            folder: `case-requests/${user.id}`,
            tags: ['case-request'],
          });
          attachments.push({ name: up.name, url: up.file_url, type: up.mime, size: up.size });
        } catch (e: any) {
          console.error('[case-request submit upload failed]', file.name, e);
          failureMsgs[stillFailing.length] = friendlyUploadError(e, file.name);
          stillFailing.push(file);
        }
      }
      if (stillFailing.length > 0) {
        // Keep the successful uploads attached so the next tap re-uploads nothing.
        setExistingAttachments(attachments);
        setFiles(stillFailing);
        setFileErrors(failureMsgs);
        setIsSubmitting(false);
        toast.error(
          `${stillFailing.length} file${stillFailing.length > 1 ? "s couldn't" : " couldn't"} be attached. Retry or remove ${stillFailing.length > 1 ? 'them' : 'it'}, then submit again.`,
          {
            duration: 10000,
            action: {
              label: stillFailing.length > 1 ? 'Remove them' : 'Remove it',
              onClick: () => { setFiles([]); setFileErrors({}); },
            },
          },
        );
        return;
      }
      setFiles([]);

      // Build legacy mirror from items (back-compat for older readers)
      const requestItems = items.map(it => ({
        request_type: it.name,
        qty: it.qty,
        rate: it.rate,
        preset_id: it.presetId,
      }));

      const payload: any = {
        patient_name: formData.patient_name,
        patient_age: formData.patient_age ? parseInt(formData.patient_age) : null,
        patient_sex: formData.patient_sex,
        request_type: formData.request_type || (items[0]?.name ?? ''),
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
        // Step B-0: send ids with names. company_id waits for B-1 (column).
        clinic_id: entityIdFor('clinic', formData.clinic_name),
        doctor_id: entityIdFor('doctor', formData.doctor_name),
        lab_id: entityIdFor('lab', formData.lab_name),
        patient_id: selectedPatientId,
        work_order_type: formData.request_type || items[0]?.name || null,
        dynamic_data: {
          ...(formData.company_name ? { company_name: formData.company_name } : {}),
          ...(assignedPrimaryUserId ? { primary_user_id: assignedPrimaryUserId } : {}),
          ...(assignedSecondaryUserIds.length > 0 ? { secondary_user_ids: assignedSecondaryUserIds } : {}),
          ...(Object.keys(toothParamMap).length > 0 ? { tooth_param_map: toothParamMap } : {}),
          ...(billingDiscountPct || billingTaxPct
            ? { billing_overrides: { discount_pct: billingDiscountPct, tax_pct: billingTaxPct } }
            : {}),
        } as any,
      };

      let saveError: any = null;
      let savedCaseId: string | null = id || autosaveCaseId || null;
      if (savedCaseId) {
        const { error } = await supabase.from('case_requests').update(payload).eq('id', savedCaseId);
        saveError = error;
      } else {
        const { data: inserted, error } = await supabase.from('case_requests').insert(payload).select('id').single();
        saveError = error;
        if (inserted?.id) savedCaseId = inserted.id;
      }

      if (saveError) {
        toast.error('Failed to save case request');
        console.error('Save error:', saveError);
        setIsSubmitting(false);
        return;
      }

      // Persist structured items to case_request_items (replace-all strategy).
      // Drives downstream conversion (1 item → 1 phase → 1 plan → 1 invoice line).
      if (savedCaseId) {
        // Differential save: UPDATE existing rows, INSERT new ones, DELETE only
        // removed rows. Preserves `linked_invoice_id` / `linked_phase_id` set
        // during prior conversion runs (a wholesale delete+insert wiped them).
        const itemTeeth = new Map<string, Set<string>>();
        Object.entries(toothParamMap).forEach(([tooth, tags]) => {
          const tagList = Array.isArray(tags) ? tags : [];
          tagList.forEach(t => {
            if (!itemTeeth.has(t.itemId)) itemTeeth.set(t.itemId, new Set());
            itemTeeth.get(t.itemId)!.add(tooth);
          });
        });
        const buildPayload = (it: typeof items[number], idx: number) => ({
          case_request_id: savedCaseId!,
          preset_id: it.presetId || null,
          item_code: it.itemCode || null,
          item_name: it.name,
          qty: it.qty,
          unit: it.unit || null,
          rate: it.rate,
          arch_scope: it.archScope || null,
          tooth_selection: Array.from(itemTeeth.get(it.id) || it.toothSelection || []) as any,
          parameters: (it.parameters || {}) as any,
          attachments: [] as any,
          notes: it.notes || null,
          sort_order: it.sortOrder ?? idx,
        });

        // 1. Delete rows the user removed since load
        const keptDbIds = new Set(items.map(it => it.dbId).filter(Boolean) as string[]);
        const { data: existingIds } = await supabase
          .from('case_request_items')
          .select('id')
          .eq('case_request_id', savedCaseId);
        const toDelete = (existingIds || [])
          .map((r: any) => r.id as string)
          .filter(rid => !keptDbIds.has(rid));
        if (toDelete.length > 0) {
          await supabase.from('case_request_items').delete().in('id', toDelete);
        }

        // 2. Update existing + 3. Insert new
        for (let idx = 0; idx < items.length; idx++) {
          const it = items[idx];
          const payload = buildPayload(it, idx);
          if (it.dbId) {
            const { error } = await supabase.from('case_request_items').update(payload).eq('id', it.dbId);
            if (error) {
              console.error('Item update error:', error);
              toast.error('Failed to update case items');
              setIsSubmitting(false);
              return;
            }
          } else {
            const { data: ins, error } = await supabase.from('case_request_items').insert(payload).select('id').single();
            if (error) {
              console.error('Item insert error:', error);
              toast.error('Failed to save case items');
              setIsSubmitting(false);
              return;
            }
            if (ins?.id) it.dbId = ins.id;
          }
        }
      }

      if (isSubmitted) {
        await logAction({
          action: 'Submit Case Request', target_type: 'case_request',
          target_id: id || 'new', target_name: formData.patient_name,
          user_id: user.id, user_name: user.email || '',
          details: 'Case request submitted for review.',
        });
        if (savedCaseId) {
          try {
            await notifyCaseSubmittedFn({ data: { caseId: savedCaseId } });
          } catch (notificationError) {
            console.warn('Case request saved, but notifications could not be completed', notificationError);
            toast.warning('Case submitted. Some notifications may be delayed.');
          }
        }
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
    }).eq('id', id!);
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
    if (type.startsWith('image/')) return <Image className="w-4 h-4 text-info" />;
    if (type.startsWith('video/')) return <Film className="w-4 h-4 text-primary" />;
    if (type.startsWith('audio/')) return <Music className="w-4 h-4 text-success" />;
    if (type.includes('pdf')) return <FileText className="w-4 h-4 text-destructive" />;
    if (type.includes('stl') || type.includes('model')) return <Box className="w-4 h-4 text-warning" />;
    return <FileText className="w-4 h-4 text-muted-foreground" />;
  };

  const formatSize = (bytes: number) => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  const statusColor = (s: string) => {
    const map: Record<string, string> = {
      draft: 'bg-muted text-muted-foreground', pending: 'bg-warning/10 text-warning',
      accepted: 'bg-success/10 text-success',
      rejected: 'bg-destructive/10 text-destructive', in_progress: 'bg-info/10 text-info',
      on_hold: 'bg-warning/10 text-warning',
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

  const doctorEntities = getScopedEntities('doctor', isAdmin ? allowedDoctors : Array.from(new Set([...(allowedDoctors || []), ...practiceDoctors])));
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
          <BackButton fallback="/submitted-cases" />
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
                    <Button size="sm" variant="outline" className="text-primary" onClick={async () => {
                      setIsViewMode(false);
                      await logAction({
                        action: 'Edit Submitted Case', target_type: 'case_request',
                        target_id: id!, target_name: caseData.patient_name,
                        user_id: user!.id, user_name: user!.email || '',
                        details: 'Admin opened submitted case for editing.',
                      });
                    }}>
                      <Pencil className="w-3.5 h-3.5 mr-1" /> Edit
                    </Button>
                    {caseData.status === 'pending' && (
                      <>
                        <SubmitButton size="sm" variant="outline" className="text-success border-success/30" busy={statusGuard.busy} stage={statusGuard.stage} busyLabel="Accepting…" onClick={() => statusGuard.run(async () => { await updateStatus('accepted'); })}>
                          <CheckCircle2 className="w-3.5 h-3.5 mr-1" /> Accept
                        </SubmitButton>
                        <SubmitButton size="sm" variant="outline" className="text-destructive border-destructive/30" busy={statusGuard.busy} stage={statusGuard.stage} busyLabel="Rejecting…" onClick={() => statusGuard.run(async () => { await updateStatus('rejected'); })}>
                          <XCircle className="w-3.5 h-3.5 mr-1" /> Reject
                        </SubmitButton>
                      </>
                    )}
                    {caseData.status === 'accepted' && (
                      <SubmitButton size="sm" variant="outline" className="text-info" busy={statusGuard.busy} stage={statusGuard.stage} busyLabel="Starting…" onClick={() => statusGuard.run(async () => { await updateStatus('in_progress'); })}>
                        <Play className="w-3.5 h-3.5 mr-1" /> Start
                      </SubmitButton>
                    )}
                    {(caseData.status === 'in_progress' || caseData.status === 'accepted') && (
                      <SubmitButton size="sm" variant="outline" className="text-warning" busy={statusGuard.busy} stage={statusGuard.stage} busyLabel="Holding…" onClick={() => statusGuard.run(async () => { await updateStatus('on_hold'); })}>
                        <Pause className="w-3.5 h-3.5 mr-1" /> Hold
                      </SubmitButton>
                    )}
                    {(caseData.status === 'in_progress' || caseData.status === 'on_hold') && (
                      <SubmitButton size="sm" variant="outline" className="text-primary" busy={statusGuard.busy} stage={statusGuard.stage} busyLabel="Completing…" onClick={() => statusGuard.run(async () => { await updateStatus('completed'); })}>
                        <CircleCheck className="w-3.5 h-3.5 mr-1" /> Done
                      </SubmitButton>
                    )}
                    {!['discarded', 'completed'].includes(caseData.status) && (
                      <SubmitButton size="sm" variant="outline" className="text-destructive" busy={statusGuard.busy} stage={statusGuard.stage} busyLabel="Discarding…" onClick={() => statusGuard.run(async () => { await updateStatus('discarded'); })}>
                        <Ban className="w-3.5 h-3.5 mr-1" /> Discard
                      </SubmitButton>
                    )}
                    {!caseData.patient_id && ['accepted', 'in_progress', 'completed'].includes(caseData.status) && (
                      <SubmitButton size="sm" variant="outline" className="text-primary" busy={convertGuard.busy} stage={convertGuard.stage} onClick={() => convertGuard.run(async (setStage) => {
                        setStage('Creating project…');
                        const result = await convertCaseToProject(caseData, presets, user!.id);
                        if (result) {
                          toast.success('Project created with phase, plan, and draft invoice');
                          await logAction({
                            action: 'Manual Convert to Project', target_type: 'case_request',
                            target_id: caseData.id, target_name: caseData.patient_name,
                            user_id: user!.id, user_name: user!.email || '',
                            details: 'Manually converted case to project from case detail page',
                          });
                          navigate(`/patient/${result.patientId}`);
                        } else { toast.error('Failed to create project'); }
                      })}>
                        <UserPlus className="w-3.5 h-3.5 mr-1" /> Convert to Project
                      </SubmitButton>
                    )}
                    <SubmitButton size="sm" variant="outline" className="text-destructive" busy={archiveGuard.busy} stage={archiveGuard.stage} busyLabel="Archiving…" onClick={() => archiveGuard.run(async () => {
                      const { error } = await supabase.from('case_requests').update({ is_deleted: true }).eq('id', id!);
                      if (!error) {
                        toast.success('Moved to archives');
                        await logAction({
                          action: 'Case Archived', target_type: 'case_request',
                          target_id: id!, target_name: caseData.patient_name,
                          user_id: user!.id, user_name: user!.email || '',
                          details: 'Case archived from detail page', severity: 'critical',
                        });
                        navigate('/submitted-cases');
                      }
                      else toast.error('Failed to delete');
                    })}>
                      <Trash2 className="w-3.5 h-3.5 mr-1" /> Delete
                    </SubmitButton>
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
                {isAdmin && caseData.lab_name && <div><span className="text-muted-foreground text-xs block">Lab</span><span>{caseData.lab_name}</span></div>}
                  {isAdmin && ((caseData.dynamic_data as any)?.company_name) && <div><span className="text-muted-foreground text-xs block">Company</span><span>{(caseData.dynamic_data as any).company_name}</span></div>}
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

          {/* Services & Parameters — structured per-item view */}
          <SubmittedItemsCard items={submittedItems} patientId={caseData.patient_id} currency="USD" caseRequestId={caseData.id} />

          {/* Attachments */}
          {allAttachments.length > 0 && (
            <Card>
              <CardHeader className="pb-3 flex-row items-center justify-between space-y-0">
                <CardTitle className="text-sm">Attachments ({allAttachments.length})</CardTitle>
                <DownloadAllButton files={allAttachments as any} zipName={`${caseData.patient_name || 'case'}-attachments`} />
              </CardHeader>
              <CardContent>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {allAttachments.map((file, i) => (
                    <div key={i} className="flex items-center gap-3 p-3 rounded-lg border border-border/50 hover:bg-accent/50 cursor-pointer transition-colors"
                      onClick={() => setPreviewFile(file)}>
                      {file.type.startsWith('image/') ? (
                        <SignedImage src={file.url} alt={file.name} className="w-16 h-16 rounded-lg object-cover shrink-0" />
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
                        <Button variant="ghost" size="icon" className="h-7 w-7" title="Open" onClick={e => { e.stopPropagation(); openAttachment(file.url); }}>
                          <ExternalLink className="w-3 h-3" />
                        </Button>
                        <Button variant="ghost" size="icon" className="h-7 w-7" title="Download" onClick={e => { e.stopPropagation(); downloadAttachment(file.url, file.name); }}>
                          <Download className="w-3 h-3" />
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
            allowDownload={previewAccess.canDownload}
            forceWatermarkDownload={previewAccess.mustWatermark}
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
        title={selectedPatientId ? (id ? 'Edit Work Request' : 'New Work Request') : (id ? 'Edit Case Request' : 'New Case Request')}
        leftActions={
          <BackButton fallback="/submitted-cases" />
        }
      >
        {!isViewMode && (
          <div className="flex items-center gap-2">
            {SaveIndicator()}
            <DraftsTray currentId={autosaveCaseId} refreshKey={draftRefreshKey} />
          </div>
        )}
      </Header>
      <main className="container mx-auto px-4 py-6 max-w-7xl">
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0_2fr)_minmax(280px_1fr)] gap-4">
          <Card>
          <CardHeader>
            <CardTitle>{selectedPatientId ? (id ? 'Edit Work Request' : 'New Work Request') : (id ? 'Edit Case Request' : 'Submit New Case Request')}</CardTitle>
            <CardDescription>Fill in project details — drop files anywhere to attach</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {!isViewMode && (
              <VoiceCaseCapture onExtracted={handleVoiceExtracted} knownRequestTypes={knownRequestTypes} />
            )}
              {/* Link to existing project — frozen once linked; changing needs confirmation */}
            {selectedPatientId ? (
              <div className="rounded-md border border-primary/30 bg-primary/5 p-3 flex flex-col sm:flex-row sm:items-center gap-2 justify-between">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider flex items-center gap-1">
                    <Lock className="w-3 h-3" /> Work request for existing project
                  </p>
                  <p className="text-sm font-medium truncate">{formData.patient_name || 'Linked project'}</p>
                  <p className="text-xs text-muted-foreground">This request will be added to this project. No new project is created.</p>
                </div>
                {!isViewMode && (
                  <Button variant="outline" size="sm" className="shrink-0" onClick={() => setConfirmUnlinkOpen(true)}>
                    Change project
                  </Button>
                )}
              </div>
            ) : (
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
              <p className="text-xs text-muted-foreground">Leave empty to request a new project. It is created only when the request is accepted.</p>
            </div>
            )}

            <AlertDialog open={confirmUnlinkOpen} onOpenChange={setConfirmUnlinkOpen}>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Change the linked project?</AlertDialogTitle>
                  <AlertDialogDescription>
                    This request was started for "{formData.patient_name}". If you continue, it will no longer be added to that project. You can then pick another project or request a new one.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Keep this project</AlertDialogCancel>
                  <AlertDialogAction onClick={() => {
                    setSelectedPatientId(null);
                    setFormData(p => ({ ...p, patient_name: '' }));
                    setConfirmUnlinkOpen(false);
                  }}>Yes, change project</AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>

            <Separator />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Project Name *</Label>
                <Input
                  value={formData.patient_name}
                  readOnly={!!selectedPatientId}
                  aria-readonly={!!selectedPatientId}
                  className={selectedPatientId ? 'bg-muted cursor-not-allowed' : undefined}
                  onChange={e => { if (!selectedPatientId) setFormData(p => ({ ...p, patient_name: e.target.value })); }}
                  placeholder="Patient / project name"
                />
                {selectedPatientId && <p className="text-xs text-muted-foreground">Fixed to the linked project.</p>}
              </div>
              <div className="space-y-2">
                <Label>Request Name</Label>
                <Input value={formData.request_name} onChange={e => setFormData(p => ({ ...p, request_name: e.target.value }))} placeholder="e.g. Refinement, Upper Arch Aligners" />
              </div>
              {/* Request Type dropdown removed — services are picked from the
                  Service grid below; this avoided two redundant entry points. */}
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
              {/* Client view (Option A): practice is fixed from the person's own
                  links; lab, company and assignments are set by the admin later.
                  Hidden values still save (auto-filled above), so access and
                  billing wiring is unchanged. */}
              {!isAdmin && (
                <div className="space-y-2">
                  <Label>Practice</Label>
                  {clinicEntities.length > 1 ? (
                    <SearchableSelect
                      value={formData.clinic_name || '__none__'}
                      onValueChange={v => setFormData(p => ({ ...p, clinic_name: v === '__none__' ? '' : v }))}
                      placeholder="Select your practice..."
                      searchPlaceholder="Search…"
                      options={[{ value: '__none__', label: 'Select…' }, ...clinicEntities.map(e => ({ value: e.entity_name, label: e.entity_name }))]}
                    />
                  ) : (
                    <div className="flex h-10 items-center gap-2 rounded-md border border-input bg-muted px-3 text-sm">
                      <Lock className="h-3.5 w-3.5 text-muted-foreground" />
                      <span className="truncate">{formData.clinic_name || clinicEntities[0]?.entity_name || 'Set by SnapOn Braces on review'}</span>
                    </div>
                  )}
                </div>
              )}
              {!isAdmin && doctorEntities.length > 0 && (
                <div className="space-y-2">
                  <Label>Treating doctor <span className="text-muted-foreground font-normal">(optional)</span></Label>
                  <SearchableSelect
                    value={formData.doctor_name || '__none__'}
                    onValueChange={v => setFormData(p => ({ ...p, doctor_name: v === '__none__' ? '' : v }))}
                    placeholder="Select doctor..."
                    searchPlaceholder="Search doctors…"
                    options={[{ value: '__none__', label: 'Not specified' }, ...doctorEntities.map(e => ({ value: e.entity_name, label: e.entity_name }))]}
                  />
                </div>
              )}
              {isAdmin && (<>
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label>Doctor</Label>
                  <InlineEntityCreate entityType="doctor" onCreated={(name) => { loadEntities(); setFormData(p => ({ ...p, doctor_name: name })); }} />
                </div>
                <SearchableSelect
                  value={formData.doctor_name || '__none__'}
                  onValueChange={v => setFormData(p => ({ ...p, doctor_name: v === '__none__' ? '' : v }))}
                  placeholder="Select doctor..."
                  searchPlaceholder="Search doctors…"
                  options={[{ value: '__none__', label: 'None' }, ...doctorEntities.map(e => ({ value: e.entity_name, label: e.entity_name }))]}
                />
              </div>
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label>Clinic</Label>
                  <InlineEntityCreate entityType="clinic" onCreated={(name) => { loadEntities(); setFormData(p => ({ ...p, clinic_name: name })); }} />
                </div>
                <SearchableSelect
                  value={formData.clinic_name || '__none__'}
                  onValueChange={v => setFormData(p => ({ ...p, clinic_name: v === '__none__' ? '' : v }))}
                  placeholder="Select clinic..."
                  searchPlaceholder="Search clinics…"
                  options={[{ value: '__none__', label: 'None' }, ...clinicEntities.map(e => ({ value: e.entity_name, label: e.entity_name }))]}
                />
              </div>
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label>Lab</Label>
                  <InlineEntityCreate entityType="lab" onCreated={(name) => { loadEntities(); setFormData(p => ({ ...p, lab_name: name })); }} />
                </div>
                <SearchableSelect
                  value={formData.lab_name || '__none__'}
                  onValueChange={v => setFormData(p => ({ ...p, lab_name: v === '__none__' ? '' : v }))}
                  placeholder="Select lab..."
                  searchPlaceholder="Search labs…"
                  options={[{ value: '__none__', label: 'None' }, ...labEntities.map(e => ({ value: e.entity_name, label: e.entity_name }))]}
                />
              </div>
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label>Company</Label>
                  <InlineEntityCreate entityType="company" onCreated={(name) => { loadEntities(); setFormData(p => ({ ...p, company_name: name })); }} />
                </div>
                <SearchableSelect
                  value={formData.company_name || '__none__'}
                  onValueChange={v => setFormData(p => ({ ...p, company_name: v === '__none__' ? '' : v }))}
                  placeholder="Select company..."
                  searchPlaceholder="Search companies…"
                  options={[{ value: '__none__', label: 'None' }, ...companyEntities.map(e => ({ value: e.entity_name, label: e.entity_name }))]}
                />
              </div>
              </>)}
            </div>

            {isAdmin && allProfiles.length > 0 && (
              <Card className="border-border/50">
                <CardContent className="p-4 space-y-3">
                  <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Assignments</Label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-2">
                      <Label>Primary User</Label>
                      <SearchableSelect
                        value={assignedPrimaryUserId || '__none__'}
                        onValueChange={v => setAssignedPrimaryUserId(v === '__none__' ? null : v)}
                        placeholder="Select primary user..."
                        searchPlaceholder="Search people…"
                        options={[{ value: '__none__', label: 'None' }, ...allProfiles.map(profile => ({ value: profile.user_id, label: profileLabel(profile) }))]}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label>Secondary Users</Label>
                      <SearchableSelect
                        value="__add__"
                        onValueChange={v => {
                          if (v === '__add__') return;
                          setAssignedSecondaryUserIds(prev => mergeUserIds(prev, v).filter(userId => userId !== assignedPrimaryUserId));
                        }}
                        placeholder="Add secondary user..."
                        searchPlaceholder="Search people…"
                        options={[
                          { value: '__add__', label: 'Add secondary user...' },
                          ...allProfiles
                            .filter(profile => profile.user_id !== assignedPrimaryUserId && !assignedSecondaryUserIds.includes(profile.user_id))
                            .map(profile => ({ value: profile.user_id, label: profileLabel(profile) })),
                        ]}
                      />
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

            {/* Service Picker — single live-search dropdown grouped by
                subcategory. Replaces the older chip-card grid; duplicates use
                the per-item Duplicate button. */}
            {!isViewMode && (
              <div className="space-y-2">
                <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Add Services</Label>
                <ServicePickerCombobox
                  presets={presets}
                  selectedPresetIds={items.map(it => it.presetId).filter(Boolean)}
                  onPick={addServicePreset}
                  currency="USD"
                />
              </div>
            )}

            {/* Unified Palmer chart — one chart for the whole case request.
                Each tooth can carry many { itemId, paramKey } tags so the
                same tooth can be mapped to multiple services + parameters. */}
            {!isViewMode && items.length > 0 && (
              <div className="space-y-2">
                <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Tooth Chart (Palmer)</Label>
                <ParameterChart
                  items={items}
                  presets={presets}
                  value={toothParamMap}
                  onChange={setToothParamMap}
                />
              </div>
            )}

            {/* Per-item editor cards — rules-driven */}
            {items.length === 0 ? (
              <Card className="border-dashed border-border/60">
                <CardContent className="p-6 text-center text-sm text-muted-foreground">
                  No services selected. Pick one or more services above to configure each as an independent item.
                </CardContent>
              </Card>
            ) : (
              <div className="space-y-3">
                {items.map((it, idx) => (
                  <CaseItemEditor
                    key={it.id}
                    index={idx}
                    preset={presets.find(p => p.id === it.presetId) || null}
                    item={it}
                    currency="USD"
                    readOnly={isViewMode}
                    caseRequestId={id || autosaveCaseId || null}
                    onChange={patchItem}
                    onRemove={removeItem}
                    onDuplicate={duplicateItem}
                  />
                ))}
              </div>
            )}

            <div className="space-y-2">
              <Label>Notes</Label>
              <Textarea value={formData.notes} onChange={e => setFormData(p => ({ ...p, notes: e.target.value }))} rows={4} placeholder="Treatment notes, special instructions..." />
            </div>

            {/* File Upload */}
            <div className="space-y-2">
              <Label>Attachments</Label>
              <div className="flex flex-col gap-2">
                <label className="flex-1 flex flex-col items-center justify-center h-24 border-2 border-dashed rounded-lg cursor-pointer hover:bg-accent/50 transition-colors">
                  <FileUp className="w-6 h-6 text-muted-foreground mb-1" />
                  <span className="text-sm font-medium">Upload from this computer or phone</span>
                  <span className="text-xs text-muted-foreground">Click to browse, or drag files here — scans, X-rays, photos, PDFs</span>
                  <input type="file" className="hidden" multiple onChange={e => {
                    const picked = e.target.files ? Array.from(e.target.files) : [];
                    e.target.value = '';
                    void stageFiles(picked);
                  }} />
                  {stagingFiles && <span className="text-[10px] text-muted-foreground mt-1">Reading files…</span>}
                </label>
                <Button type="button" variant="link" size="sm" className="self-start h-auto p-0 text-xs" onClick={() => setAssetPickerOpen(true)}>
                  <Library className="w-3.5 h-3.5 mr-1" />
                  Or reuse a file already saved in this portal
                </Button>
              </div>
              {(files.length > 0 || existingAttachments.length > 0) && (
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2 mt-2">
                  {existingAttachments.map((f, i) => {
                    const isImg = (f.type || '').startsWith('image');
                    return (
                      <div key={`existing-${i}`} className="relative group border rounded-lg overflow-hidden bg-muted/20">
                        <div className="h-20 w-full bg-muted/30 flex items-center justify-center cursor-pointer" onClick={() => setPreviewFile(f)}>
                          {isImg ? <SignedImage src={f.url} alt={f.name} className="w-full h-full object-cover" loading="lazy" /> : getFileIcon(f.type)}
                        </div>
                        <div className="p-1.5 space-y-1">
                          <p className="text-[10px] font-medium truncate" title={f.name}>{f.name}</p>
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-[9px] text-muted-foreground">{formatSize(f.size)}</span>
                            <TagSelector
                              popover
                              selectedTags={fileTags.get(-(i + 1)) || []}
                              onChange={tags => setFileTags(prev => new Map(prev).set(-(i + 1), tags))}
                            />
                          </div>
                        </div>
                        <Button variant="destructive" size="icon" aria-label={`Remove ${f.name}`} className="h-6 w-6 absolute top-1 right-1 opacity-80 hover:opacity-100 transition-opacity" onClick={e => {
                          e.stopPropagation();
                          const removed = existingAttachments[i];
                          setExistingAttachments(prev => prev.filter((_, j) => j !== i));
                          undoToast({ message: `Removed ${removed.name}`, onUndo: () => setExistingAttachments(prev => { const next = [...prev]; next.splice(i, 0, removed); return next; }) });
                        }}><X className="w-3 h-3" /></Button>
                      </div>
                    );
                  })}
                  {files.map((f, i) => {
                    const isImg = (f.type || '').startsWith('image');
                    const objUrl = isImg ? URL.createObjectURL(f) : null;
                    return (
                      <div key={`new-${i}`} className={`relative group border rounded-lg overflow-hidden ${fileErrors[i] ? 'border-destructive bg-destructive/5' : 'bg-accent/20'}`}>
                        <div className="h-20 w-full bg-muted/30 flex items-center justify-center">
                          {objUrl ? <img src={objUrl} alt={f.name} className="w-full h-full object-cover" /> : getFileIcon(f.type)}
                        </div>
                        <div className="p-1.5 space-y-1">
                          <p className="text-[10px] font-medium truncate" title={f.name}>{f.name}</p>
                          <PendingFilePreview file={f} label="Preview / open" className="text-[10px]" />
                          {fileErrors[i] && (
                            <p className="text-[9px] text-destructive leading-snug">{fileErrors[i]}</p>
                          )}
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-[9px] text-muted-foreground">{formatSize(f.size)}</span>
                            <TagSelector
                              popover
                              selectedTags={fileTags.get(i) || []}
                              onChange={tags => setFileTags(prev => new Map(prev).set(i, tags))}
                            />
                          </div>
                        </div>
                        <Button variant="destructive" size="icon" aria-label={`Remove ${f.name}`} className="h-6 w-6 absolute top-1 right-1 opacity-80 hover:opacity-100 transition-opacity" onClick={() => {
                          const removed = files[i];
                          setFiles(prev => prev.filter((_, j) => j !== i));
                          setFileErrors({});
                          undoToast({ message: `Removed ${removed.name}`, onUndo: () => setFiles(prev => { const next = [...prev]; next.splice(i, 0, removed); return next; }) });
                        }}><X className="w-3 h-3" /></Button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="flex flex-col-reverse sm:flex-row gap-2 pt-2">
              <CancelExitButton to="/submitted-cases" size="default" className="w-full sm:w-auto" disabled={isSubmitting} />
              <SubmitButton
                variant="outline" className="w-full sm:w-auto"
                busy={draftGuard.busy || isSubmitting} stage={draftGuard.stage}
                onClick={() => draftGuard.run(async (setStage) => { setStage('Saving draft…'); await handleSubmit(false); })}
              >
                Save draft (not sent yet)
              </SubmitButton>
              <SubmitButton
                className="w-full sm:w-auto"
                busy={submitGuard.busy || isSubmitting} stage={submitGuard.stage}
                onClick={() => submitGuard.run(async (setStage) => { setStage('Sending case…'); await handleSubmit(true); })}
              >
                Send case to lab
              </SubmitButton>
            </div>
            <p className="text-xs text-muted-foreground">
              A draft is only kept for you. The lab sees the case only after you press <strong>Send case to lab</strong>.
            </p>
          </CardContent>
        </Card>

        {!isViewMode && (
          <div>
            <OrderSummaryRail
              services={items.map(it => ({ id: it.id, presetId: it.presetId, name: it.name, qty: it.qty, fee: it.rate }))}
              onUpdate={(idItem, patch) => {
                const mapped: Partial<CaseItemDraft> = {};
                if (patch.qty !== undefined) {
                  mapped.qty = patch.qty;
                  // Manual qty edit locks chart-driven autosync until user clicks ↺
                  mapped.qtyLocked = true;
                }
                if (patch.fee !== undefined) mapped.rate = patch.fee;
                if (patch.name !== undefined) mapped.name = patch.name;
                patchItem(idItem, mapped);
              }}
              onRemove={removeItem}
              archScope={(() => {
                // Derive arch from unified tooth-chart (preferred) + per-item arch selections + per-item teeth
                const archs = new Set<string>();
                const addFromTooth = (t: string) => {
                  const q = t.charAt(0);
                  if (q === '1' || q === '2' || q === '5' || q === '6') archs.add('Upper');
                  else if (q === '3' || q === '4' || q === '7' || q === '8') archs.add('Lower');
                };
                Object.keys(toothParamMap).forEach(addFromTooth);
                items.forEach(it => {
                  if (it.archScope === 'upper') archs.add('Upper');
                  else if (it.archScope === 'lower') archs.add('Lower');
                  else if (it.archScope === 'both') { archs.add('Upper'); archs.add('Lower'); }
                  (it.toothSelection || []).forEach(addFromTooth);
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
        <FilePreviewModal
          isOpen={!!previewFile}
          onClose={() => setPreviewFile(null)}
          file={previewFile}
          allowDownload={previewAccess.canDownload}
          forceWatermarkDownload={previewAccess.mustWatermark}
        />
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
