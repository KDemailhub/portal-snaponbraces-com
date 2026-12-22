import BackButton from '@/components/BackButton';
import { SubmitButton } from '@/components/ui/submit-button';
import { useSubmitGuard } from '@/lib/submit-guard';
import { uploadAsset, linkAssetTo } from '@/services/assets';
import ProductionStatusStrip from '@/components/ProductionStatusStrip';
import { useState, useEffect, useCallback, useRef } from 'react';
import ShareSettingsDialog from '@/components/ShareSettingsDialog';
import { Share2 } from 'lucide-react';
import { usePresetsLive } from '@/hooks/usePresetsLive';
import { SHARE_BASE_URL } from '@/lib/share-utils';
import { readErrorMessage } from '@/lib/read-error';
import { useNavigate, useParams, useSearchParams } from '@/lib/router-compat';
import { useAuth } from '@/hooks/useAuth';
import { useRole } from '@/hooks/useRole';
import { usePermissions } from '@/hooks/usePermissions';
import { supabase } from '@/integrations/supabase/client';
import { useServerFn } from '@tanstack/react-start';
import { parseDocument } from '@/lib/parse-document.functions';
import {
  createTreatmentPlan,
  updateTreatmentPlanMeta,
  deletePlanSections as svcDeletePlanSections,
  insertPlanSections,
  setPlanShareToken,
  setPlanStatus as svcSetPlanStatus,
  createPlanRevision,
  insertPlanPreset,
  insertPlanAsset,
} from '@/services/treatment-plans';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { toast } from 'sonner';
import { closeTab } from '@/hooks/useOpenTabs';
import { ArrowLeft, Save, Upload, Eye, Trash2, FileText, Image, Pencil, ChevronDown, ChevronRight, ChevronUp, Mic, Video, Plus, MousePointerClick, FlaskConical, Scan, Undo2, BookTemplate, Library, Sparkles, Loader2, User } from 'lucide-react';
import { logAction } from '@/lib/audit';
import SnaponLogo from '@/components/SnaponLogo';
import { parseIPRCSV, parseToothMovementCSV, parseCombinedCSV, readFileAsText, readFileAsTextUTF8, detectExtractions, countStages, createBlankIPRFromMovement, IPRData, ToothMovementData } from '@/lib/csv-parser';
import IPRQuadrantDiagram, { getAllContactKeys, ToothAnnotationType, ToothAnnotations } from '@/components/clinical/IPRQuadrantDiagram';
import { blankManualIPR, setManualContact, toggleMarking } from '@/lib/manual-ipr';
import ToothMovementChart from '@/components/ToothMovementChart';
import AudioRecorder from '@/components/AudioRecorder';
import { resolveMediaUrl, isTemporaryUrl, ensureMediaKey, getStableStoragePath, syncMediaToAssets, softDeleteRemovedMedia } from '@/lib/media-utils';
import { getAssetUrl } from '@/lib/asset-url';
import AssetPickerDialog from '@/components/AssetPickerDialog';
import { SignedImage, SignedLink } from '@/components/SignedImage';
import { SignedAudio, SignedVideo } from '@/components/SignedVideo';
import { clearSectionFile, isModelAnalysisPdf, selectSectionFile } from '@/lib/plan-media';
import PlanAlignerCTA from '@/components/aligner/PlanAlignerCTA';
import PlanTrackingChip from '@/components/aligner/PlanTrackingChip';
import SuggestReferencesButton from '@/components/knowledge/SuggestReferencesButton';
import { sanitizeSvg } from '@/lib/sanitize';
import PalmerToothPicker from '@/components/clinical/PalmerToothPicker';
import ConfirmDialog from '@/components/ui/confirm-dialog';
import RichTextEditor from '@/components/RichTextEditor';
import RichTextView from '@/components/RichTextView';
import HtmlDocFrame from '@/components/HtmlDocFrame';
import PdfEmbed from '@/components/PdfEmbed';
import TableSectionEditor, { emptyTableData } from '@/components/TableSectionEditor';
import { undoToast } from '@/lib/undo-toast';
import { normalizeFields, flattenForLegacy } from '@/lib/form-builder';
import { resolvePresetFieldsForPlan, resolvePresetIdForPlan } from '@/lib/plan-preset-resolver';
import PlanContentTabs from '@/components/plan/PlanContentTabs';
import DelegationBar from '@/components/delegation/DelegationBar';
import PlanEmbedFrame from '@/components/plan/PlanEmbedFrame';
import { savePlanEmbed, getPlanEmbedUrl } from '@/lib/plan-embed.functions';
import OwnerChips from '@/components/OwnerChips';
import EntityRail from '@/components/EntityRail';

interface SectionItem {
  id?: string;
  section_type: string;
  data_json: any;
  file_url: string | null;
  caption: string;
  sort_order: number;
  file?: File;
}

// Feasibility field component - defined OUTSIDE to prevent re-mount on every render
const FeasibilityField: React.FC<{
  label: string; field: string; value: string;
  onChange: (field: string, value: string) => void;
  type?: 'text' | 'select'; options?: string[];
}> = ({ label, field, value, onChange, type = 'text', options }) => (
  <div className="space-y-1">
    <Label className="text-[10px] text-muted-foreground">{label}</Label>
    {type === 'select' && options ? (
      <Select value={value || ''} onValueChange={v => onChange(field, v)}>
        <SelectTrigger className="h-8 text-xs"><SelectValue placeholder="Select..." /></SelectTrigger>
        <SelectContent>
          {options.map(o => <SelectItem key={o} value={o}>{o}</SelectItem>)}
        </SelectContent>
      </Select>
    ) : (
      <Input
        value={value || ''}
        onChange={e => onChange(field, e.target.value)}
        className="h-8 text-xs"
        placeholder={label}
      />
    )}
  </div>
);

export default function PlanEditor() {
  const callParseDocument = useServerFn(parseDocument);
  const callSavePlanEmbed = useServerFn(savePlanEmbed);
  const callGetPlanEmbedUrl = useServerFn(getPlanEmbedUrl);
  const { id } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const isNew = id === 'new';
  const phaseIdParam = searchParams.get('phaseId');
  const { user } = useAuth();
  const { isAdmin } = useRole();
  const { can } = usePermissions();
  const canApprovePlan = isAdmin || can('clinical', 'approve');
  const canPublishPlan = isAdmin || can('clinical', 'edit') || can('clinical', 'approve');
  // Layer 3: share-link creation/management switch from the grid.
  const canManageShareLinks = isAdmin || can('sharing', 'manage');
  // Mirrors the database rule (can_author_plans): only the main admin or
  // someone granted plan-design rights may create or edit a plan.
  const canAuthorPlan = isAdmin || can('design', 'edit');
  const navigate = useNavigate();

  const [saving, setSaving] = useState(false);
  const [planId, setPlanId] = useState<string | null>(isNew ? null : id || null);
  const [phaseId, setPhaseId] = useState<string | null>(phaseIdParam);
  const [uploadingPdf, setUploadingPdf] = useState(false);
  const [isEditingRaw, setIsEditing] = useState(isNew || searchParams.get('edit') === '1');
  const isEditing = isEditingRaw && canAuthorPlan;
  const [planStatus, setPlanStatus] = useState<string>('draft');
  const [confirmUnpublishOpen, setConfirmUnpublishOpen] = useState(false);
  const [planLocked, setPlanLocked] = useState(false);
  const [planSupersededBy, setPlanSupersededBy] = useState<string | null>(null);
  const [planRevision, setPlanRevision] = useState(1);
  const [revising, setRevising] = useState(false);
  const startRevision = async () => {
    if (!planId) return;
    setRevising(true);
    try {
      const { data, error } = await createPlanRevision(planId);
      if (error || !data) { toast.error(error?.message || 'Could not start a revision.'); return; }
      toast.success('Revision opened. The approved version stays unchanged.');
      navigate(`/plan/${data}?edit=1`);
    } finally { setRevising(false); }
  };
  const saveGuard = useSubmitGuard();
  const publishGuard = useSubmitGuard();
  const [shareSettingsOpen, setShareSettingsOpen] = useState(false);

  // Keep edit mode in sync with the URL, one-way: the URL can only turn edit
  // mode ON (Edit button writes `?edit=1`, deep links can too). Turning it OFF
  // is an explicit user action (Cancel / Save), so a not-yet-flushed URL can
  // never fight the button — that was the "several clicks to edit" symptom.
  useEffect(() => {
    if (isNew || searchParams.get('edit') === '1') setIsEditing(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, searchParams]);


  // Plan info
  const [planName, setPlanName] = useState('Treatment Plan');
  const [planDate, setPlanDate] = useState(new Date().toISOString().split('T')[0]);
  const [notes, setNotes] = useState('');
  // Owner (clinic/doctor) shown as chips in the plan header for at-a-glance
  // context. Loaded once from patients via the plan's phase.
  const [ownerClinic, setOwnerClinic] = useState<string | null>(null);
  const [ownerDoctor, setOwnerDoctor] = useState<string | null>(null);
  const [ownerPatientId, setOwnerPatientId] = useState<string | null>(null);
  const [ownerPatientName, setOwnerPatientName] = useState<string | null>(null);

  // Sections
  const [iprSections, setIprSections] = useState<SectionItem[]>([]);
  const [movementSections, setMovementSections] = useState<SectionItem[]>([]);
  const [imageSections, setImageSections] = useState<SectionItem[]>([]);
  const [videoSections, setVideoSections] = useState<SectionItem[]>([]);
  const [audioSections, setAudioSections] = useState<SectionItem[]>([]);
  const [feasibilitySections, setFeasibilitySections] = useState<SectionItem[]>([]);
  const [modelSections, setModelSections] = useState<SectionItem[]>([]);
  const [cephSections, setCephSections] = useState<SectionItem[]>([]);
  const [toothChartSections, setToothChartSections] = useState<SectionItem[]>([]);
  const [tableSections, setTableSections] = useState<SectionItem[]>([]);
  /** Embedded viewer sections. The URL itself is stored in `plan_embeds`
   *  (admin-only) and never in plan_sections — only `embed_key` lives here. */
  const [embedSections, setEmbedSections] = useState<SectionItem[]>([]);
  /** section_key -> URL typed in this editing session, pending save. */
  const [embedUrlDrafts, setEmbedUrlDrafts] = useState<Record<string, string>>({});
  /** Generic form elements coming from FormBuilder presets — yes/no, radio,
   *  checkbox, dropdown, single/multi line, WYSIWYG, number, date, notes.
   *  Each item stores element metadata in data_json so required/options/etc.
   *  flow through unchanged on save and reload. */
  const [formSections, setFormSections] = useState<SectionItem[]>([]);

  // Active indices
  const [activeIprIndex, setActiveIprIndex] = useState(0);
  const [activeMovementIndex, setActiveMovementIndex] = useState(0);

  // Collapsible state
  const [openSections, setOpenSections] = useState<Record<string, boolean>>({
    info: true, feasibility: true, ipr: true, movement: true,
    images: false, videos: false, audio: false, model: false, ceph: false, tooth_chart: false, tables: false, embeds: false, form: true,
  });

  // Editing section name
  const [editingSectionName, setEditingSectionName] = useState<string | null>(null);
  const [editNameValue, setEditNameValue] = useState('');

  // Asset picker
  const [assetPickerOpen, setAssetPickerOpen] = useState(false);
  const [assetPickerTarget, setAssetPickerTarget] = useState<'image' | 'video' | 'audio' | null>(null);

  // AI Parse state
  const [aiParsing, setAiParsing] = useState(false);

  // IPR stage assignment via selection
  const [iprSelectMode, setIprSelectMode] = useState(false);
  const [selectedIPRContacts, setSelectedIPRContacts] = useState<Set<string>>(new Set());
  const [assignStageName, setAssignStageName] = useState('');
  const lastSelectedContact = useRef<string | null>(null);

  // Plan presets for selector
  const [planPresets, setPlanPresets] = useState<{ id: string; name: string; fields: any[] }[]>([]);
  const [selectedPresetId, setSelectedPresetId] = useState<string | null>(null);
  /** Preset fields used to overlay renamed section titles in view mode when
   *  the plan predates builder metadata. */
  const [resolvedPresetFields, setResolvedPresetFields] = useState<unknown | null>(null);

  const planPresetsTick = usePresetsLive('presets');
  useEffect(() => {
    if (!isNew && id) loadPlan(id);
    // Load plan presets
    supabase.from('presets').select('id, name, fields').eq('is_deleted', false).eq('category', 'plan_preset').order('name').then(({ data }) => {
      setPlanPresets((data || []).map((d: any) => ({ ...d, fields: d.fields || [] })));
    });
    // If creating new plan from phase, try to auto-load preset from linked case request
    if (isNew && phaseIdParam) {
      autoLoadPresetFromPhase(phaseIdParam);
    }
  }, [id, phaseIdParam, planPresetsTick]);

  const autoLoadPresetFromPhase = async (pId: string) => {
    // Find plans under this phase and check notes for case_request source info
    const { data: existingPlans } = await supabase.from('treatment_plans').select('notes').eq('phase_id', pId).limit(5);
    if (existingPlans) {
      for (const plan of existingPlans) {
        try {
          const meta = JSON.parse(plan.notes || '{}');
          if (meta.source === 'case_request' && meta.plan_preset_id) {
            // Load the plan preset directly
            const { data: allPresets } = await supabase.from('presets').select('id, name, fields').eq('is_deleted', false).eq('category', 'plan_preset');
            const linkedPreset = allPresets?.find(p => p.id === meta.plan_preset_id);
            if (linkedPreset) {
              setPlanName(meta.request_type || 'Treatment Plan');
              setSelectedPresetId(linkedPreset.id);
              applyPresetSections(linkedPreset.fields as any[] || []);
              return;
            }
          }
          // Fallback: look up case request by ID and find request type → plan preset chain
          if (meta.source === 'case_request' && meta.case_request_id) {
            const { data: caseReq } = await supabase.from('case_requests').select('request_type').eq('id', meta.case_request_id).single();
            if (caseReq) {
              const { data: allPresets } = await supabase.from('presets').select('id, name, description, category, fields').eq('is_deleted', false).in('category', ['request_type', 'plan_preset']);
              if (allPresets) {
                const reqType = allPresets.find(p => p.category === 'request_type' && p.name === caseReq.request_type);
                const linkedPresetId = reqType?.description;
                if (linkedPresetId) {
                  const linkedPreset = allPresets.find(p => p.id === linkedPresetId);
                  if (linkedPreset) {
                    setPlanName(caseReq.request_type || 'Treatment Plan');
                    setSelectedPresetId(linkedPreset.id);
                    applyPresetSections(linkedPreset.fields as any[] || []);
                    return;
                  }
                }
              }
            }
          }
        } catch { /* notes is not JSON, skip */ }
      }
    }

    // Final fallback: find case requests linked to the patient
    const { data: phaseData } = await supabase.from('phases').select('patient_id').eq('id', pId).single();
    if (phaseData?.patient_id) {
      const { data: caseReqs } = await supabase.from('case_requests').select('request_type').eq('patient_id', phaseData.patient_id).order('created_at', { ascending: false }).limit(1);
      if (caseReqs && caseReqs.length > 0) {
        const { data: allPresets } = await supabase.from('presets').select('id, name, description, category, fields').eq('is_deleted', false).in('category', ['request_type', 'plan_preset']);
        if (allPresets) {
          const reqType = allPresets.find(p => p.category === 'request_type' && p.name === caseReqs[0].request_type);
          const linkedPresetId = reqType?.description;
          if (linkedPresetId) {
            const linkedPreset = allPresets.find(p => p.id === linkedPresetId);
            if (linkedPreset) {
              setPlanName(caseReqs[0].request_type || 'Treatment Plan');
              setSelectedPresetId(linkedPreset.id);
              applyPresetSections(linkedPreset.fields as any[] || []);
            }
          }
        }
      }
    }
  };

  const loadPresetById = (presetId: string) => {
    const preset = planPresets.find(p => p.id === presetId);
    if (!preset) return;
    // Clear existing sections
    setIprSections([]); setMovementSections([]); setImageSections([]);
    setVideoSections([]); setAudioSections([]); setFeasibilitySections([]);
    setModelSections([]); setCephSections([]); setToothChartSections([]); setTableSections([]); setEmbedSections([]); setFormSections([]);
    setSelectedPresetId(presetId);
    applyPresetSections(preset.fields || []);
    toast.success(`Loaded preset: ${preset.name}`);
  };

  /** Re-apply the current preset's section TITLES onto already-loaded plan
   *  sections by ordinal match within section_type. Does not change data — only
   *  updates `data_json._builder.section_title` so tab labels follow renames. */
  const syncSectionTitlesFromPreset = () => {
    const preset = planPresets.find(p => p.id === selectedPresetId);
    if (!preset) { toast.error('Select a preset first'); return; }
    const builderSections = normalizeFields(preset.fields as unknown);
    const ELEMENT_TO_TYPE: Record<string, string[]> = {
      ipr_data: ['ipr'], ipr_only: ['ipr'], ipr_combined: ['ipr', 'movement'],
      tooth_movement: ['movement'], movement_only: ['movement'],
      feasibility: ['feasibility'],
      image: ['image'], images: ['image'], gallery: ['image'],
      video: ['video'], audio: ['audio'],
      model_analysis: ['model_analysis'], cephalometric: ['cephalometric'],
      tooth_chart: ['tooth_chart'], table: ['table'], key_value_table: ['table'],
      embed_url: ['embed'],
    };
    const byType: Record<string, string[]> = {};
    const bySectionId: Record<string, string> = {};
    const byElementId: Record<string, string> = {};
    builderSections.forEach((s) => s.elements.forEach((el) => {
      if (s.id) bySectionId[s.id] = s.title;
      if (el.id) byElementId[el.id] = s.title;
      (ELEMENT_TO_TYPE[el.type] || []).forEach((t) => { (byType[t] ||= []).push(s.title); });
    }));
    const overlay = (list: SectionItem[], typeKey: string): SectionItem[] => list.map((sec, i) => {
      const sectionId = sec.data_json?._builder?.section_id || sec.data_json?.element?.section_id;
      const elementId = sec.data_json?._builder?.element_id || sec.data_json?.element?.id;
      const newTitle = (sectionId && bySectionId[sectionId]) || (elementId && byElementId[elementId]) || byType[typeKey]?.[i];
      if (!newTitle) return sec;
      const builder = { ...(sec.data_json?._builder || {}), section_title: newTitle };
      return { ...sec, data_json: { ...(sec.data_json || {}), _builder: builder, section_title: newTitle } };
    });
    setIprSections((prev) => overlay(prev, 'ipr'));
    setMovementSections((prev) => overlay(prev, 'movement'));
    setFeasibilitySections((prev) => overlay(prev, 'feasibility'));
    setImageSections((prev) => overlay(prev, 'image'));
    setVideoSections((prev) => overlay(prev, 'video'));
    setAudioSections((prev) => overlay(prev, 'audio'));
    setModelSections((prev) => overlay(prev, 'model_analysis'));
    setCephSections((prev) => overlay(prev, 'cephalometric'));
    setToothChartSections((prev) => overlay(prev, 'tooth_chart'));
    setTableSections((prev) => overlay(prev, 'table'));
    setEmbedSections((prev) => overlay(prev, 'embed'));
    toast.success('Section names updated — click Save to keep them');
  };

  const builderMetaFor = (f: any) => ({
    section_id: f.section_id,
    section_title: f.section_title,
    section_sort_order: typeof f.section_sort_order === 'number' ? f.section_sort_order : 0,
    element_id: f.id,
    element_label: f.label,
    element_type: f.type,
    element_sort_order: typeof f.element_sort_order === 'number' ? f.element_sort_order : 0,
  });

  const withBuilderMeta = (data: any, f: any) => ({ ...(data || {}), _builder: builderMetaFor(f), section_title: f.section_title });

  const emptyIprDataFor = (f: any) => withBuilderMeta(blankManualIPR(), f);
  const emptyMovementDataFor = (f: any) => withBuilderMeta({ maxilla: { teeth: [], parameters: {} }, mandible: { teeth: [], parameters: {} }, extractions: { maxilla: [], mandible: [] } }, f);

  const preserveSectionMeta = (data: any, existing?: SectionItem) => {
    const builder = existing?.data_json?._builder;
    if (!builder) return data;
    return { ...(data || {}), _builder: builder, section_title: existing?.data_json?.section_title || builder.section_title };
  };

  const isEmptyIPRSection = (section: SectionItem) => {
    const data = section.data_json as IPRData | null;
    return !data || (['maxilla', 'mandible'] as const).every(arch => (data[arch]?.steps || []).every(step => step.step.toLowerCase() === 'total' && Object.values(step.values).every(value => value == null || value === 0))) && !Object.keys((data as any).toothAnnotations || {}).length;
  };

  const isEmptyMovementSection = (section: SectionItem) => {
    const data = section.data_json as ToothMovementData | null;
    return !data || ((data.maxilla?.teeth?.length || 0) === 0 && (data.mandible?.teeth?.length || 0) === 0);
  };

  const sectionSortValue = (section: SectionItem, fallback: number) => {
    const meta = section.data_json?._builder;
    if (!meta) return fallback;
    const sectionOrder = typeof meta.section_sort_order === 'number' ? meta.section_sort_order : 999;
    const elementOrder = typeof meta.element_sort_order === 'number' ? meta.element_sort_order : 0;
    const typeOffset: Record<string, number> = { feasibility: 1, ipr: 2, movement: 3, image: 4, video: 5, audio: 6, model_analysis: 7, cephalometric: 8, tooth_chart: 9, table: 10, embed: 11, form: 12 };
    return sectionOrder * 1000 + elementOrder * 20 + (typeOffset[section.section_type] || 19);
  };

  const applyPresetSections = (rawFields: unknown) => {
    // Tolerate both legacy flat shape and new sectioned shape from FormBuilder.
    // Each element becomes one plan-section row; if it came from a multi-element
    // builder section, prefix its caption with the section title so users see the
    // grouping in the editor.
    const sections = normalizeFields(rawFields);
    const flat = flattenForLegacy(sections);
    flat.forEach((f: any) => {
      const sectionTitle = String(f.section_title || '');
      const elementLabel = String(f.label || '');
      const caption = sectionTitle && sectionTitle !== elementLabel
        ? `${sectionTitle} — ${elementLabel || ''}`.replace(/ — $/, '')
        : elementLabel || sectionTitle;
      const item: SectionItem = { section_type: '', data_json: withBuilderMeta(null, f), file_url: null, caption, sort_order: 0 };
      /** Build the generic form-element payload: required/options/min/max are
       *  preserved in data_json.element so the renderer can show mandatory marks,
       *  render checkboxes/dropdowns with the right options, and the saver can
       *  validate against the original preset rules. `value` is null on first apply. */
      const pushForm = (formType: string) => {
        setFormSections(prev => [...prev, {
          ...item,
          section_type: 'form',
          data_json: {
            _builder: builderMetaFor(f),
            section_title: f.section_title,
            element: {
              id: f.id, section_id: f.section_id, section_title: f.section_title,
              type: formType, label: f.label, description: f.description,
              required: !!f.required, options: f.options, allow_multiple: !!f.allow_multiple,
              min: f.min, max: f.max, visible_when: f.visible_when,
            },
            value: null,
          },
          sort_order: prev.length,
        }]);
        setOpenSections(p => ({ ...p, form: true }));
      };
      switch (f.type) {
        case 'ipr_data': item.section_type = 'ipr'; setIprSections(prev => [...prev, { ...item, data_json: emptyIprDataFor(f), sort_order: prev.length }]); setOpenSections(p => ({ ...p, ipr: true })); break;
        case 'ipr_only': item.section_type = 'ipr'; setIprSections(prev => [...prev, { ...item, data_json: emptyIprDataFor(f), sort_order: prev.length }]); setOpenSections(p => ({ ...p, ipr: true })); break;
        case 'tooth_movement': item.section_type = 'movement'; setMovementSections(prev => [...prev, { ...item, data_json: emptyMovementDataFor(f), sort_order: prev.length }]); setOpenSections(p => ({ ...p, movement: true })); break;
        case 'movement_only': item.section_type = 'movement'; setMovementSections(prev => [...prev, { ...item, data_json: emptyMovementDataFor(f), sort_order: prev.length }]); setOpenSections(p => ({ ...p, movement: true })); break;
        case 'ipr_combined':
          setIprSections(prev => [...prev, { ...item, section_type: 'ipr', data_json: emptyIprDataFor(f), sort_order: prev.length }]);
          setMovementSections(prev => [...prev, { ...item, section_type: 'movement', data_json: emptyMovementDataFor(f), sort_order: prev.length }]);
          setOpenSections(p => ({ ...p, ipr: true, movement: true }));
          break;
        case 'feasibility': item.section_type = 'feasibility'; setFeasibilitySections(prev => [...prev, { ...item, data_json: withBuilderMeta({}, f), sort_order: prev.length }]); setOpenSections(p => ({ ...p, feasibility: true })); break;
        case 'image':
        case 'images': item.section_type = 'image'; setImageSections(prev => [...prev, { ...item, sort_order: prev.length }]); setOpenSections(p => ({ ...p, images: true })); break;
        case 'gallery': item.section_type = 'image'; setImageSections(prev => [...prev, { ...item, sort_order: prev.length }]); setOpenSections(p => ({ ...p, images: true })); break;
        case 'video': item.section_type = 'video'; setVideoSections(prev => [...prev, { ...item, sort_order: prev.length }]); setOpenSections(p => ({ ...p, videos: true })); break;
        case 'audio': item.section_type = 'audio'; setAudioSections(prev => [...prev, { ...item, sort_order: prev.length }]); setOpenSections(p => ({ ...p, audio: true })); break;
        case 'model_analysis': item.section_type = 'model_analysis'; setModelSections(prev => [...prev, { ...item, sort_order: prev.length }]); setOpenSections(p => ({ ...p, model: true })); break;
        case 'cephalometric': item.section_type = 'cephalometric'; setCephSections(prev => [...prev, { ...item, sort_order: prev.length }]); setOpenSections(p => ({ ...p, ceph: true })); break;
        case 'tooth_chart':
          setToothChartSections(prev => [...prev, { ...item, section_type: 'tooth_chart', data_json: withBuilderMeta({ teeth: [], notes: '' }, f), sort_order: prev.length }]);
          setOpenSections(p => ({ ...p, tooth_chart: true }));
          break;
        case 'embed_url':
          setEmbedSections(prev => [...prev, {
            ...item,
            section_type: 'embed',
            data_json: withBuilderMeta({ embed_key: crypto.randomUUID(), aspect: '16/9', mask_corners: ['top-right'] }, f),
            sort_order: prev.length,
          }]);
          setOpenSections(p => ({ ...p, embeds: true }));
          break;
        case 'table':
        case 'key_value_table':
          item.section_type = 'table'; setTableSections(prev => [...prev, { ...item, data_json: withBuilderMeta(emptyTableData(), f), sort_order: prev.length }]); setOpenSections(p => ({ ...p, tables: true })); break;
        // All FormBuilder form primitives become rows in the new generic Form section
        // so admins actually see them in the plan after picking a preset.
        case 'single_line': case 'text':
        case 'multi_line': case 'textarea':
        case 'wysiwyg':
        case 'number':
        case 'date':
        case 'yes_no':
        case 'radio':
        case 'checkbox':
        case 'dropdown':
        case 'notes':
        case 'file':
        case 'pdf_doc':
        case 'html_doc':
        case 'key_value_table':
        case 'signature':
          pushForm(String(f.type));
          break;
        default: break;
      }
    });
  };

  const toggleSection = (key: string) => {
    setOpenSections(prev => ({ ...prev, [key]: !prev[key] }));
  };

  const isTemporaryMediaUrl = (url: string | null | undefined) => Boolean(url?.startsWith('blob:'));

  const uploadSectionFile = async (section: SectionItem, currentPlanId: string, patientId: string | null): Promise<{ url: string | null; storage_path: string | null; asset_id?: string; mime?: string; size?: number; name?: string }> => {
    if (!section.file) {
      // No new file: keep existing permanent URL, clear blob URLs
      const value = section.data_json?.value;
      const valueUrl = typeof value === 'string' ? value : value?.file_url || value?.url || null;
      const existingUrl = isTemporaryUrl(section.file_url) ? (isTemporaryUrl(valueUrl) ? null : valueUrl) : section.file_url;
      const existingPath = section.data_json?.storage_path || value?.storage_path || value?.path || null;
      return { url: existingUrl, storage_path: existingPath };
    }
    if (!user?.id) throw new Error('You must be signed in to upload media.');

    const { data_json, media_key } = ensureMediaKey(section.data_json);
    section.data_json = data_json;
    void media_key;
    try {
      const up = await uploadAsset(section.file, {
        context: 'plan',
        caseId: patientId,
        folder: `plans/${currentPlanId}/${section.section_type}`,
        tags: ['plan', `plan:${currentPlanId}`, section.section_type],
      });
      await linkAssetTo(up.asset_id, 'plan', currentPlanId);
      return { url: up.file_url, storage_path: up.storage_path, asset_id: up.asset_id, mime: up.mime, size: up.size, name: up.name };
    } catch (e: any) {
      throw new Error(`Failed to upload ${section.caption || section.section_type}. Please try again.`);
    }
  };

  const loadPlan = async (planId: string) => {
    const { data: plan, error } = await supabase.from('treatment_plans').select('*').eq('id', planId).maybeSingle();
    // A failed read is not a missing plan — never navigate the clinician away
    // from a plan that may exist, and never lose unsaved context silently.
    if (error) {
      toast.error(`Could not load this plan: ${readErrorMessage(error)}`, {
        action: { label: 'Retry', onClick: () => loadPlan(planId) },
      });
      return;
    }
    if (!plan) { toast.error('Plan not found'); navigate('/'); return; }

    setPlanName(plan.plan_name);
    setPlanDate(plan.plan_date || '');
    setNotes(plan.notes || '');
    setPhaseId(plan.phase_id);
    setPlanStatus(plan.status || 'draft');
    setPlanLocked(!!(plan as any).locked_at);
    setPlanSupersededBy((plan as any).superseded_by || null);
    setPlanRevision((plan as any).revision_number || 1);
    if ((plan as any).locked_at) setIsEditing(false);
    // Load owner (clinic / doctor) from the case for the header chips.
    if (plan.phase_id) {
      supabase.from('phases').select('patient_id').eq('id', plan.phase_id).single()
        .then(({ data }) => {
          if (!data?.patient_id) return;
          setOwnerPatientId(data.patient_id);
          supabase.from('patients').select('clinic_name, doctor_name, patient_name').eq('id', data.patient_id).single()
            .then(({ data: pt }) => {
              setOwnerClinic(pt?.clinic_name || null);
              setOwnerDoctor(pt?.doctor_name || null);
              setOwnerPatientName(pt?.patient_name || null);
            });
        });
    }
    // Resolve renamed preset section titles so view-mode tabs reflect the
    // latest preset rename even for legacy plans without _builder metadata.
    const sourcePresetId = (plan as any).plan_preset_id || null;
    void resolvePresetFieldsForPlan({ id: planId, notes: plan.notes, plan_preset_id: sourcePresetId }).then((f) => setResolvedPresetFields(f));
    // Auto-select the source preset so the "Sync section names" button appears
    // for legacy plans that don't already have selectedPresetId set.
    void resolvePresetIdForPlan({ id: planId, notes: plan.notes, plan_preset_id: sourcePresetId }).then((pid) => {
      if (pid) setSelectedPresetId((prev) => prev || pid);
    });
    // Respect an explicit `?edit=1` in the URL — otherwise saved/published
    // plans open read-only. Without this guard the Edit button click set
    // edit=true, then loadPlan() forced it back to false, producing the
    // "edit button still showing + sections still deletable" glitch.
    if ((plan.status === 'published' || plan.status === 'saved') && searchParams.get('edit') !== '1') {
      setIsEditing(false);
    }

    const { data: sections } = await supabase.from('plan_sections').select('*').eq('plan_id', planId).order('sort_order');
    if (sections) {
      const ipr: SectionItem[] = [], mov: SectionItem[] = [], img: SectionItem[] = [],
        vid: SectionItem[] = [], aud: SectionItem[] = [], feas: SectionItem[] = [],
        model: SectionItem[] = [], ceph: SectionItem[] = [], tooth: SectionItem[] = [], tbl: SectionItem[] = [],
        emb: SectionItem[] = [], frm: SectionItem[] = [];

      sections.forEach(s => {
        // Resolve media URL from storage_path if file_url is missing/blob
        const resolvedUrl = resolveMediaUrl(s);
        const item: SectionItem = { id: s.id, section_type: s.section_type, data_json: s.data_json, file_url: resolvedUrl, caption: s.caption || '', sort_order: s.sort_order };
        switch (s.section_type) {
          case 'ipr': ipr.push(item); break;
          case 'movement': mov.push(item); break;
          case 'image': img.push(item); break;
          case 'video': vid.push(item); break;
          case 'audio': aud.push(item); break;
          case 'feasibility': feas.push(item); break;
          case 'model_analysis': model.push(item); break;
          case 'cephalometric': ceph.push(item); break;
          case 'tooth_chart': tooth.push(item); break;
          case 'table': tbl.push(item); break;
          case 'embed': emb.push(item); break;
          case 'form': frm.push(item); break;
        }
      });

      const hasSavedIPRGrid = ipr.some(section =>
        (section.data_json?.maxilla?.steps?.length || 0) > 0 || (section.data_json?.mandible?.steps?.length || 0) > 0,
      );
      if (!hasSavedIPRGrid) {
        const movementWithTeeth = mov.find((section) =>
          (section.data_json?.maxilla?.teeth?.length || 0) > 0 || (section.data_json?.mandible?.teeth?.length || 0) > 0,
        );
        if (movementWithTeeth) {
          const movementData = movementWithTeeth.data_json as ToothMovementData;
          const blankIpr = createBlankIPRFromMovement(movementData);
          if (blankIpr.maxilla.steps.length || blankIpr.mandible.steps.length) {
            const existingIpr = ipr[0];
            const existingBuilder = existingIpr?.data_json?._builder;
            const fallbackIpr = {
              section_type: 'ipr',
              data_json: {
                ...blankIpr,
                extractions: movementData.extractions || detectExtractions(movementData),
                ...(existingBuilder ? { _builder: existingBuilder, section_title: existingIpr?.data_json?.section_title || existingBuilder.section_title } : {}),
              },
              file_url: null,
              caption: existingIpr?.caption || 'IPR 1 (combined)',
              sort_order: 50,
            };
            if (ipr.length > 0) ipr[0] = { ...existingIpr, ...fallbackIpr };
            else ipr.push(fallbackIpr);
          }
        }
      }

      setIprSections(ipr); setMovementSections(mov); setImageSections(img);
      setVideoSections(vid); setAudioSections(aud); setFeasibilitySections(feas);
      setModelSections(model); setCephSections(ceph); setToothChartSections(tooth);
      setTableSections(tbl);
      setEmbedSections(emb);
      setFormSections(frm);

      setOpenSections(prev => ({
        ...prev,
        feasibility: feas.length > 0,
        ipr: ipr.length > 0,
        movement: mov.length > 0,
        images: img.length > 0,
        videos: vid.length > 0,
        audio: aud.length > 0,
        model: model.length > 0,
        ceph: ceph.length > 0,
        tooth_chart: tooth.length > 0,
        tables: tbl.length > 0,
        embeds: emb.length > 0,
        form: frm.length > 0,
      }));
    }
  };

  // Admins editing a saved plan see the stored viewer link so they can change it.
  useEffect(() => {
    if (!isAdmin || !planId || embedSections.length === 0) return;
    let alive = true;
    (async () => {
      for (const section of embedSections) {
        const key = section.data_json?.embed_key;
        if (!key || embedUrlDrafts[key] !== undefined) continue;
        try {
          const row: any = await callGetPlanEmbedUrl({ data: { plan_id: planId, section_key: key } });
          if (alive && row?.url) setEmbedUrlDrafts(prev => ({ ...prev, [key]: row.url }));
        } catch { /* non-admins and missing rows are expected */ }
      }
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin, planId, embedSections.length]);

  const savePlan = async (): Promise<string | null> => {
    if (!user || !phaseId) return null;
    // Edit-mode gate: a saved/published plan can only be re-saved while explicitly editing.
    // This makes the "Edit" button meaningful — view mode is now truly read-only.
    if (!isEditing && !isNew && planId) {
      toast.error('Click "Edit" to make changes.');
      return null;
    }
    setSaving(true);
    try {
      let currentPlanId = planId;
      const wasNewPlan = !currentPlanId;
      if (!currentPlanId) {
        const { data, error } = await createTreatmentPlan({ phase_id: phaseId, plan_name: planName, plan_date: planDate || null, notes: notes || null, plan_preset_id: selectedPresetId });
        if (error) throw error;
        currentPlanId = data.id;
        setPlanId(currentPlanId);
      } else {
        await updateTreatmentPlanMeta(currentPlanId, { plan_name: planName, plan_date: planDate || null, notes: notes || null, plan_preset_id: selectedPresetId });
      }

      const allSections: SectionItem[] = [
        ...feasibilitySections, ...iprSections, ...movementSections, ...imageSections,
        ...videoSections, ...audioSections, ...modelSections, ...cephSections,
        ...toothChartSections, ...tableSections, ...embedSections, ...formSections,
      ]
        .map((s, i) => ({ ...s, sort_order: sectionSortValue(s, i * 10) }))
        .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));

      if (!currentPlanId) throw new Error('Failed to save plan.');

      const { data: phaseData } = await supabase.from('phases').select('patient_id').eq('id', phaseId).single();
      const patientId = phaseData?.patient_id || null;

      // Upload media and ensure stable identity
      const mediaKeys: string[] = [];
      for (const section of allSections) {
        // Ensure media sections have stable keys
        if (['image', 'video', 'audio', 'model_analysis', 'cephalometric', 'pdf_doc', 'html_doc', 'file', 'form'].includes(section.section_type)) {
          const { data_json, media_key } = ensureMediaKey(section.data_json);
          section.data_json = data_json;
          mediaKeys.push(media_key);
        }
        const result = await uploadSectionFile(section, currentPlanId, patientId);
        section.file_url = result.url;
        if (result.storage_path) {
          section.data_json = { ...(section.data_json || {}), storage_path: result.storage_path };
        }
        if (section.section_type === 'form' && result.storage_path) {
          const elementType = section.data_json?.element?.type;
          if (['pdf_doc', 'html_doc', 'file', 'image', 'gallery', 'video', 'audio'].includes(elementType)) {
            section.data_json = {
              ...(section.data_json || {}),
              value: {
                ...(typeof section.data_json?.value === 'object' && section.data_json.value ? section.data_json.value : {}),
                file_url: result.url,
                url: result.url,
                storage_path: result.storage_path,
                asset_id: result.asset_id || section.data_json?.value?.asset_id,
                name: result.name || section.data_json?.value?.name || section.caption,
                mime: result.mime || section.data_json?.value?.mime,
                size: result.size || section.data_json?.value?.size,
              },
            };
          }
        }
      }

      await svcDeletePlanSections(currentPlanId);
      const sectionInserts = allSections.map(s => ({ plan_id: currentPlanId, section_type: s.section_type, data_json: s.data_json, file_url: s.file_url, caption: s.caption || null, sort_order: s.sort_order }));
      if (sectionInserts.length > 0) {
        // Surface a rejected insert instead of silently losing every section.
        const { error: sectionError } = (await insertPlanSections(sectionInserts)) as any;
        if (sectionError) throw new Error(sectionError.message || 'Plan content could not be saved.');
      }

      // Hidden viewer URLs live in plan_embeds (admin-only), keyed by embed_key.
      for (const section of embedSections) {
        const key = section.data_json?.embed_key;
        if (!key) continue;
        const draft = embedUrlDrafts[key];
        if (!draft || !draft.trim()) continue;
        try {
          await callSavePlanEmbed({ data: {
            plan_id: currentPlanId,
            section_key: key,
            url: draft.trim(),
            label: section.caption || null,
            aspect: section.data_json?.aspect || '16/9',
            mask_corners: section.data_json?.mask_corners || ['top-right'],
          } });
        } catch (e: any) {
          toast.error(e?.message || 'Could not save the viewer link.');
        }
      }

      if (phaseData?.patient_id) {
        for (const section of allSections) {
          if (['image', 'video', 'audio', 'model_analysis', 'cephalometric', 'pdf_doc', 'html_doc', 'file', 'form'].includes(section.section_type) && section.file_url && !isTemporaryUrl(section.file_url)) {
            await syncMediaToAssets({
              fileUrl: section.file_url,
              fileName: section.caption || `${section.section_type} — ${planName}`,
              sectionType: section.section_type,
              mediaKey: section.data_json?.media_key || '',
              planId: currentPlanId,
              patientId: phaseData.patient_id,
              planName,
            });
          }
        }
        await softDeleteRemovedMedia(mediaKeys, phaseData.patient_id);
      }

      toast.success('Plan saved!');

      // Strip ?edit=1 from URL so the back-button / bookmarks don't reopen edit mode.
      if (searchParams.get('edit')) {
        const next = new URLSearchParams(searchParams);
        next.delete('edit');
        setSearchParams(next, { replace: true });
      }
      setIsEditing(false);

      // Consolidate the "/plan/new" tab into the real plan tab so subsequent
      // edits don't open a duplicate tab — see useOpenTabs.
      if (wasNewPlan && currentPlanId) {
        try { closeTab('/plan/new'); } catch { /* ignore */ }
        navigate(`/plan/${currentPlanId}`, { replace: true });
      }

      return currentPlanId;
    } catch (err: any) {
      toast.error(err.message || 'Failed to save');
      return null;
    } finally {
      setSaving(false);
    }
  };

  const publishPlan = async () => {
    // Block publish when any required preset field is empty.
    const missing: string[] = [];
    formSections.forEach((s) => {
      const el = s.data_json?.element;
      if (!el?.required) return;
      const v = s.data_json?.value;
      const empty = v == null || v === '' || (Array.isArray(v) && v.length === 0);
      if (empty) missing.push(el.label || s.caption || 'Field');
    });
    if (missing.length > 0) {
      toast.error(`Fill required fields before publishing: ${missing.slice(0, 4).join(', ')}${missing.length > 4 ? ` and ${missing.length - 4} more` : ''}`);
      return;
    }
    const currentPlanId = await savePlan();
    if (!currentPlanId) return;
    // Ensure share_token exists
    let shareToken: string | null = null;
    const { data: currentPlan } = await supabase.from('treatment_plans').select('share_token').eq('id', currentPlanId).single();
    if (!currentPlan?.share_token) {
      shareToken = crypto.randomUUID();
      await setPlanShareToken(currentPlanId, shareToken);
    } else {
      shareToken = currentPlan.share_token;
    }
    const { error } = await svcSetPlanStatus(currentPlanId, 'published', planStatus);
    if (error) { toast.error(error.message || 'Failed to publish'); } else {
      setPlanStatus('published');
      const url = `${SHARE_BASE_URL}/report/${shareToken}`;
      navigator.clipboard.writeText(url);
      toast.success('Published! Share link copied.');
      await logAction({ action: 'Publish Plan', target_type: 'plan', target_id: currentPlanId, target_name: planName, user_id: user?.id || '', user_name: user?.email || '', details: 'Plan published and share link generated' });
      // Alert the project's clinic team and app admins (only on a real transition).
      if (planStatus !== 'published' && phaseId) {
        try {
          const { data: ph } = await supabase.from('phases').select('patient_id').eq('id', phaseId).maybeSingle();
          const pid = ph?.patient_id || null;
          if (pid) {
            const { sendNotification } = await import('@/lib/notifications');
            await sendNotification({
              eventType: 'plan_published',
              patientId: pid,
              placeholders: { plan_name: planName || 'Treatment plan', report_url: url },
              link: `/patient/${pid}#plans`,
              actorUserId: user?.id,
            } as never);
          }
        } catch (e) { console.warn('plan publish notify failed', e); }
      }
    }
  };

  const unpublishPlan = async () => {
    if (!planId) return;
    const { error } = await svcSetPlanStatus(planId, 'saved', 'published');
    if (error) { toast.error(error.message || 'Failed to unpublish'); } else {
      setPlanStatus('saved');
      setIsEditing(true);
      toast.success('Plan unpublished. It is now editable.');
      await logAction({ action: 'Unpublish Plan', target_type: 'plan', target_id: planId, target_name: planName, user_id: user?.id || '', user_name: user?.email || '', details: 'Plan unpublished and reverted to saved state' });
    }
  };

  const saveAsTemplate = async () => {
    if (!user) return;
    // Prompt for the exact preset name the user wants (no auto "Template" suffix).
    const proposed = window.prompt('Save as preset — name:', planName || 'New Plan Preset');
    if (proposed == null) return;
    const presetName = proposed.trim();
    if (!presetName) { toast.error('Preset name is required'); return; }

    // Group live plan sections back into BuilderSection[] so the resulting
    // preset opens cleanly in Presets → Plan Presets and keeps section titles.
    type El = { id: string; kind: 'element'; type: string; label: string; required: false };
    type Sec = { id: string; kind: 'section'; title: string; elements: El[] };
    const sections: Sec[] = [];
    const pushInto = (title: string, el: El) => {
      const existing = sections.find(s => s.title === title);
      if (existing) existing.elements.push(el);
      else sections.push({ id: crypto.randomUUID(), kind: 'section', title, elements: [el] });
    };
    const asEl = (label: string, type: string): El => ({
      id: crypto.randomUUID(), kind: 'element', type, label, required: false,
    });
    const sectionTitleOf = (s: SectionItem, fallback: string) =>
      (s.data_json?._builder?.section_title as string | undefined)?.trim()
      || (s.data_json?.element?.section_title as string | undefined)?.trim()
      || fallback;

    feasibilitySections.forEach(s => pushInto(sectionTitleOf(s, 'Feasibility'), asEl(s.caption || 'Feasibility', 'feasibility')));
    iprSections.forEach(s => pushInto(sectionTitleOf(s, 'IPR'), asEl(s.caption || 'IPR Data', 'ipr_data')));
    movementSections.forEach(s => pushInto(sectionTitleOf(s, 'Tooth Movement'), asEl(s.caption || 'Movement', 'tooth_movement')));
    imageSections.forEach(s => pushInto(sectionTitleOf(s, 'Images'), asEl(s.caption || 'Image', 'image')));
    videoSections.forEach(s => pushInto(sectionTitleOf(s, 'Videos'), asEl(s.caption || 'Video', 'video')));
    audioSections.forEach(s => pushInto(sectionTitleOf(s, 'Audio'), asEl(s.caption || 'Audio', 'audio')));
    modelSections.forEach(s => pushInto(sectionTitleOf(s, 'Model Analysis'), asEl(s.caption || 'Model Analysis', 'model_analysis')));
    cephSections.forEach(s => pushInto(sectionTitleOf(s, 'Cephalometric'), asEl(s.caption || 'Cephalometric', 'cephalometric')));
    tableSections.forEach(s => pushInto(sectionTitleOf(s, 'Tables'), asEl(s.caption || 'Table', 'table')));
    toothChartSections.forEach(s => pushInto(sectionTitleOf(s, 'Tooth Chart'), asEl(s.caption || 'Tooth Chart', 'tooth_chart')));
    embedSections.forEach(s => pushInto(sectionTitleOf(s, 'Viewer'), asEl(s.caption || 'Embedded viewer', 'embed_url')));
    formSections.forEach(s => {
      const el = s.data_json?.element || {};
      const title = sectionTitleOf(s, 'Form');
      pushInto(title, asEl(el.label || s.caption || 'Field', el.type || 'single_line'));
    });

    if (sections.length === 0) {
      toast.error('No sections to save as template');
      return;
    }

    const { error } = await insertPlanPreset({
      name: presetName,
      fee_usd: 0,
      type: 'case',
      category: 'plan_preset',
      user_id: user.id,
      description: `Template from plan: ${planName}`,
      fields: sections as any,
    });

    if (!error) {
      toast.success(`Saved "${presetName}" to Presets → Plan Presets.`);
    } else {
      toast.error('Failed to save template');
    }
  };

  const handleIPRUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    // Always reset so selecting the same file again re-fires onChange (browsers
    // skip the event when the value is unchanged).
    e.target.value = '';
    if (!file) return;
    try {
      let content: string;
      try { content = await readFileAsText(file); if (!content.includes('Maxilla') && !content.includes('maxilla') && !content.includes('Step')) content = await readFileAsTextUTF8(file); } catch { content = await readFileAsTextUTF8(file); }
      const parsed = parseIPRCSV(content);
      setIprSections(prev => {
        const targetIndex = prev.findIndex((section, index) => index === activeIprIndex && isEmptyIPRSection(section));
        if (targetIndex >= 0) {
          const next = [...prev];
          next[targetIndex] = { ...next[targetIndex], data_json: preserveSectionMeta(parsed, next[targetIndex]) };
          setActiveIprIndex(targetIndex);
          return next;
        }
        setActiveIprIndex(prev.length);
        return [...prev, { section_type: 'ipr', data_json: parsed, file_url: null, caption: `IPR ${prev.length + 1}`, sort_order: prev.length }];
      });
      setOpenSections(prev => ({ ...prev, ipr: true }));
      toast.success('IPR data parsed!');
    } catch { toast.error('Failed to parse IPR CSV'); }
  };

  const handleMovementUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      let content: string;
      try { content = await readFileAsText(file); if (!content.includes('Maxilla') && !content.includes('maxilla') && !content.includes('Tooth')) content = await readFileAsTextUTF8(file); } catch { content = await readFileAsTextUTF8(file); }
      const parsed = parseToothMovementCSV(content);
      setMovementSections(prev => {
        const targetIndex = prev.findIndex((section, index) => index === activeMovementIndex && isEmptyMovementSection(section));
        if (targetIndex >= 0) {
          const next = [...prev];
          next[targetIndex] = { ...next[targetIndex], data_json: preserveSectionMeta(parsed, next[targetIndex]) };
          setActiveMovementIndex(targetIndex);
          return next;
        }
        setActiveMovementIndex(prev.length);
        return [...prev, { section_type: 'movement', data_json: parsed, file_url: null, caption: `Movement ${prev.length + 1}`, sort_order: prev.length }];
      });
      setOpenSections(prev => ({ ...prev, movement: true }));
      toast.success('Movement data parsed!');
    } catch { toast.error('Failed to parse movement CSV'); }
  };

  const handleCombinedCSVUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      let content: string;
      try { content = await readFileAsText(file); if (!content.includes('Maxilla') && !content.includes('maxilla')) content = await readFileAsTextUTF8(file); } catch { content = await readFileAsTextUTF8(file); }
      const { ipr, movement } = parseCombinedCSV(content);
      // Extractions are an explicit user annotation (see IPR diagram tooth
      // popover). We no longer auto-derive them from blank movement cells —
      // that misclassified teeth like 47/48/37 (no planned movement) as
      // missing and struck them out in red.
      const extractions = { maxilla: [] as string[], mandible: [] as string[] };
      const hasIPR = ['maxilla', 'mandible'].some(arch =>
        ipr[arch as 'maxilla' | 'mandible']?.steps?.some(s => Object.values(s.values).some(v => v && v > 0))
      );
      const hasIPRGrid = ['maxilla', 'mandible'].some(arch => {
        const key = arch as 'maxilla' | 'mandible';
        return ipr[key]?.steps?.length > 0 || movement[key]?.teeth?.length > 0;
      });
      const hasUpperIPR = ipr.maxilla.steps.some(s => Object.values(s.values).some(v => v && v > 0));
      const hasLowerIPR = ipr.mandible.steps.some(s => Object.values(s.values).some(v => v && v > 0));
      const hasMovement = ['maxilla', 'mandible'].some(arch =>
        Object.keys(movement[arch as 'maxilla' | 'mandible'].parameters).length > 0
      );
      if (hasIPRGrid) {
        setIprSections(prev => {
          const targetIndex = prev.findIndex((section, index) => index === activeIprIndex && isEmptyIPRSection(section));
          const data = { ...ipr, extractions };
          if (targetIndex >= 0) {
            const next = [...prev];
            next[targetIndex] = { ...next[targetIndex], data_json: preserveSectionMeta(data, next[targetIndex]) };
            setActiveIprIndex(targetIndex);
            return next;
          }
          setActiveIprIndex(prev.length);
          return [...prev, { section_type: 'ipr', data_json: data, file_url: null, caption: `IPR ${prev.length + 1} (combined)`, sort_order: prev.length }];
        });
        setOpenSections(prev => ({ ...prev, ipr: true }));
      }
      if (hasMovement) {
        setMovementSections(prev => {
          const targetIndex = prev.findIndex((section, index) => index === activeMovementIndex && isEmptyMovementSection(section));
          if (targetIndex >= 0) {
            const next = [...prev];
            next[targetIndex] = { ...next[targetIndex], data_json: preserveSectionMeta(movement, next[targetIndex]) };
            setActiveMovementIndex(targetIndex);
            return next;
          }
          setActiveMovementIndex(prev.length);
          return [...prev, { section_type: 'movement', data_json: movement, file_url: null, caption: `Movement ${prev.length + 1} (combined)`, sort_order: prev.length }];
        });
        setOpenSections(prev => ({ ...prev, movement: true }));
      }
      // Auto-populate / update the active feasibility section with stage counts
      // detected from the IPR step rows.
      const stages = countStages(ipr);
      if (stages.upper > 0 || stages.lower > 0) {
        setFeasibilitySections(prev => {
          if (prev.length === 0) {
            return [{
              section_type: 'feasibility',
              data_json: {
                complexity: '', extractionType: extractions.maxilla.length || extractions.mandible.length ? 'EXTRACTION' : '',
                upperAlignersCount: stages.upper, lowerAlignersCount: stages.lower,
                upperOvercorrectionStages: '', lowerOvercorrectionStages: '',
                upperArch: stages.upper > 0 ? 'FEASIBLE' : '', lowerArch: stages.lower > 0 ? 'FEASIBLE' : '',
                iprUpper: hasUpperIPR ? 'YES' : 'NO', iprLower: hasLowerIPR ? 'YES' : 'NO',
                attachmentUpper: '', attachmentLower: '',
                extractions,
                notes: '',
              },
              file_url: null, caption: 'Feasibility Report', sort_order: 0,
            }];
          }
          return prev.map((s, i) => i === 0 ? {
            ...s,
            data_json: {
              ...s.data_json,
              upperAlignersCount: stages.upper,
              lowerAlignersCount: stages.lower,
              extractions,
            },
          } : s);
        });
        setOpenSections(prev => ({ ...prev, feasibility: true }));
      }
      toast.success(`Combined CSV parsed! ${hasIPRGrid ? 'IPR grid' : ''}${hasIPRGrid && hasMovement ? ' + ' : ''}${hasMovement ? 'Movement' : ''} loaded${!hasIPR && hasIPRGrid ? ' · no IPR values' : ''}${extractions.maxilla.length + extractions.mandible.length > 0 ? ` · extractions: ${[...extractions.maxilla, ...extractions.mandible].join(', ')}` : ''}.`);
    } catch { toast.error('Failed to parse combined CSV'); }
  };

  const handleVideoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setVideoSections(prev => [...prev, { section_type: 'video', data_json: null, file_url: URL.createObjectURL(file), caption: `Video ${prev.length + 1}`, sort_order: prev.length, file }]);
    setOpenSections(prev => ({ ...prev, videos: true }));
  };

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    const inputEl = e.target;
    if (!files) { inputEl.value = ''; return; }
    const newImages: SectionItem[] = [];
    for (let i = 0; i < files.length; i++) {
      newImages.push({ section_type: 'image', data_json: null, file_url: URL.createObjectURL(files[i]), caption: `Image ${imageSections.length + newImages.length + 1}`, sort_order: imageSections.length + newImages.length, file: files[i] });
    }
    setImageSections(prev => [...prev, ...newImages]);
    setOpenSections(prev => ({ ...prev, images: true }));
    inputEl.value = '';
  };

  const handleAudioRecorded = (blob: Blob, transcription: string) => {
    const file = new File([blob], `recording_${Date.now()}.webm`, { type: blob.type });
    // Caption is intentionally a short label (not the full transcript) so the
    // report's audio card does not render the same text twice — the
    // transcription lives only in data_json.transcription.
    setAudioSections(prev => [...prev, {
      section_type: 'audio',
      data_json: { transcription },
      file_url: URL.createObjectURL(blob),
      caption: `Audio ${prev.length + 1}`,
      sort_order: prev.length,
      file,
    }]);
    setOpenSections(prev => ({ ...prev, audio: true }));
  };

  const handleAudioFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setAudioSections(prev => [...prev, { section_type: 'audio', data_json: null, file_url: URL.createObjectURL(file), caption: `Audio ${prev.length + 1}`, sort_order: prev.length, file }]);
    setOpenSections(prev => ({ ...prev, audio: true }));
  };

  const updateMediaSection = (type: string, index: number, update: (section: SectionItem) => SectionItem) => {
    const apply = (prev: SectionItem[]) => prev.map((section, i) => i === index ? update(section) : section);
    switch (type) {
      case 'image': setImageSections(apply); break;
      case 'video': setVideoSections(apply); break;
      case 'audio': setAudioSections(apply); break;
      case 'model_analysis': setModelSections(apply); break;
    }
  };

  const chooseSectionFile = (type: string, index: number, file: File) => {
    const previewUrl = URL.createObjectURL(file);
    updateMediaSection(type, index, section => selectSectionFile(section, file, previewUrl));
  };

  const clearChosenSectionFile = (type: string, index: number) => {
    updateMediaSection(type, index, clearSectionFile);
  };

  const handlePdfUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingPdf(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      const response = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/analyze-report-pdf`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY}` },
        body: formData,
      });
      if (!response.ok) { const errText = await response.text(); throw new Error(errText || 'Failed to analyze PDF'); }
      const result = await response.json();

      if (result.feasibility) {
        setFeasibilitySections(prev => [...prev, { section_type: 'feasibility', data_json: result.feasibility, file_url: null, caption: 'Feasibility Report', sort_order: prev.length }]);
        setOpenSections(prev => ({ ...prev, feasibility: true }));
      }
      if (result.ipr) {
        setIprSections(prev => [...prev, { section_type: 'ipr', data_json: result.ipr, file_url: null, caption: `IPR ${prev.length + 1} (from PDF)`, sort_order: prev.length }]);
        setOpenSections(prev => ({ ...prev, ipr: true }));
      }
      if (result.movement) {
        setMovementSections(prev => [...prev, { section_type: 'movement', data_json: result.movement, file_url: null, caption: `Movement ${prev.length + 1} (from PDF)`, sort_order: prev.length }]);
        setOpenSections(prev => ({ ...prev, movement: true }));
      }
      if (result.notes) setNotes(prev => prev ? `${prev}\n\n${result.notes}` : result.notes);

      toast.success('PDF analyzed! All sections populated.');
    } catch (err: any) { toast.error(err.message || 'Failed to analyze PDF'); }
    setUploadingPdf(false);
  };

  // AI Parse: Upload image/PDF and use AI to extract clinical content
  const handleAiParse = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!user) return;
    setAiParsing(true);
    try {
      const up = await uploadAsset(file, {
        context: 'plan',
        caseId: null,
        folder: `plans/ai-parse/${user.id}`,
        tags: ['plan', 'ai-parse'],
      });
      // The parser service cannot open a bare private path. Sign through the
      // caller's authorized client immediately before sending it to the AI.
      const fileUrl = await getAssetUrl(up.storage_path || up.file_url, 600);
      if (!fileUrl) throw new Error('The selected file could not be opened for analysis.');

      const result = await callParseDocument({
        data: { fileUrl, context: `${file.name} (${file.type})` },
      });
      const data = (result?.data ?? {}) as Record<string, any>;

      // Auto-populate sections with parsed data
      if (data?.extracted_text) {
        setNotes(prev => prev ? `${prev}\n\n--- AI Parsed ---\n${data.extracted_text}` : data.extracted_text);
      }
      if (data?.instructions) {
        setNotes(prev => prev ? `${prev}\n\nInstructions: ${data.instructions}` : `Instructions: ${data.instructions}`);
      }

      // Add as image section if it's an image
      if (file.type.startsWith('image/')) {
        setImageSections(prev => [...prev, {
          section_type: 'image',
          data_json: { ai_parsed: true, clinical_notes: data?.clinical_notes || '' },
          file_url: fileUrl,
          caption: data?.instructions?.substring?.(0, 60) || `AI Parsed: ${file.name}`,
          sort_order: prev.length,
        }]);
        setOpenSections(prev => ({ ...prev, images: true }));
      }

      // Save as asset if we have a plan and patient
      if (planId && phaseId) {
        const { data: phaseData } = await supabase.from('phases').select('patient_id').eq('id', phaseId).single();
        if (phaseData?.patient_id) {
          await insertPlanAsset({
            file_url: fileUrl,
            file_type: file.type,
            file_size: file.size,
            original_name: file.name,
            category: 'AI Parsed',
            case_id: phaseData.patient_id,
            tags: ['ai-parsed', 'clinical'],
          });
        }
      }

      toast.success('AI analysis complete! Content auto-populated.');
    } catch (err: any) {
      toast.error(err.message || 'AI parse failed');
    }
    setAiParsing(false);
  };

  // Model Analysis - manual entry
  const addEmptyModelAnalysis = () => {
    setModelSections(prev => [...prev, {
      section_type: 'model_analysis',
      data_json: {
        discrepancies: [
          { description: 'Available Space Right Maxilla', norm: '', value: '', diff: '' },
          { description: 'Required Space Right Maxilla', norm: '', value: '', diff: '' },
          { description: 'Available Space Left Maxilla', norm: '', value: '', diff: '' },
          { description: 'Required Space Left Maxilla', norm: '', value: '', diff: '' },
          { description: 'Available Space Right Mandible', norm: '', value: '', diff: '' },
          { description: 'Required Space Right Mandible', norm: '', value: '', diff: '' },
          { description: 'Available Space Left Mandible', norm: '', value: '', diff: '' },
          { description: 'Required Space Left Mandible', norm: '', value: '', diff: '' },
        ],
        anteriorRatio: { norm: '77.2±0.2%', value: '', diff: '' },
        overallRatio: { norm: '91.3±0.3%', value: '', diff: '' },
      },
      file_url: null, caption: 'Model Analysis', sort_order: prev.length,
    }]);
    setOpenSections(prev => ({ ...prev, model: true }));
  };

  // Cephalometric - manual entry
  const addEmptyCephalometric = () => {
    setCephSections(prev => [...prev, {
      section_type: 'cephalometric',
      data_json: {
        cephSvg: null,
        skeletal: [
          { parameter: 'SNA', norm: '82±2', computed: '', inference: '' },
          { parameter: 'SNB', norm: '80±2', computed: '', inference: '' },
          { parameter: 'ANB', norm: '2±2', computed: '', inference: '' },
        ],
        dental: [
          { parameter: 'U1 to NA (°)', norm: '22±2', computed: '', inference: '' },
          { parameter: 'U1 to NA (mm)', norm: '4±1', computed: '', inference: '' },
          { parameter: 'L1 to NB (°)', norm: '25±2', computed: '', inference: '' },
          { parameter: 'L1 to NB (mm)', norm: '4±1', computed: '', inference: '' },
        ],
        softTissue: [
          { parameter: 'Nasolabial Angle', norm: '102±8', computed: '', inference: '' },
          { parameter: 'E-line Upper', norm: '-4±2', computed: '', inference: '' },
          { parameter: 'E-line Lower', norm: '-2±2', computed: '', inference: '' },
        ],
      },
      file_url: null, caption: 'Cephalometric Analysis', sort_order: prev.length,
    }]);
    setOpenSections(prev => ({ ...prev, ceph: true }));
  };

  // Ceph SVG upload via HTML file
  const handleCephHtmlUpload = async (e: React.ChangeEvent<HTMLInputElement>, idx: number) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const content = await readFileAsTextUTF8(file);
      // Embed the uploaded HTML report verbatim — no SVG / table parsing.
      // Cap raw embed at 2 MB so we don't blow up jsonb storage; anything larger
      // should be uploaded via the file path instead.
      const MAX = 2 * 1024 * 1024;
      if (content.length > MAX) {
        toast.error('HTML file is too large to embed (max 2 MB). Please attach via media instead.');
        return;
      }
      setCephSections(prev => prev.map((s, i) => i === idx ? {
        ...s,
        data_json: { ...s.data_json, htmlDoc: content, cephSvg: null, skeletal: [], dental: [], softTissue: [] },
      } : s));
      toast.success('HTML report embedded as-is.');
    } catch (err) {
      console.error('Ceph HTML upload failed', err);
      toast.error('Failed to read HTML file');
    }
  };

  // Legacy helper retained so the rest of the file (table editors) keeps compiling.
  const _unusedCephParseRef = async () => {
    const _categories = ['skeletal', 'dental', 'softTissue'];
    void _categories;
  };

  const removeSection = useCallback((type: string, index: number) => {
    if (!isEditing) {
      toast.error('Click "Edit" to make changes.');
      return;
    }
    const setterMap: Record<string, [any[], (u: (p: any[]) => any[]) => void]> = {
      ipr: [iprSections, setIprSections as any],
      movement: [movementSections, setMovementSections as any],
      image: [imageSections, setImageSections as any],
      video: [videoSections, setVideoSections as any],
      audio: [audioSections, setAudioSections as any],
      feasibility: [feasibilitySections, setFeasibilitySections as any],
      model_analysis: [modelSections, setModelSections as any],
      cephalometric: [cephSections, setCephSections as any],
      tooth_chart: [toothChartSections, setToothChartSections as any],
      table: [tableSections, setTableSections as any],
      embed: [embedSections, setEmbedSections as any],
      form: [formSections, setFormSections as any],
    };
    const entry = setterMap[type];
    if (!entry) return;
    const [list, setter] = entry;
    const removed = list[index];
    if (removed === undefined) return;
    setter(prev => {
      const next = prev.filter((_, i) => i !== index);
      if (type === 'ipr') setActiveIprIndex(ai => Math.min(ai, Math.max(0, next.length - 1)));
      if (type === 'movement') setActiveMovementIndex(ai => Math.min(ai, Math.max(0, next.length - 1)));
      return next;
    });
    undoToast({
      message: 'Section removed',
      onUndo: () => setter(prev => {
        const next = [...prev];
        next.splice(Math.min(index, next.length), 0, removed);
        return next;
      }),
    });
  }, [isEditing, iprSections, movementSections, imageSections, videoSections, audioSections, feasibilitySections, modelSections, cephSections, toothChartSections, tableSections, embedSections, formSections]);

  /** Move a section item up (-1) or down (+1) within its typed list and renumber
   *  `_builder.element_sort_order` so the new order survives save/reload
   *  (see `sectionSortValue` which prefers builder metadata over array index). */
  const moveSection = useCallback((type: string, index: number, dir: -1 | 1) => {
    if (!isEditing) {
      toast.error('Click "Edit" to make changes.');
      return;
    }
    const setterMap: Record<string, (u: (p: SectionItem[]) => SectionItem[]) => void> = {
      ipr: setIprSections, movement: setMovementSections, image: setImageSections,
      video: setVideoSections, audio: setAudioSections, feasibility: setFeasibilitySections,
      model_analysis: setModelSections, cephalometric: setCephSections,
      tooth_chart: setToothChartSections, table: setTableSections, form: setFormSections,
    };
    const setter = setterMap[type];
    if (!setter) return;
    setter((prev) => {
      const target = index + dir;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      [next[index], next[target]] = [next[target], next[index]];
      // Renumber element_sort_order for the whole list so ordering persists.
      return next.map((s, i) => {
        const builder = s.data_json?._builder;
        if (!builder) return s;
        return {
          ...s,
          data_json: {
            ...(s.data_json || {}),
            _builder: { ...builder, element_sort_order: i },
          },
        };
      });
    });
  }, [isEditing]);

  const updateSectionCaption = (type: string, index: number, caption: string) => {
    const updater = (prev: SectionItem[]) => prev.map((s, i) => i === index ? { ...s, caption } : s);
    switch (type) {
      case 'ipr': setIprSections(updater); break;
      case 'movement': setMovementSections(updater); break;
      case 'image': setImageSections(updater); break;
      case 'video': setVideoSections(updater); break;
      case 'audio': setAudioSections(updater); break;
      case 'feasibility': setFeasibilitySections(updater); break;
      case 'model_analysis': setModelSections(updater); break;
      case 'cephalometric': setCephSections(updater); break;
      case 'tooth_chart': setToothChartSections(updater); break;
      case 'table': setTableSections(updater); break;
      case 'embed': setEmbedSections(updater); break;
      case 'form': setFormSections(updater); break;
    }
  };

  /** Small up/down reorder control shown beside the trash button in each
   *  sub-section row. Rendered only when editing. */
  const reorderCtrls = (type: string, index: number, total: number) => {
    if (!isEditing || total <= 1) return null;
    return (
      <>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-7 w-7 text-muted-foreground disabled:opacity-30"
          onClick={() => moveSection(type, index, -1)}
          disabled={index === 0}
          title="Move up"
        >
          <ChevronUp className="w-3 h-3" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-7 w-7 text-muted-foreground disabled:opacity-30"
          onClick={() => moveSection(type, index, 1)}
          disabled={index === total - 1}
          title="Move down"
        >
          <ChevronDown className="w-3 h-3" />
        </Button>
      </>
    );
  };

  const startEditName = (key: string, currentName: string) => { setEditingSectionName(key); setEditNameValue(currentName); };
  const finishEditName = (type: string, index: number) => { if (editNameValue.trim()) updateSectionCaption(type, index, editNameValue.trim()); setEditingSectionName(null); };

  // IPR contact selection for stage assignment
  const handleContactToggle = useCallback((contactKey: string, event: React.MouseEvent) => {
    setSelectedIPRContacts(prev => {
      const next = new Set(prev);
      if (event.ctrlKey || event.metaKey) {
        if (next.has(contactKey)) next.delete(contactKey);
        else next.add(contactKey);
      } else if (event.shiftKey && lastSelectedContact.current) {
        const activeIpr = iprSections[activeIprIndex]?.data_json as IPRData | null;
        if (activeIpr) {
          const allKeys = getAllContactKeys(activeIpr);
          const startIdx = allKeys.indexOf(lastSelectedContact.current);
          const endIdx = allKeys.indexOf(contactKey);
          if (startIdx >= 0 && endIdx >= 0) {
            const [from, to] = startIdx < endIdx ? [startIdx, endIdx] : [endIdx, startIdx];
            for (let i = from; i <= to; i++) next.add(allKeys[i]);
          }
        }
      } else {
        if (next.has(contactKey) && next.size === 1) {
          next.clear();
        } else {
          next.clear();
          next.add(contactKey);
        }
      }
      lastSelectedContact.current = contactKey;
      return next;
    });
  }, [iprSections, activeIprIndex]);

  // Assign selected contacts to a stage
  const assignSelectedToStage = useCallback(() => {
    if (!isEditing) { toast.error('Click "Edit" to make changes.'); return; }
    if (!assignStageName.trim() || selectedIPRContacts.size === 0 || !iprSections[activeIprIndex]) return;

    const updated = [...iprSections];
    const section = { ...updated[activeIprIndex] };
    const data = JSON.parse(JSON.stringify(section.data_json)) as IPRData;

    // FDI tooth order (must mirror IPRQuadrantDiagram). Midline is between idx 7 and 8.
    const UPPER = ['18','17','16','15','14','13','12','11','21','22','23','24','25','26','27','28'];
    const LOWER = ['48','47','46','45','44','43','42','41','31','32','33','34','35','36','37','38'];
    const MIDLINE_LEFT_IDX = 7; // contact between idx 7 and 8 is the midline contact

    for (const arch of ['maxilla', 'mandible'] as const) {
      if (!data[arch]) continue;
      const totalStep = data[arch].steps?.find(s => s.step.toLowerCase() === 'total');
      if (!totalStep) continue;
      const teethOrder = arch === 'maxilla' ? UPPER : LOWER;

      const newStepValues: Record<string, number | null> = {};
      selectedIPRContacts.forEach(key => {
        const [contactArch] = key.split(':');
        if (contactArch !== arch) return;
        const teeth = key.split(':')[1].split('-');
        const t1 = teeth[0], t2 = teeth[1];
        // Only copy the two surfaces that actually form THIS contact, so adjacent
        // contacts (which share a surface) don't leak into the new stage.
        const leftIdx = teethOrder.indexOf(t1);
        let keyA: string, keyB: string;
        if (leftIdx === MIDLINE_LEFT_IDX) {
          // Midline contact: both surfaces are mesial.
          keyA = `${t1}m`; keyB = `${t2}m`;
        } else if (leftIdx < MIDLINE_LEFT_IDX) {
          // Left of midline: mesial of left tooth + distal of right tooth.
          keyA = `${t1}m`; keyB = `${t2}d`;
        } else {
          // Right of midline: distal of left tooth + mesial of right tooth.
          keyA = `${t1}d`; keyB = `${t2}m`;
        }
        [keyA, keyB].forEach(k => {
          if (totalStep.values[k] != null && totalStep.values[k]! > 0) {
            newStepValues[k] = totalStep.values[k];
          }
        });
      });

      if (Object.keys(newStepValues).length > 0) {
        const existingIdx = data[arch].steps.findIndex(s => s.step === assignStageName.trim());
        if (existingIdx >= 0) {
          Object.assign(data[arch].steps[existingIdx].values, newStepValues);
        } else {
          const totalIdx = data[arch].steps.findIndex(s => s.step.toLowerCase() === 'total');
          const newStep = { step: assignStageName.trim(), values: newStepValues };
          if (totalIdx >= 0) {
            data[arch].steps.splice(totalIdx, 0, newStep);
          } else {
            data[arch].steps.push(newStep);
          }
        }
      }
    }

    section.data_json = data;
    updated[activeIprIndex] = section;
    setIprSections(updated);
    setSelectedIPRContacts(new Set());
    setAssignStageName('');
    setIprSelectMode(false);
    toast.success(`Stage "${assignStageName.trim()}" assigned to ${selectedIPRContacts.size} contact(s)`);
  }, [assignStageName, selectedIPRContacts, iprSections, activeIprIndex, isEditing]);

  // Remove IPR stage
  const removeIPRStage = (stageIndex: number) => {
    if (!isEditing) { toast.error('Click "Edit" to make changes.'); return; }
    if (!iprSections[activeIprIndex]) return;
    const updated = [...iprSections];
    const section = { ...updated[activeIprIndex] };
    const data = JSON.parse(JSON.stringify(section.data_json)) as IPRData;

    (['maxilla', 'mandible'] as const).forEach(arch => {
      if (data[arch]?.steps) {
        data[arch].steps = data[arch].steps.filter((_, i) => i !== stageIndex);
      }
    });

    section.data_json = data;
    updated[activeIprIndex] = section;
    setIprSections(updated);
    toast.success('Stage removed');
  };

  // Feasibility field editing - stable callback
  const updateFeasibilityField = useCallback((index: number, field: string, value: string) => {
    setFeasibilitySections(prev => prev.map((s, i) => {
      if (i !== index) return s;
      return { ...s, data_json: { ...s.data_json, [field]: value } };
    }));
  }, []);

  const addEmptyFeasibility = () => {
    setFeasibilitySections(prev => [...prev, {
      section_type: 'feasibility',
      data_json: {
        complexity: '', extractionType: '', upperAlignersCount: '', lowerAlignersCount: '',
        upperOvercorrectionStages: '', lowerOvercorrectionStages: '',
        upperArch: '', lowerArch: '', iprUpper: '', iprLower: '',
        attachmentUpper: '', attachmentLower: '', notes: '',
      },
      file_url: null, caption: 'Feasibility Report', sort_order: prev.length,
    }]);
    setOpenSections(prev => ({ ...prev, feasibility: true }));
  };

  // Model analysis field editing
  const updateModelField = useCallback((sectionIdx: number, discIdx: number, field: string, value: string) => {
    setModelSections(prev => prev.map((s, i) => {
      if (i !== sectionIdx) return s;
      const data = { ...s.data_json };
      if (field === 'anteriorValue') { data.anteriorRatio = { ...data.anteriorRatio, value }; }
      else if (field === 'anteriorDiff') { data.anteriorRatio = { ...data.anteriorRatio, diff: value }; }
      else if (field === 'overallValue') { data.overallRatio = { ...data.overallRatio, value }; }
      else if (field === 'overallDiff') { data.overallRatio = { ...data.overallRatio, diff: value }; }
      else {
        const discs = [...(data.discrepancies || [])];
        discs[discIdx] = { ...discs[discIdx], [field]: value };
        data.discrepancies = discs;
      }
      return { ...s, data_json: data };
    }));
  }, []);

  // Ceph field editing
  const updateCephField = useCallback((sectionIdx: number, category: string, rowIdx: number, field: string, value: string) => {
    setCephSections(prev => prev.map((s, i) => {
      if (i !== sectionIdx) return s;
      const data = { ...s.data_json };
      const items = [...(data[category] || [])];
      items[rowIdx] = { ...items[rowIdx], [field]: value };
      data[category] = items;
      return { ...s, data_json: data };
    }));
  }, []);

  const addCephRow = useCallback((sectionIdx: number, category: string) => {
    setCephSections(prev => prev.map((s, i) => {
      if (i !== sectionIdx) return s;
      const data = { ...s.data_json };
      const items = [...(data[category] || [])];
      items.push({ parameter: '', norm: '', computed: '', inference: '' });
      data[category] = items;
      return { ...s, data_json: data };
    }));
  }, []);

  const addModelRow = useCallback((sectionIdx: number) => {
    setModelSections(prev => prev.map((s, i) => {
      if (i !== sectionIdx) return s;
      const data = { ...s.data_json };
      const discs = [...(data.discrepancies || [])];
      discs.push({ description: '', norm: '', value: '', diff: '' });
      data.discrepancies = discs;
      return { ...s, data_json: data };
    }));
  }, []);

  const storedIpr = iprSections[activeIprIndex]?.data_json as IPRData | null;
  const activeIpr = { ...blankManualIPR(), ...(storedIpr || {}), maxilla: storedIpr?.maxilla?.steps?.length ? storedIpr.maxilla : blankManualIPR().maxilla, mandible: storedIpr?.mandible?.steps?.length ? storedIpr.mandible : blankManualIPR().mandible };
  const activeMovement = movementSections[activeMovementIndex]?.data_json as ToothMovementData | null;

  const goBack = () => {
    if (phaseId) {
      supabase.from('phases').select('patient_id').eq('id', phaseId).single().then(({ data }) => {
        if (data) navigate(`/patient/${data.patient_id}`); else navigate('/');
      });
    } else navigate('/');
  };

  const renderSectionTab = (type: string, sections: SectionItem[], index: number, activeIndex: number, setActive: (i: number) => void) => {
    const key = `${type}-${index}`;
    const name = sections[index]?.caption || `${type.charAt(0).toUpperCase() + type.slice(1)} ${index + 1}`;

    if (editingSectionName === key) {
      return (
        <div key={key} className="inline-flex items-center gap-1">
          <Input value={editNameValue} onChange={e => setEditNameValue(e.target.value)} className="h-7 w-28 text-xs px-1.5" autoFocus
            onKeyDown={e => { if (e.key === 'Enter') finishEditName(type, index); if (e.key === 'Escape') setEditingSectionName(null); }}
            onBlur={() => setTimeout(() => finishEditName(type, index), 150)} />
        </div>
      );
    }

    return (
      <div key={key} className="inline-flex items-center gap-0.5">
        <Button size="sm" variant={index === activeIndex ? 'default' : 'outline'} onClick={() => setActive(index)} className="gap-1">
          <span className="text-xs">{name}</span>
        </Button>
        {isEditing && (
          <>
            <button type="button" className="p-1 rounded hover:bg-accent transition-colors" title="Rename section" onClick={e => { e.stopPropagation(); startEditName(key, name); }}>
              <Pencil className="w-3.5 h-3.5 text-muted-foreground hover:text-foreground" />
            </button>
            <Button size="sm" variant="ghost" className="h-7 w-7 p-0 text-destructive/60 hover:text-destructive hover:bg-destructive/10" onClick={(e) => { e.stopPropagation(); removeSection(type, index); }}>
              <Trash2 className="w-3 h-3" />
            </Button>
          </>
        )}
      </div>
    );
  };

  const SectionHeader: React.FC<{ sectionKey: string; icon: React.ReactNode; title: string; count?: number; children?: React.ReactNode }> = ({ sectionKey, icon, title, count, children }) => (
    <CollapsibleTrigger asChild onClick={() => toggleSection(sectionKey)}>
      <div className="flex items-center justify-between py-3 px-4 cursor-pointer hover:bg-muted/30 rounded-lg transition-colors group">
        <div className="flex items-center gap-2.5">
          {openSections[sectionKey] ? <ChevronDown className="w-4 h-4 text-muted-foreground" /> : <ChevronRight className="w-4 h-4 text-muted-foreground" />}
          {icon}
          <span className="font-medium text-sm">{title}</span>
          {count !== undefined && count > 0 && <Badge variant="secondary" className="text-[10px] h-5">{count}</Badge>}
        </div>
        <div className="flex items-center gap-2" onClick={e => e.stopPropagation()}>
          {children}
        </div>
      </div>
    </CollapsibleTrigger>
  );

  const totalSections = feasibilitySections.length + iprSections.length + movementSections.length + imageSections.length + videoSections.length + audioSections.length + modelSections.length + cephSections.length + toothChartSections.length + tableSections.length + embedSections.length + formSections.length;
  const readonlyPlanSections: SectionItem[] = [
    ...feasibilitySections,
    ...iprSections,
    ...movementSections,
    ...imageSections,
    ...videoSections,
    ...audioSections,
    ...modelSections,
    ...cephSections,
    ...toothChartSections,
    ...tableSections,
    ...embedSections,
    ...formSections,
  ]
    .map((s, i) => ({ ...s, sort_order: sectionSortValue(s, s.sort_order ?? i * 10) }))
    .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));

  const addToothChart = () => {
    setToothChartSections(prev => [...prev, { section_type: 'tooth_chart', data_json: { teeth: [], notes: '' }, file_url: null, caption: `Tooth Chart ${prev.length + 1}`, sort_order: prev.length }]);
    setOpenSections(p => ({ ...p, tooth_chart: true }));
  };
  const updateToothChart = (idx: number, patch: Partial<{ teeth: string[]; notes: string }>) => {
    setToothChartSections(prev => prev.map((s, i) => i === idx ? { ...s, data_json: { ...(s.data_json || {}), ...patch } } : s));
  };

  return (
    <div className="min-h-screen bg-background pb-24">
      {/* Header */}
      <header className="border-b border-border/50 bg-card shadow-xs sticky top-0 z-20">
        <div className="container mx-auto flex items-center justify-between h-14 px-4">
          <div className="flex items-center gap-3">
            <BackButton fallback="/" />
            <SnaponLogo size={24} showText={false} />
            <span className="font-semibold text-sm">{isNew ? 'New Plan' : planName}</span>
            {!isNew && id && <PlanTrackingChip planId={id} />}
            {ownerPatientName && ownerPatientId && (
              <Badge
                variant="outline"
                className="hidden sm:inline-flex shrink-0 cursor-pointer gap-1 hover:bg-accent"
                onClick={() => navigate(`/patient/${ownerPatientId}`)}
                title="Open project"
              >
                <User className="h-3 w-3" /> {ownerPatientName}
              </Badge>
            )}
            <OwnerChips clinicName={ownerClinic} doctorName={ownerDoctor} className="ml-1" />
            {ownerPatientId && <EntityRail patientId={ownerPatientId} />}
          </div>
          <div className="flex items-center gap-2">
            {!isEditing && !isNew && canAuthorPlan && !planLocked && (
              <Button variant="outline" size="sm" onClick={() => { setIsEditing(true); if (id) navigate(`/plan/${id}?edit=1`, { replace: true }); }}>
                <Pencil className="w-3 h-3 mr-1" /> Edit
              </Button>
            )}
            {!isNew && canAuthorPlan && planLocked && !planSupersededBy && planId && (
              <Button variant="outline" size="sm" disabled={revising} onClick={startRevision}>
                <Pencil className="w-3 h-3 mr-1" /> {revising ? 'Opening…' : 'Start revision'}
              </Button>
            )}
            {planSupersededBy && (
              <Button variant="outline" size="sm" onClick={() => navigate(`/plan/${planSupersededBy}`)}>
                Open newer revision
              </Button>
            )}
            {/* Share settings stay reachable in read-only mode — link controls
                (expiry, PIN, remarks) are not an editing action. */}
            {planStatus === 'published' && planId && canManageShareLinks && (
              <Button variant="outline" size="sm" onClick={() => setShareSettingsOpen(true)}>
                <Share2 className="w-3 h-3 mr-1" /> Share settings
              </Button>
            )}
            {isEditing && (
              <>
                {!isNew && (
                  <Button variant="ghost" size="sm" onClick={() => { setIsEditing(false); if (id) { navigate(`/plan/${id}`, { replace: true }); loadPlan(id); } }}>
                    Cancel
                  </Button>
                )}
                <SubmitButton variant="outline" size="sm" busy={saveGuard.busy || saving} stage={saveGuard.stage} onClick={() => saveGuard.run(async (setStage) => { setStage('Saving plan…'); await savePlan(); })}>
                  <Save className="w-3 h-3 mr-1" /> Save
                </SubmitButton>
                <SubmitButton size="sm" className="dental-gradient" busy={publishGuard.busy || saving} stage={publishGuard.stage} disabled={!planName || !canPublishPlan} title={!canPublishPlan ? 'You do not have permission to publish' : undefined}
                  onClick={() => publishGuard.run(async (setStage) => { setStage('Publishing plan…'); await publishPlan(); })}>
                  <Eye className="w-3 h-3 mr-1" /> Publish
                </SubmitButton>
                {canApprovePlan && planStatus === 'published' && (
                  <Button variant="outline" size="sm" className="text-warning border-warning/30" onClick={() => setConfirmUnpublishOpen(true)}>
                    <Undo2 className="w-3 h-3 mr-1" /> Unpublish
                  </Button>
                )}
                {isAdmin && (
                  <Button variant="outline" size="sm" onClick={saveAsTemplate}>
                    <BookTemplate className="w-3 h-3 mr-1" /> Save as Template
                  </Button>
                )}
              </>
            )}
          </div>
        </div>
      </header>

      <main className="container mx-auto px-4 py-6 max-w-4xl space-y-4">
        {/* Read-only banner */}
        {!isEditing && !isNew && (
          <Card className="bg-muted/40 border-border/40">
            <CardContent className="p-2.5">
              <div className="text-xs text-muted-foreground">
                {planSupersededBy ? (
                  <>Revision {planRevision} — replaced by a newer approved revision. Kept unchanged as history.</>
                ) : planLocked ? (
                  <>Revision {planRevision} — approved and locked. Changes are made in a new revision with <strong>Start revision</strong>; this approved version stays unchanged.</>
                ) : (
                  <>View only{planRevision > 1 ? ` — revision ${planRevision}` : ''} — this plan is <Badge variant="outline" className="mx-1 text-[10px] capitalize">{String(planStatus ?? '').replace(/_/g, ' ')}</Badge>. Use <strong>Edit</strong> above to make changes.</>
                )}
              </div>
            </CardContent>
          </Card>
        )}

        {/* Who this plan is currently with, and hand-over */}
        {!isNew && planId && ownerPatientId && (
          <DelegationBar
            entityType="treatment_plan"
            entityId={planId}
            patientId={ownerPatientId}
            subject={planName || 'Treatment plan'}
          />
        )}

        {/* Production status (bidirectional plan ↔ jobs) */}
        {!isNew && planId && <ProductionStatusStrip planId={planId} />}

        {/* Plan Preset Selector */}
        {isEditing && planPresets.length > 0 && (
          <Card className="border-primary/20 bg-primary/5">
            <CardContent className="p-3 flex items-center gap-3">
              <BookTemplate className="w-4 h-4 text-primary shrink-0" />
              <span className="text-xs font-medium text-muted-foreground">Use Saved Form:</span>
              <SearchableSelect
                value={selectedPresetId || '__none__'}
                onValueChange={v => { if (v !== '__none__') loadPresetById(v); }}
                className="h-8 text-xs w-48"
                placeholder="Select saved form..."
                searchPlaceholder="Search presets…"
                options={[{ value: '__none__', label: 'None' }, ...planPresets.map(p => ({ value: p.id, label: p.name }))]}
              />
              {selectedPresetId && (
                <Badge variant="secondary" className="text-[10px]">Active: {planPresets.find(p => p.id === selectedPresetId)?.name}</Badge>
              )}
              {selectedPresetId && !isNew && (
                <Button size="sm" variant="outline" className="h-7 text-[10px] ml-auto" onClick={syncSectionTitlesFromPreset} title="Use the latest section names from the saved form">
                  Sync section names
                </Button>
              )}
            </CardContent>
          </Card>
        )}

        {/* Upload Bar */}
        {isEditing && (
          <Card className="border-dashed border-2 border-primary/30 bg-primary/5">
            <CardContent className="p-4">
              <div className="flex flex-col sm:flex-row items-center gap-3">
                <label className="cursor-pointer flex-1 w-full">
                  <div className={`flex items-center justify-center gap-2 px-4 py-3 rounded-lg bg-primary text-primary-foreground font-medium text-sm transition-opacity ${uploadingPdf ? 'opacity-60' : 'hover:opacity-90'}`}>
                    <FileText className="w-4 h-4" />
                    {uploadingPdf ? 'Analyzing PDF...' : 'Upload Report PDF'}
                  </div>
                  <input type="file" accept=".pdf" className="hidden" onChange={handlePdfUpload} disabled={uploadingPdf} />
                </label>
                <div className="flex items-center gap-2">
                  <label className="cursor-pointer">
                    <Badge variant="outline" className="cursor-pointer text-[10px] hover:bg-accent"><Upload className="w-3 h-3 mr-1" />Combined CSV</Badge>
                    <input type="file" accept=".csv,.txt" className="hidden" onChange={handleCombinedCSVUpload} />
                  </label>
                  <label className="cursor-pointer">
                    <Badge variant="outline" className="cursor-pointer text-[10px] hover:bg-accent border-primary/40 text-primary">
                      {aiParsing ? <Loader2 className="w-3 h-3 mr-1 animate-spin" /> : <Sparkles className="w-3 h-3 mr-1" />}
                      {aiParsing ? 'Parsing...' : 'AI Parse'}
                    </Badge>
                    <input type="file" accept="image/*,.pdf" className="hidden" onChange={handleAiParse} disabled={aiParsing} />
                  </label>
                  <span className="text-xs text-muted-foreground">or upload individual CSVs below</span>
                </div>
              </div>
              {uploadingPdf && (
                <div className="mt-3 flex items-center gap-2 text-xs text-muted-foreground">
                  <div className="w-4 h-4 border-2 border-primary border-t-transparent rounded-full animate-spin" />
                  AI is analyzing your PDF for feasibility, IPR, and movement data...
                </div>
              )}
            </CardContent>
          </Card>
        )}

        {/* Plan Info */}
        <Collapsible open={openSections.info}>
          <Card>
            <SectionHeader sectionKey="info" icon={<FileText className="w-4 h-4 text-primary" />} title="Plan Information" />
            <CollapsibleContent>
              <CardContent className="pt-0 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label>Plan Name *</Label>
                    <Input value={planName} onChange={e => setPlanName(e.target.value)} placeholder="Treatment Plan 1" disabled={!isEditing} />
                  </div>
                  <div className="space-y-2">
                    <Label>Date</Label>
                    <Input type="date" value={planDate} onChange={e => setPlanDate(e.target.value)} disabled={!isEditing} />
                  </div>
                </div>
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <Label>Notes</Label>
                    {isEditing && (
                      <SuggestReferencesButton
                        context={`${planName} ${notes}`.trim() || planName}
                        onInsertCitation={(text) => setNotes((n) => (n ? `${n}\n\n${text}` : text))}
                      />
                    )}
                  </div>
                  {isEditing ? (
                    <RichTextEditor value={notes} onChange={setNotes} placeholder="Treatment plan notes..." minHeight="90px" />
                  ) : notes ? (
                    <div className="rounded-md border border-input bg-background px-3 py-2"><RichTextView html={notes} /></div>
                  ) : (
                    <p className="text-xs text-muted-foreground italic">No notes</p>
                  )}
                </div>
              </CardContent>
            </CollapsibleContent>
          </Card>
        </Collapsible>

        {!isEditing ? (
          <PlanContentTabs
            planId={planId || 'draft-plan'}
            sections={readonlyPlanSections}
            includeRemarks={false}
            allowDownload
            mediaMode="signed"
            presetFields={planPresets.find(p => p.id === selectedPresetId)?.fields ?? resolvedPresetFields}
          />
        ) : (
          <>
        {/* Feasibility */}
        <Collapsible open={openSections.feasibility}>
          <Card>
            <SectionHeader sectionKey="feasibility" icon={<span className="w-4 h-4 rounded-full bg-chart-2 flex items-center justify-center text-[8px] text-primary-foreground font-bold">F</span>} title="Feasibility" count={feasibilitySections.length}>
              <Button variant="outline" size="sm" className="h-7 text-[10px]" onClick={e => { e.stopPropagation(); addEmptyFeasibility(); }}>
                <Plus className="w-3 h-3 mr-1" /> Add
              </Button>
            </SectionHeader>
            <CollapsibleContent>
              <CardContent className="pt-0 space-y-4">
                {feasibilitySections.map((fs, idx) => {
                  const data = fs.data_json || {};
                  const onChange = (field: string, value: string) => updateFeasibilityField(idx, field, value);
                  return (
                    <div key={idx} className="p-4 rounded-lg border border-border/50 space-y-4">
                      <div className="flex items-center justify-between">
                        {isEditing ? (
                          <Input
                            value={fs.caption || ''}
                            onChange={e => updateSectionCaption('feasibility', idx, e.target.value)}
                            placeholder="Feasibility Report"
                            className="h-7 text-sm font-semibold max-w-xs"
                          />
                        ) : (
                          <span className="text-sm font-semibold">{fs.caption || 'Feasibility Report'}</span>
                        )}
                        <div className="flex items-center gap-0.5">
                          {reorderCtrls('feasibility', idx, feasibilitySections.length)}
                          {isEditing && <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive" onClick={() => removeSection('feasibility', idx)}><Trash2 className="w-3 h-3" /></Button>}
                        </div>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                        <FeasibilityField label="Complexity" field="complexity" value={data.complexity} onChange={onChange} type="select" options={['Mild', 'Moderate', 'Severe']} />
                        <FeasibilityField label="Extraction" field="extractionType" value={data.extractionType} onChange={onChange} type="select" options={['EXTRACTION', 'NON-EXTRACTION']} />
                      </div>
                      <div className="p-3 rounded-md bg-muted/30 space-y-2">
                        <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">Upper Arch</span>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                          <FeasibilityField label="Feasibility" field="upperArch" value={data.upperArch} onChange={onChange} type="select" options={['FEASIBLE', 'NOT FEASIBLE']} />
                          <FeasibilityField label="Stages" field="upperAlignersCount" value={data.upperAlignersCount} onChange={onChange} />
                          <FeasibilityField label="O/C Stages" field="upperOvercorrectionStages" value={data.upperOvercorrectionStages} onChange={onChange} />
                          <FeasibilityField label="IPR" field="iprUpper" value={data.iprUpper} onChange={onChange} type="select" options={['YES', 'NO']} />
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                          <FeasibilityField label="Attachment" field="attachmentUpper" value={data.attachmentUpper} onChange={onChange} type="select" options={['YES', 'NO']} />
                        </div>
                      </div>
                      <div className="p-3 rounded-md bg-muted/30 space-y-2">
                        <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">Lower Arch</span>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                          <FeasibilityField label="Feasibility" field="lowerArch" value={data.lowerArch} onChange={onChange} type="select" options={['FEASIBLE', 'NOT FEASIBLE']} />
                          <FeasibilityField label="Stages" field="lowerAlignersCount" value={data.lowerAlignersCount} onChange={onChange} />
                          <FeasibilityField label="O/C Stages" field="lowerOvercorrectionStages" value={data.lowerOvercorrectionStages} onChange={onChange} />
                          <FeasibilityField label="IPR" field="iprLower" value={data.iprLower} onChange={onChange} type="select" options={['YES', 'NO']} />
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                          <FeasibilityField label="Attachment" field="attachmentLower" value={data.attachmentLower} onChange={onChange} type="select" options={['YES', 'NO']} />
                        </div>
                      </div>
                      <div className="space-y-1">
                        <Label className="text-[10px] text-muted-foreground">Notes</Label>
                        {isEditing ? (
                          <RichTextEditor value={data.notes || ''} onChange={v => updateFeasibilityField(idx, 'notes', v)} placeholder="Additional notes..." minHeight="60px" />
                        ) : data.notes ? (
                          <div className="rounded-md border border-input bg-background px-3 py-2"><RichTextView html={data.notes} /></div>
                        ) : null}
                      </div>
                      <PlanAlignerCTA
                        planId={planId}
                        phaseId={phaseId}
                        planStatus={planStatus}
                        upperCount={data.upperAlignersCount}
                        lowerCount={data.lowerAlignersCount}
                      />
                    </div>
                  );
                })}
                {feasibilitySections.length === 0 && (
                  <p className="text-sm text-muted-foreground text-center py-4">Upload a PDF report or add manually</p>
                )}
              </CardContent>
            </CollapsibleContent>
          </Card>
        </Collapsible>

        {/* IPR */}
        <Collapsible open={openSections.ipr}>
          <Card>
            <SectionHeader sectionKey="ipr" icon={<span className="w-4 h-4 rounded-full bg-chart-1 flex items-center justify-center text-[8px] text-primary-foreground font-bold">I</span>} title="IPR Data" count={iprSections.length}>
              {isEditing && (
                <label className="cursor-pointer">
                  <Badge variant="outline" className="cursor-pointer text-[10px] hover:bg-accent"><Upload className="w-3 h-3 mr-1" />CSV</Badge>
                  <input type="file" accept=".csv,.txt" className="hidden" onChange={handleIPRUpload} />
                </label>
              )}
            </SectionHeader>
            <CollapsibleContent>
              <CardContent className="pt-0 space-y-4">
                {iprSections.length > 0 && (
                  <div className="flex gap-2 flex-wrap">
                    {iprSections.map((_, i) => renderSectionTab('ipr', iprSections, i, activeIprIndex, setActiveIprIndex))}
                  </div>
                )}
                {activeIpr && (
                  <>
                    <IPRQuadrantDiagram
                      iprData={activeIpr}
                      editable={isEditing}
                      onContactEdit={isEditing && !iprSelectMode ? (arch, stage, left, right, a, b) => {
                        setIprSections(prev => {
                          const next = [...prev];
                          const section = next[activeIprIndex] || { section_type: 'ipr', data_json: activeIpr, file_url: null, caption: 'IPR 1', sort_order: 0 };
                          next[activeIprIndex] = { ...section, data_json: setManualContact(activeIpr, arch, stage, left, right, a, b) };
                          return next;
                        });
                      } : undefined}
                      selectedContacts={selectedIPRContacts}
                      onContactToggle={iprSelectMode ? handleContactToggle : undefined}
                      extractions={(iprSections[activeIprIndex]?.data_json as any)?.extractions}
                      toothAnnotations={(iprSections[activeIprIndex]?.data_json as any)?.toothAnnotations}
                      onToothAnnotate={(arch, tooth, type) => {
                        if (!isEditing) { toast.error('Click "Edit" to make changes.'); return; }
                        const updated = [...iprSections];
                        const section = { ...(updated[activeIprIndex] || { section_type: 'ipr', file_url: null, caption: 'IPR 1', sort_order: 0 }) };
                        const data: any = JSON.parse(JSON.stringify(activeIpr));
                        const ann: ToothAnnotations = { ...(data.toothAnnotations || {}) };
                        const k = `${arch}:${tooth}`;
                        if (type) { const markings = toggleMarking(ann[k], type); if (markings.length) ann[k] = markings; else delete ann[k]; } else delete ann[k];
                        data.toothAnnotations = ann;
                        section.data_json = data;
                        updated[activeIprIndex] = section;
                        setIprSections(updated);
                      }}
                    />
                    <div className="border-t border-border/30 pt-3 space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-medium text-muted-foreground">
                          Stages: {(activeIpr.maxilla?.steps || activeIpr.mandible?.steps || []).filter(s => s.step.toLowerCase() !== 'total').length}
                        </span>
                        {isEditing && (
                          <Button
                            size="sm"
                            variant={iprSelectMode ? 'default' : 'outline'}
                            className="h-7 text-[10px] gap-1"
                            onClick={() => {
                              setIprSelectMode(!iprSelectMode);
                              if (iprSelectMode) {
                                setSelectedIPRContacts(new Set());
                                setAssignStageName('');
                              }
                            }}
                          >
                            <MousePointerClick className="w-3 h-3" />
                            {iprSelectMode ? 'Cancel Selection' : 'Select & Assign Stages'}
                          </Button>
                        )}
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {(activeIpr.maxilla?.steps || activeIpr.mandible?.steps || []).map((step, si) => (
                          <Badge key={si} variant={step.step.toLowerCase() === 'total' ? 'secondary' : 'outline'} className="gap-1 pr-1 text-[10px]">
                            {step.step}
                            {isEditing && step.step.toLowerCase() !== 'total' && (
                              <button onClick={() => removeIPRStage(si)} className="ml-0.5 hover:text-destructive">
                                <Trash2 className="w-2.5 h-2.5" />
                              </button>
                            )}
                          </Badge>
                        ))}
                      </div>
                      {iprSelectMode && (
                        <div className="p-3 rounded-lg bg-primary/5 border border-primary/20 space-y-2">
                          <p className="text-[11px] text-muted-foreground">
                            <strong>Click</strong> contacts to select • <strong>Ctrl+Click</strong> for multiple • <strong>Shift+Click</strong> for range
                          </p>
                          {selectedIPRContacts.size > 0 && (
                            <div className="flex flex-wrap gap-1 mb-2">
                              {Array.from(selectedIPRContacts).map(k => (
                                <Badge key={k} variant="default" className="text-[9px]">{k.split(':')[1]}</Badge>
                              ))}
                            </div>
                          )}
                          <div className="flex gap-2 items-center">
                            <Input
                              placeholder="Stage name (e.g. Before Step 3)"
                              value={assignStageName}
                              onChange={e => setAssignStageName(e.target.value)}
                              className="h-8 text-xs flex-1"
                              onKeyDown={e => e.key === 'Enter' && assignSelectedToStage()}
                            />
                            <Button
                              size="sm"
                              className="h-8 text-xs"
                              onClick={assignSelectedToStage}
                              disabled={!assignStageName.trim() || selectedIPRContacts.size === 0}
                            >
                              Assign Stage ({selectedIPRContacts.size})
                            </Button>
                          </div>
                        </div>
                      )}
                    </div>
                  </>
                )}
                {iprSections.length === 0 && (
                  <p className="text-sm text-muted-foreground text-center py-4">Click Edit to enter IPR values or mark teeth. You can also upload an IPR CSV.</p>
                )}
              </CardContent>
            </CollapsibleContent>
          </Card>
        </Collapsible>

        {/* Movement */}
        <Collapsible open={openSections.movement}>
          <Card>
            <SectionHeader sectionKey="movement" icon={<span className="w-4 h-4 rounded-full bg-chart-3 flex items-center justify-center text-[8px] text-primary-foreground font-bold">M</span>} title="Tooth Movement" count={movementSections.length}>
              {isEditing && (
                <label className="cursor-pointer">
                  <Badge variant="outline" className="cursor-pointer text-[10px] hover:bg-accent"><Upload className="w-3 h-3 mr-1" />CSV</Badge>
                  <input type="file" accept=".csv,.txt" className="hidden" onChange={handleMovementUpload} />
                </label>
              )}
            </SectionHeader>
            <CollapsibleContent>
              <CardContent className="pt-0 space-y-4">
                {movementSections.length > 0 && (
                  <div className="flex gap-2 flex-wrap">
                    {movementSections.map((_, i) => renderSectionTab('movement', movementSections, i, activeMovementIndex, setActiveMovementIndex))}
                  </div>
                )}
                {activeMovement && <ToothMovementChart data={activeMovement} />}
                {movementSections.length === 0 && (
                  <p className="text-sm text-muted-foreground text-center py-4">Upload a PDF report or Movement CSV to populate this section</p>
                )}
              </CardContent>
            </CollapsibleContent>
          </Card>
        </Collapsible>

        {/* Model Analysis */}
        <Collapsible open={openSections.model}>
          <Card>
            <SectionHeader sectionKey="model" icon={<FlaskConical className="w-4 h-4 text-chart-4" />} title="Model Analysis" count={modelSections.length}>
              {isEditing && (
                <div className="flex items-center gap-1" onClick={e => e.stopPropagation()}>
                  <label className="cursor-pointer">
                    <Badge variant="outline" className="cursor-pointer text-[10px] hover:bg-accent"><Upload className="w-3 h-3 mr-1" />PDF</Badge>
                    <input
                      type="file"
                      accept="application/pdf,.pdf"
                      className="hidden"
                      onChange={e => {
                        const file = e.target.files?.[0];
                        if (!file) { e.target.value = ''; return; }
                        const blobUrl = URL.createObjectURL(file);
                        setModelSections(prev => [...prev, {
                          section_type: 'model_analysis',
                          data_json: { embedded_pdf: true },
                          file_url: blobUrl,
                          file,
                          caption: file.name.replace(/\.pdf$/i, '') || 'Model Analysis',
                          sort_order: prev.length,
                        }]);
                        setOpenSections(p => ({ ...p, model: true }));
                        e.target.value = '';
                      }}
                    />
                  </label>
                  <Button variant="outline" size="sm" className="h-7 text-[10px]" onClick={() => addEmptyModelAnalysis()}>
                    <Plus className="w-3 h-3 mr-1" /> Add
                  </Button>
                </div>
              )}
            </SectionHeader>
            <CollapsibleContent>
              <CardContent className="pt-0 space-y-4">
                {modelSections.map((ms, idx) => {
                  const data = ms.data_json || {};
                  const isPdf = isModelAnalysisPdf(ms);
                  return (
                    <div key={idx} className="p-4 rounded-lg border border-border/50 space-y-4">
                      <div className="flex items-center justify-between">
                        {isEditing ? (
                          <Input
                            value={ms.caption || ''}
                            onChange={e => updateSectionCaption('model_analysis', idx, e.target.value)}
                            placeholder="Model Analysis"
                            className="h-7 text-sm font-semibold max-w-xs"
                          />
                        ) : (
                          <span className="text-sm font-semibold">{ms.caption || 'Model Analysis'}</span>
                        )}
                        <div className="flex items-center gap-0.5">
                          {reorderCtrls('model_analysis', idx, modelSections.length)}
                          {isEditing && <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive" onClick={() => removeSection('model_analysis', idx)}><Trash2 className="w-3 h-3" /></Button>}
                        </div>
                      </div>
                      {isEditing && (
                        <div className="flex flex-wrap items-center gap-2">
                          <label className="cursor-pointer">
                            <Button type="button" variant="outline" size="sm" className="h-7 text-[10px]" asChild>
                              <span><Upload className="w-3 h-3 mr-1" />{isPdf ? 'Replace PDF' : 'Upload PDF'}</span>
                            </Button>
                            <input
                              type="file"
                              accept="application/pdf,.pdf"
                              className="hidden"
                              onChange={e => {
                                const file = e.target.files?.[0];
                                if (file) chooseSectionFile('model_analysis', idx, file);
                                e.target.value = '';
                              }}
                            />
                          </label>
                          {ms.file_url && (
                            <Button type="button" variant="ghost" size="sm" className="h-7 text-[10px]" onClick={() => clearChosenSectionFile('model_analysis', idx)}>
                              {isPdf ? 'Use manual table' : 'Remove file'}
                            </Button>
                          )}
                          {ms.data_json?.file_name && <span className="text-[11px] text-muted-foreground truncate max-w-[260px]">{ms.data_json.file_name}</span>}
                        </div>
                      )}
                      {isPdf && (
                        <PdfEmbed src={ms.file_url} title={ms.caption || 'Model Analysis'} height={640} />
                      )}
                      {!isPdf && (<>
                      {/* Discrepancy table */}
                      <div className="overflow-x-auto">
                        <table className="w-full text-xs border-collapse">
                          <thead>
                            <tr className="border-b border-border">
                              <th className="text-left py-1 px-2 text-muted-foreground font-medium">Description</th>
                              <th className="text-center py-1 px-2 text-muted-foreground font-medium w-20">Norm</th>
                              <th className="text-center py-1 px-2 text-muted-foreground font-medium w-20">Value</th>
                              <th className="text-center py-1 px-2 text-muted-foreground font-medium w-20">Diff</th>
                            </tr>
                          </thead>
                          <tbody>
                            {(data.discrepancies || []).map((d: any, di: number) => (
                              <tr key={di} className="border-b border-border/20">
                                <td className="py-1 px-2"><Input value={d.description || ''} onChange={e => updateModelField(idx, di, 'description', e.target.value)} className="h-7 text-xs border-0 p-0 shadow-none" /></td>
                                <td className="py-1 px-2"><Input value={d.norm || ''} onChange={e => updateModelField(idx, di, 'norm', e.target.value)} className="h-7 text-xs text-center border-0 p-0 shadow-none" /></td>
                                <td className="py-1 px-2"><Input value={d.value || ''} onChange={e => updateModelField(idx, di, 'value', e.target.value)} className="h-7 text-xs text-center border-0 p-0 shadow-none" /></td>
                                <td className="py-1 px-2"><Input value={d.diff || ''} onChange={e => updateModelField(idx, di, 'diff', e.target.value)} className="h-7 text-xs text-center border-0 p-0 shadow-none" /></td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                        <Button variant="ghost" size="sm" className="h-6 text-[10px] mt-1" onClick={() => addModelRow(idx)}><Plus className="w-2.5 h-2.5 mr-1" /> Add Row</Button>
                      </div>
                      {/* Bolton Ratios */}
                      <div className="grid grid-cols-2 gap-3 pt-2 border-t border-border/30">
                        <div className="space-y-1">
                          <Label className="text-[10px] text-muted-foreground">Anterior Ratio (norm: {data.anteriorRatio?.norm || '77.2±0.2%'})</Label>
                          <div className="flex gap-2">
                            <Input placeholder="Value" value={data.anteriorRatio?.value || ''} onChange={e => updateModelField(idx, 0, 'anteriorValue', e.target.value)} className="h-7 text-xs" />
                            <Input placeholder="Diff" value={data.anteriorRatio?.diff || ''} onChange={e => updateModelField(idx, 0, 'anteriorDiff', e.target.value)} className="h-7 text-xs w-20" />
                          </div>
                        </div>
                        <div className="space-y-1">
                          <Label className="text-[10px] text-muted-foreground">Overall Ratio (norm: {data.overallRatio?.norm || '91.3±0.3%'})</Label>
                          <div className="flex gap-2">
                            <Input placeholder="Value" value={data.overallRatio?.value || ''} onChange={e => updateModelField(idx, 0, 'overallValue', e.target.value)} className="h-7 text-xs" />
                            <Input placeholder="Diff" value={data.overallRatio?.diff || ''} onChange={e => updateModelField(idx, 0, 'overallDiff', e.target.value)} className="h-7 text-xs w-20" />
                          </div>
                        </div>
                      </div>
                      </>)}
                    </div>
                  );
                })}
                {modelSections.length === 0 && (
                  <p className="text-sm text-muted-foreground text-center py-4">Upload a PDF to embed it as-is, or click Add for manual entry</p>
                )}
              </CardContent>
            </CollapsibleContent>
          </Card>
        </Collapsible>

        {/* Cephalometric */}
        <Collapsible open={openSections.ceph}>
          <Card>
            <SectionHeader sectionKey="ceph" icon={<Scan className="w-4 h-4 text-chart-5" />} title="Cephalometric Analysis" count={cephSections.length}>
              {isEditing && (
                <Button variant="outline" size="sm" className="h-7 text-[10px]" onClick={e => { e.stopPropagation(); addEmptyCephalometric(); }}>
                  <Plus className="w-3 h-3 mr-1" /> Add
                </Button>
              )}
            </SectionHeader>
            <CollapsibleContent>
              <CardContent className="pt-0 space-y-4">
                {cephSections.map((cs, idx) => {
                  const data = cs.data_json || {};
                  return (
                    <div key={idx} className="p-4 rounded-lg border border-border/50 space-y-4">
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-semibold">{cs.caption || 'Cephalometric Analysis'}</span>
                        <div className="flex items-center gap-1">
                          {isEditing && (
                            <label className="cursor-pointer">
                              <Badge variant="outline" className="cursor-pointer text-[10px] hover:bg-accent"><Upload className="w-3 h-3 mr-1" />HTML</Badge>
                              <input type="file" accept=".html,.htm" className="hidden" onChange={e => handleCephHtmlUpload(e, idx)} />
                            </label>
                          )}
                          {reorderCtrls('cephalometric', idx, cephSections.length)}
                          {isEditing && <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive" onClick={() => removeSection('cephalometric', idx)}><Trash2 className="w-3 h-3" /></Button>}
                        </div>
                      </div>

                      {/* SVG Preview (manual mode only — embedded HTML report renders itself) */}
                      {data.cephSvg && !data.htmlDoc && (
                        <div className="flex justify-center border border-border/30 rounded-lg p-2 bg-card max-h-64 overflow-auto">
                          <div dangerouslySetInnerHTML={{ __html: sanitizeSvg(data.cephSvg) }} className="max-w-full [&_svg]:max-w-full [&_svg]:h-auto" />
                        </div>
                      )}

                      {/* Full-document HTML embed (when an HTML report file was uploaded) */}
                      {data.htmlDoc && (
                        <div>
                          <p className="text-[10px] text-muted-foreground mb-1">Uploaded report (rendered as-is)</p>
                          <HtmlDocFrame html={data.htmlDoc} maxHeight={900} />
                        </div>
                      )}

                      {/* Analysis tables — hidden when an HTML report is embedded */}
                      {!data.htmlDoc && (['skeletal', 'dental', 'softTissue'] as const).map(category => {
                        const items = data[category] || [];
                        const label = category === 'softTissue' ? 'Soft Tissue' : category.charAt(0).toUpperCase() + category.slice(1);
                        return (
                          <div key={category} className="space-y-1">
                            <div className="flex items-center justify-between">
                              <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">{label} Analysis</span>
                              {isEditing && (
                                <Button variant="ghost" size="sm" className="h-5 text-[9px]" onClick={() => addCephRow(idx, category)}><Plus className="w-2.5 h-2.5 mr-0.5" />Row</Button>
                              )}
                            </div>
                            <div className="overflow-x-auto">
                              <table className="w-full text-xs border-collapse">
                                <thead>
                                  <tr className="border-b border-border">
                                    <th className="text-left py-1 px-2 text-muted-foreground font-medium">Parameter</th>
                                    <th className="text-center py-1 px-2 text-muted-foreground font-medium w-20">Norm</th>
                                    <th className="text-center py-1 px-2 text-muted-foreground font-medium w-20">Value</th>
                                    <th className="text-left py-1 px-2 text-muted-foreground font-medium">Inference</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {items.map((item: any, ri: number) => (
                                    <tr key={ri} className="border-b border-border/20">
                                      <td className="py-1 px-2"><Input readOnly={!isEditing} value={item.parameter || ''} onChange={e => updateCephField(idx, category, ri, 'parameter', e.target.value)} className="h-7 text-xs border-0 p-0 shadow-none" /></td>
                                      <td className="py-1 px-2"><Input readOnly={!isEditing} value={item.norm || ''} onChange={e => updateCephField(idx, category, ri, 'norm', e.target.value)} className="h-7 text-xs text-center border-0 p-0 shadow-none" /></td>
                                      <td className="py-1 px-2"><Input readOnly={!isEditing} value={item.computed || ''} onChange={e => updateCephField(idx, category, ri, 'computed', e.target.value)} className="h-7 text-xs text-center border-0 p-0 shadow-none" /></td>
                                      <td className="py-1 px-2"><Input readOnly={!isEditing} value={item.inference || ''} onChange={e => updateCephField(idx, category, ri, 'inference', e.target.value)} className="h-7 text-xs border-0 p-0 shadow-none" /></td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
                {cephSections.length === 0 && (
                  <p className="text-sm text-muted-foreground text-center py-4">Add cephalometric analysis manually or upload HTML file</p>
                )}
              </CardContent>
            </CollapsibleContent>
          </Card>
        </Collapsible>

        {/* Images */}
        <Collapsible open={openSections.images}>
          <Card>
            <SectionHeader sectionKey="images" icon={<Image className="w-4 h-4 text-chart-4" />} title="Images" count={imageSections.length}>
              {isEditing && (
                <div className="flex gap-1">
                  <label className="cursor-pointer">
                    <Badge variant="outline" className="cursor-pointer text-[10px] hover:bg-accent"><Upload className="w-3 h-3 mr-1" />Upload</Badge>
                    <input type="file" accept="image/*" multiple className="hidden" onChange={handleImageUpload} />
                  </label>
                  <Badge variant="outline" className="cursor-pointer text-[10px] hover:bg-accent" onClick={e => { e.stopPropagation(); setAssetPickerTarget('image'); setAssetPickerOpen(true); }}>
                    <Library className="w-3 h-3 mr-1" />Library
                  </Badge>
                </div>
              )}
            </SectionHeader>
            <CollapsibleContent>
              <CardContent className="pt-0">
                {imageSections.length > 0 ? (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    {imageSections.map((img, i) => (
                      <div key={i} className="relative group">
                        {img.file_url ? (
                          <SignedImage src={img.file_url} alt={img.caption || ''} className="w-full rounded-lg border border-border object-cover aspect-square" />
                        ) : isEditing ? (
                          <label className="w-full aspect-square rounded-lg border border-dashed border-border flex flex-col items-center justify-center gap-2 text-xs text-muted-foreground cursor-pointer hover:bg-accent/40">
                            <Upload className="w-5 h-5" />
                            <span>Upload image</span>
                            <input type="file" accept="image/*" className="hidden" onChange={e => { const file = e.target.files?.[0]; if (file) chooseSectionFile('image', i, file); e.target.value = ''; }} />
                          </label>
                        ) : (
                          <div className="w-full aspect-square rounded-lg border border-dashed border-border flex items-center justify-center text-xs text-muted-foreground">No image</div>
                        )}
                        {isEditing && (
                          <div className="absolute top-1 right-1 flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
                            {imageSections.length > 1 && (
                              <>
                                <Button variant="secondary" size="icon" className="h-6 w-6" onClick={() => moveSection('image', i, -1)} disabled={i === 0} title="Move left"><ChevronUp className="w-3 h-3 -rotate-90" /></Button>
                                <Button variant="secondary" size="icon" className="h-6 w-6" onClick={() => moveSection('image', i, 1)} disabled={i === imageSections.length - 1} title="Move right"><ChevronDown className="w-3 h-3 -rotate-90" /></Button>
                              </>
                            )}
                            <Button variant="destructive" size="icon" className="h-6 w-6" onClick={() => removeSection('image', i)}><Trash2 className="w-3 h-3" /></Button>
                          </div>
                        )}
                        <Input readOnly={!isEditing} value={img.caption} onChange={e => updateSectionCaption('image', i, e.target.value)} placeholder="Caption" className="text-xs h-7 mt-1" />
                        {isEditing && img.file_url && (
                          <label className="inline-flex cursor-pointer mt-1">
                            <span className="text-[11px] text-primary underline">Replace image</span>
                            <input type="file" accept="image/*" className="hidden" onChange={e => { const file = e.target.files?.[0]; if (file) chooseSectionFile('image', i, file); e.target.value = ''; }} />
                          </label>
                        )}
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="flex flex-col items-center gap-2 p-6 rounded-lg border border-dashed border-border">
                    <Image className="w-6 h-6 text-muted-foreground" />
                    <span className="text-xs text-muted-foreground">{isEditing ? 'Upload images or pick from library' : 'No images'}</span>
                    {isEditing && (
                      <div className="flex gap-2">
                        <label className="cursor-pointer">
                          <Button variant="outline" size="sm" className="text-xs" asChild><span><Upload className="w-3 h-3 mr-1" />Upload</span></Button>
                          <input type="file" accept="image/*" multiple className="hidden" onChange={handleImageUpload} />
                        </label>
                        <Button variant="outline" size="sm" className="text-xs" onClick={() => { setAssetPickerTarget('image'); setAssetPickerOpen(true); }}>
                          <Library className="w-3 h-3 mr-1" />Library
                        </Button>
                      </div>
                    )}
                  </div>
                )}
              </CardContent>
            </CollapsibleContent>
          </Card>
        </Collapsible>

        {/* Videos */}
        <Collapsible open={openSections.videos}>
          <Card>
            <SectionHeader sectionKey="videos" icon={<Video className="w-4 h-4 text-chart-5" />} title="Videos" count={videoSections.length}>
              {isEditing && (
                <div className="flex gap-1">
                  <label className="cursor-pointer">
                    <Badge variant="outline" className="cursor-pointer text-[10px] hover:bg-accent"><Upload className="w-3 h-3 mr-1" />Upload</Badge>
                    <input type="file" accept="video/*" className="hidden" onChange={handleVideoUpload} />
                  </label>
                  <Badge variant="outline" className="cursor-pointer text-[10px] hover:bg-accent" onClick={e => { e.stopPropagation(); setAssetPickerTarget('video'); setAssetPickerOpen(true); }}>
                    <Library className="w-3 h-3 mr-1" />Library
                  </Badge>
                </div>
              )}
            </SectionHeader>
            <CollapsibleContent>
              <CardContent className="pt-0 space-y-3">
                {videoSections.map((v, i) => (
                  <div key={i} className="p-3 rounded-lg border border-border/50 space-y-2">
                    <div className="flex items-center justify-between">
                      {editingSectionName === `video-${i}` ? (
                        <Input value={editNameValue} onChange={e => setEditNameValue(e.target.value)} className="h-6 w-32 text-xs" autoFocus
                          onKeyDown={e => { if (e.key === 'Enter') finishEditName('video', i); }}
                          onBlur={() => setTimeout(() => finishEditName('video', i), 150)} />
                      ) : (
                        <span className="text-sm font-medium flex items-center gap-1">
                          {v.caption || `Video ${i + 1}`}
                          {isEditing && <Pencil className="w-3 h-3 opacity-40 hover:opacity-100 cursor-pointer" onClick={() => startEditName(`video-${i}`, v.caption || `Video ${i + 1}`)} />}
                        </span>
                      )}
                      <div className="flex items-center gap-0.5">
                        {isEditing && (
                          <label className="cursor-pointer mr-1">
                            <Badge variant="outline" className="cursor-pointer text-[10px] hover:bg-accent"><Upload className="w-3 h-3 mr-1" />{v.file_url ? 'Replace' : 'Upload'}</Badge>
                            <input type="file" accept="video/*" className="hidden" onChange={e => { const file = e.target.files?.[0]; if (file) chooseSectionFile('video', i, file); e.target.value = ''; }} />
                          </label>
                        )}
                        {reorderCtrls('video', i, videoSections.length)}
                        {isEditing && <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive" onClick={() => removeSection('video', i)}><Trash2 className="w-3 h-3" /></Button>}
                      </div>
                    </div>
                    {v.file_url ? (
                      <SignedVideo src={v.file_url} controls className="w-full rounded-lg border border-border" />
                    ) : (
                      <div className="rounded-lg border border-dashed border-border p-6 text-center text-xs text-muted-foreground">No video uploaded yet. Use Upload above.</div>
                    )}
                  </div>
                ))}
                {videoSections.length === 0 && (
                  <div className="flex flex-col items-center gap-2 p-6 rounded-lg border border-dashed border-border">
                    <Video className="w-6 h-6 text-muted-foreground" />
                    <span className="text-xs text-muted-foreground">{isEditing ? 'Upload video or pick from library' : 'No videos'}</span>
                    {isEditing && (
                      <div className="flex gap-2">
                        <label className="cursor-pointer">
                          <Button variant="outline" size="sm" className="text-xs" asChild><span><Upload className="w-3 h-3 mr-1" />Upload</span></Button>
                          <input type="file" accept="video/*" className="hidden" onChange={handleVideoUpload} />
                        </label>
                        <Button variant="outline" size="sm" className="text-xs" onClick={() => { setAssetPickerTarget('video'); setAssetPickerOpen(true); }}>
                          <Library className="w-3 h-3 mr-1" />Library
                        </Button>
                      </div>
                    )}
                  </div>
                )}
              </CardContent>
            </CollapsibleContent>
          </Card>
        </Collapsible>

        {/* Audio */}
        <Collapsible open={openSections.audio}>
          <Card>
            <SectionHeader sectionKey="audio" icon={<Mic className="w-4 h-4 text-chart-2" />} title="Audio Notes" count={audioSections.length}>
              {isEditing && (
                <div className="flex gap-1">
                  <label className="cursor-pointer">
                    <Badge variant="outline" className="cursor-pointer text-[10px] hover:bg-accent"><Upload className="w-3 h-3 mr-1" />File</Badge>
                    <input type="file" accept="audio/*" className="hidden" onChange={handleAudioFileUpload} />
                  </label>
                  <Badge variant="outline" className="cursor-pointer text-[10px] hover:bg-accent" onClick={e => { e.stopPropagation(); setAssetPickerTarget('audio'); setAssetPickerOpen(true); }}>
                    <Library className="w-3 h-3 mr-1" />Library
                  </Badge>
                </div>
              )}
            </SectionHeader>
            <CollapsibleContent>
              <CardContent className="pt-0 space-y-4">
                {isEditing && <AudioRecorder onRecorded={handleAudioRecorded} />}
                {audioSections.map((a, i) => (
                  <div key={i} className="p-3 rounded-lg border border-border/50 space-y-2">
                    <div className="flex items-center justify-between">
                      {editingSectionName === `audio-${i}` ? (
                        <Input value={editNameValue} onChange={e => setEditNameValue(e.target.value)} className="h-6 w-32 text-xs" autoFocus
                          onKeyDown={e => { if (e.key === 'Enter') finishEditName('audio', i); }}
                          onBlur={() => setTimeout(() => finishEditName('audio', i), 150)} />
                      ) : (
                        <span className="text-sm font-medium flex items-center gap-1">
                          {a.caption || `Audio ${i + 1}`}
                          {isEditing && <Pencil className="w-3 h-3 opacity-40 hover:opacity-100 cursor-pointer" onClick={() => startEditName(`audio-${i}`, a.caption || `Audio ${i + 1}`)} />}
                        </span>
                      )}
                      <div className="flex items-center gap-0.5">
                        {isEditing && (
                          <label className="cursor-pointer mr-1">
                            <Badge variant="outline" className="cursor-pointer text-[10px] hover:bg-accent"><Upload className="w-3 h-3 mr-1" />{a.file_url ? 'Replace' : 'Upload'}</Badge>
                            <input type="file" accept="audio/*" className="hidden" onChange={e => { const file = e.target.files?.[0]; if (file) chooseSectionFile('audio', i, file); e.target.value = ''; }} />
                          </label>
                        )}
                        {reorderCtrls('audio', i, audioSections.length)}
                        {isEditing && <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive" onClick={() => removeSection('audio', i)}><Trash2 className="w-3 h-3" /></Button>}
                      </div>
                    </div>
                    {a.file_url ? (
                      <SignedAudio src={a.file_url} controls className="w-full" />
                    ) : (
                      <div className="rounded-lg border border-dashed border-border p-4 text-center text-xs text-muted-foreground">No audio uploaded yet. Use Upload above or record a note.</div>
                    )}
                    {a.data_json?.transcription && (
                      <div className="p-2 bg-muted/50 rounded-lg text-xs">{a.data_json.transcription}</div>
                    )}
                  </div>
                ))}
              </CardContent>
            </CollapsibleContent>
          </Card>
        </Collapsible>

        {/* Tooth Chart */}
        <Collapsible open={openSections.tooth_chart}>
          <Card>
            <SectionHeader sectionKey="tooth_chart" icon={<MousePointerClick className="w-4 h-4 text-primary" />} title="Tooth Chart" count={toothChartSections.length}>
              {isEditing && (
                <Button variant="outline" size="sm" className="h-7 text-[10px]" onClick={e => { e.stopPropagation(); addToothChart(); }}>
                  <Plus className="w-3 h-3 mr-1" /> Add
                </Button>
              )}
            </SectionHeader>
            <CollapsibleContent>
              <CardContent className="pt-0 space-y-4">
                {toothChartSections.map((tc, idx) => {
                  const teeth: string[] = tc.data_json?.teeth || [];
                  const teethSet = new Set(teeth);
                  return (
                    <div key={idx} className="p-4 rounded-lg border border-border/50 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <Input
                          value={tc.caption}
                          onChange={e => updateSectionCaption('tooth_chart', idx, e.target.value)}
                          className="h-7 text-xs max-w-xs"
                          disabled={!isEditing}
                        />
                        <div className="flex items-center gap-0.5">
                          {reorderCtrls('tooth_chart', idx, toothChartSections.length)}
                          {isEditing && (
                            <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive" onClick={() => removeSection('tooth_chart', idx)}>
                              <Trash2 className="w-3 h-3" />
                            </Button>
                          )}
                        </div>
                      </div>
                      <PlanToothChartPicker
                        selected={teethSet}
                        onChange={(next) => updateToothChart(idx, { teeth: Array.from(next).sort() })}
                        readOnly={!isEditing}
                      />

                      <Textarea
                        value={tc.data_json?.notes || ''}
                        onChange={e => updateToothChart(idx, { notes: e.target.value })}
                        placeholder="Notes about these teeth..."
                        rows={2}
                        className="text-xs"
                        disabled={!isEditing}
                      />
                      {teeth.length > 0 && (
                        <div className="flex flex-wrap gap-1">
                          {teeth.map(t => <Badge key={t} variant="outline" className="text-[10px]">{t}</Badge>)}
                        </div>
                      )}
                    </div>
                  );
                })}
                {toothChartSections.length === 0 && (
                  <p className="text-xs text-muted-foreground text-center py-4">No tooth charts. Click "Add" to mark teeth on a Palmer diagram.</p>
                )}
              </CardContent>
            </CollapsibleContent>
          </Card>
        </Collapsible>

        {/* Tables */}
        <Collapsible open={openSections.tables}>
          <Card>
            <SectionHeader sectionKey="tables" icon={<span className="w-4 h-4 rounded-sm bg-chart-1 flex items-center justify-center text-[8px] text-primary-foreground font-bold">T</span>} title="Tables" count={tableSections.length}>
              {isEditing && (
                <Button variant="outline" size="sm" className="h-7 text-[10px]" onClick={e => {
                  e.stopPropagation();
                  setTableSections(prev => [...prev, {
                    section_type: 'table',
                    data_json: emptyTableData(),
                    file_url: null,
                    caption: `Table ${prev.length + 1}`,
                    sort_order: prev.length,
                  }]);
                  setOpenSections(p => ({ ...p, tables: true }));
                }}>
                  <Plus className="w-3 h-3 mr-1" /> Add
                </Button>
              )}
            </SectionHeader>
            <CollapsibleContent>
              <CardContent className="pt-0 space-y-4">
                {tableSections.map((ts, idx) => (
                  <div key={idx} className="p-4 rounded-lg border border-border/50 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <Input
                        value={ts.caption || ''}
                        onChange={e => updateSectionCaption('table', idx, e.target.value)}
                        placeholder={`Table ${idx + 1}`}
                        className="h-7 text-sm font-semibold max-w-xs"
                        disabled={!isEditing}
                      />
                      <div className="flex items-center gap-0.5">
                        {reorderCtrls('table', idx, tableSections.length)}
                        {isEditing && (
                          <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive" onClick={() => removeSection('table', idx)}>
                            <Trash2 className="w-3 h-3" />
                          </Button>
                        )}
                      </div>
                    </div>
                    <TableSectionEditor
                      data={ts.data_json}
                      onChange={(next) => setTableSections(prev => prev.map((s, i) => i === idx ? { ...s, data_json: next } : s))}
                      disabled={!isEditing}
                    />
                  </div>
                ))}
                {tableSections.length === 0 && (
                  <p className="text-xs text-muted-foreground text-center py-4">No tables yet. Click "Add" to create a named rows/columns grid.</p>
                )}
              </CardContent>
            </CollapsibleContent>
          </Card>
        </Collapsible>


        {/* Embedded viewers — hidden external link, admin-only */}
        {(embedSections.length > 0 || (isEditing && isAdmin)) && (
          <Collapsible open={openSections.embeds}>
            <Card>
              <SectionHeader sectionKey="embeds" icon={<Scan className="w-4 h-4 text-primary" />} title="Embedded viewer" count={embedSections.length}>
                {isEditing && isAdmin && (
                  <Button variant="outline" size="sm" className="h-7 text-[10px]" onClick={e => {
                    e.stopPropagation();
                    setEmbedSections(prev => [...prev, {
                      section_type: 'embed',
                      data_json: { embed_key: crypto.randomUUID(), aspect: '16/9', mask_corners: ['top-right'] },
                      file_url: null,
                      caption: `Viewer ${prev.length + 1}`,
                      sort_order: prev.length,
                    }]);
                    setOpenSections(p => ({ ...p, embeds: true }));
                  }}>
                    <Plus className="w-3 h-3 mr-1" /> Add
                  </Button>
                )}
              </SectionHeader>
              <CollapsibleContent>
                <CardContent className="pt-0 space-y-4">
                  {embedSections.map((es, idx) => {
                    const key: string = es.data_json?.embed_key || '';
                    const draft = embedUrlDrafts[key] ?? '';
                    return (
                      <div key={key || idx} className="p-4 rounded-lg border border-border/50 space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <Input
                            value={es.caption || ''}
                            onChange={e => updateSectionCaption('embed', idx, e.target.value)}
                            placeholder={`Viewer ${idx + 1}`}
                            className="h-7 text-sm font-semibold max-w-xs"
                            disabled={!isEditing}
                          />
                          <div className="flex items-center gap-0.5">
                            {reorderCtrls('embed', idx, embedSections.length)}
                            {isEditing && isAdmin && (
                              <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive" onClick={() => removeSection('embed', idx)}>
                                <Trash2 className="w-3 h-3" />
                              </Button>
                            )}
                          </div>
                        </div>

                        {isEditing && isAdmin ? (
                          <div className="space-y-2">
                            <Label className="text-[10px] text-muted-foreground">Viewer link (never shown to viewers)</Label>
                            <Input
                              value={draft}
                              onChange={e => setEmbedUrlDrafts(prev => ({ ...prev, [key]: e.target.value }))}
                              placeholder="https://patient.example.com/..."
                              className="h-8 text-xs font-mono"
                            />
                            <div className="flex flex-wrap items-center gap-2">
                              <Select
                                value={es.data_json?.aspect || '16/9'}
                                onValueChange={v => setEmbedSections(prev => prev.map((sec, i) => i === idx ? { ...sec, data_json: { ...(sec.data_json || {}), aspect: v } } : sec))}
                              >
                                <SelectTrigger className="h-7 w-28 text-[11px]"><SelectValue /></SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="16/9">16 : 9</SelectItem>
                                  <SelectItem value="4/3">4 : 3</SelectItem>
                                  <SelectItem value="1/1">1 : 1</SelectItem>
                                  <SelectItem value="3/4">3 : 4 (tall)</SelectItem>
                                </SelectContent>
                              </Select>
                              {(['top-right', 'top-left', 'bottom-right', 'bottom-left'] as const).map(corner => {
                                const active: string[] = es.data_json?.mask_corners || ['top-right'];
                                const on = active.includes(corner);
                                return (
                                  <Button
                                    key={corner}
                                    type="button"
                                    size="sm"
                                    variant={on ? 'default' : 'outline'}
                                    className="h-7 text-[10px]"
                                    onClick={() => setEmbedSections(prev => prev.map((sec, i) => {
                                      if (i !== idx) return sec;
                                      const cur: string[] = sec.data_json?.mask_corners || ['top-right'];
                                      const next = cur.includes(corner) ? cur.filter(c => c !== corner) : [...cur, corner];
                                      return { ...sec, data_json: { ...(sec.data_json || {}), mask_corners: next } };
                                    }))}
                                  >
                                    Mask {corner.replace('-', ' ')}
                                  </Button>
                                );
                              })}
                            </div>
                            <p className="text-[10px] text-muted-foreground leading-snug">
                              Viewers see the content only — the link is stored separately and served through a short-lived internal address. Masked corners cover the external-open control on phone, tablet and desktop. Save the plan to apply.
                            </p>
                          </div>
                        ) : null}

                        {planId && key && (
                          <PlanEmbedFrame
                            planId={planId}
                            sectionKey={key}
                            label={null}
                            aspect={es.data_json?.aspect}
                            maskCorners={es.data_json?.mask_corners}
                          />
                        )}
                      </div>
                    );
                  })}
                  {embedSections.length === 0 && (
                    <p className="text-xs text-muted-foreground text-center py-4">No viewer yet. Click "Add" to embed an external viewer with a hidden link.</p>
                  )}
                </CardContent>
              </CollapsibleContent>
            </Card>
          </Collapsible>
        )}

        {formSections.length > 0 && (
          <Collapsible open={openSections.form}>
            <Card>
              <SectionHeader sectionKey="form" icon={<FileText className="w-4 h-4 text-primary" />} title="Form fields" count={formSections.length} />
              <CollapsibleContent>
                <CardContent className="pt-0 space-y-3">
                  {Object.entries(formSections.reduce<Record<string, { idx: number; section: SectionItem }[]>>((acc, s, idx) => {
                    const title = (s.data_json?.element?.section_title as string) || 'Form';
                    (acc[title] ||= []).push({ idx, section: s });
                    return acc;
                  }, {})).map(([groupTitle, items]) => (
                    <div key={groupTitle} className="rounded-md border border-border/50 p-3 space-y-3">
                      <div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{groupTitle}</div>
                      {items.map(({ idx, section }) => {
                        const el = section.data_json?.element || {};
                        const val = section.data_json?.value;
                        const setValue = (next: any) => setFormSections(prev => prev.map((s, i) => i === idx ? { ...s, data_json: { ...(s.data_json || {}), value: next } } : s));
                        const setAttachment = (file: File) => {
                          const blobUrl = URL.createObjectURL(file);
                          setFormSections(prev => prev.map((s, i) => i === idx ? {
                            ...s,
                            file,
                            file_url: blobUrl,
                            data_json: {
                              ...(s.data_json || {}),
                              value: {
                                file_url: blobUrl,
                                url: blobUrl,
                                storage_path: null,
                                name: file.name,
                                mime: file.type || 'application/octet-stream',
                                size: file.size,
                              },
                            },
                          } : s));
                        };
                        const clearAttachment = () => setFormSections(prev => prev.map((s, i) => i === idx ? {
                          ...s,
                          file: undefined,
                          file_url: null,
                          data_json: { ...(s.data_json || {}), value: null, storage_path: undefined },
                        } : s));
                        return (
                          <div key={`${section.id || idx}-${el.id || idx}`} className="space-y-1">
                            <Label className="text-xs flex items-center gap-1">
                              {el.label || section.caption || 'Field'}
                              {el.required && <span className="text-destructive" title="Required">*</span>}
                            </Label>
                            {el.description && <p className="text-[10px] text-muted-foreground">{el.description}</p>}
                            {(() => {
                              switch (el.type) {
                                case 'single_line':
                                case 'text':
                                  return <Input value={val ?? ''} onChange={(e) => setValue(e.target.value)} disabled={!isEditing} className="h-8 text-xs" />;
                                case 'multi_line':
                                case 'textarea':
                                case 'notes':
                                  return <Textarea value={val ?? ''} onChange={(e) => setValue(e.target.value)} disabled={!isEditing} rows={3} className="text-xs" />;
                                case 'wysiwyg':
                                  return isEditing
                                    ? <RichTextEditor value={val ?? ''} onChange={setValue} placeholder={el.label} minHeight="90px" />
                                    : <div className="rounded-md border border-input bg-background px-3 py-2"><RichTextView html={val ?? ''} /></div>;
                                case 'number':
                                  return <Input type="number" value={val ?? ''} min={el.min} max={el.max} onChange={(e) => setValue(e.target.value === '' ? null : Number(e.target.value))} disabled={!isEditing} className="h-8 text-xs" />;
                                case 'date':
                                  return <Input type="date" value={val ?? ''} onChange={(e) => setValue(e.target.value)} disabled={!isEditing} className="h-8 text-xs" />;
                                case 'yes_no':
                                  return (
                                    <Select value={val ?? ''} onValueChange={setValue} disabled={!isEditing}>
                                      <SelectTrigger className="h-8 text-xs"><SelectValue placeholder="Select..." /></SelectTrigger>
                                      <SelectContent>
                                        <SelectItem value="yes">Yes</SelectItem>
                                        <SelectItem value="no">No</SelectItem>
                                      </SelectContent>
                                    </Select>
                                  );
                                case 'radio':
                                case 'dropdown':
                                  return (
                                    <Select value={val ?? ''} onValueChange={setValue} disabled={!isEditing}>
                                      <SelectTrigger className="h-8 text-xs"><SelectValue placeholder="Select..." /></SelectTrigger>
                                      <SelectContent>
                                        {(el.options || []).map((o: string) => <SelectItem key={o} value={o}>{o}</SelectItem>)}
                                      </SelectContent>
                                    </Select>
                                  );
                                case 'checkbox': {
                                  const arr: string[] = Array.isArray(val) ? val : (val ? [val] : []);
                                  const allowMulti = el.allow_multiple !== false;
                                  return (
                                    <div className="flex flex-wrap gap-2">
                                      {(el.options || []).map((o: string) => {
                                        const checked = arr.includes(o);
                                        return (
                                          <label key={o} className="flex items-center gap-1 text-xs cursor-pointer">
                                            <input
                                              type={allowMulti ? 'checkbox' : 'radio'}
                                              checked={checked}
                                              disabled={!isEditing}
                                              onChange={() => {
                                                if (!allowMulti) { setValue([o]); return; }
                                                const next = new Set(arr);
                                                if (checked) next.delete(o); else next.add(o);
                                                setValue(Array.from(next));
                                              }}
                                            />
                                            {o}
                                          </label>
                                        );
                                      })}
                                    </div>
                                  );
                                }
                                case 'image':
                                case 'gallery':
                                case 'video':
                                case 'audio': {
                                  const attachment = typeof val === 'object' && val ? val : null;
                                  const src = attachment?.file_url || attachment?.url || attachment?.storage_path || section.file_url;
                                  const accept = el.type === 'video' ? 'video/*' : el.type === 'audio' ? 'audio/*' : 'image/*';
                                  const noun = el.type === 'video' ? 'video' : el.type === 'audio' ? 'audio' : 'image';
                                  return (
                                    <div className="rounded-md border border-dashed border-border p-3 space-y-2">
                                      {src ? (
                                        el.type === 'video'
                                          ? <SignedVideo src={src} controls className="w-full max-h-96 rounded-md" />
                                          : el.type === 'audio'
                                            ? <SignedAudio src={src} controls />
                                            : <SignedImage src={src} alt={attachment?.name || el.label || 'Image'} className="w-full max-h-96 object-contain rounded-md" />
                                      ) : (
                                        <p className="text-xs text-muted-foreground">No {noun} uploaded yet</p>
                                      )}
                                      {isEditing && (
                                        <div className="flex flex-wrap items-center gap-2">
                                          <label className="cursor-pointer">
                                            <Badge variant="outline" className="cursor-pointer text-[10px] hover:bg-accent"><Upload className="w-3 h-3 mr-1" />{src ? `Replace ${noun}` : `Upload ${noun}`}</Badge>
                                            <input type="file" accept={accept} className="hidden" onChange={(e) => { const file = e.target.files?.[0]; if (file) setAttachment(file); e.target.value = ''; }} />
                                          </label>
                                          {attachment?.name && <span className="text-[11px] text-muted-foreground truncate max-w-[260px]">{attachment.name}</span>}
                                          {src && <Button type="button" variant="ghost" size="sm" className="h-7 text-[10px] text-destructive" onClick={clearAttachment}>Remove</Button>}
                                        </div>
                                      )}
                                    </div>
                                  );
                                }
                                case 'pdf_doc': {
                                  const attachment = typeof val === 'object' && val ? val : null;
                                  const src = attachment?.file_url || attachment?.url || attachment?.storage_path || section.file_url;
                                  return (
                                    <div className="space-y-2">
                                      {src ? <PdfEmbed src={src} title={attachment?.name || el.label || 'PDF document'} height={360} /> : <PdfEmbed src={null} height={160} />}
                                      {isEditing && (
                                        <div className="flex flex-wrap items-center gap-2">
                                          <label className="cursor-pointer">
                                            <Badge variant="outline" className="cursor-pointer text-[10px] hover:bg-accent"><Upload className="w-3 h-3 mr-1" />{src ? 'Replace PDF' : 'Upload PDF'}</Badge>
                                            <input type="file" accept="application/pdf,.pdf" className="hidden" onChange={(e) => { const file = e.target.files?.[0]; if (file) setAttachment(file); e.target.value = ''; }} />
                                          </label>
                                          {attachment?.name && <span className="text-[11px] text-muted-foreground truncate max-w-[260px]">{attachment.name}</span>}
                                          {src && <Button type="button" variant="ghost" size="sm" className="h-7 text-[10px] text-destructive" onClick={clearAttachment}>Remove</Button>}
                                        </div>
                                      )}
                                    </div>
                                  );
                                }
                                case 'file':
                                case 'html_doc': {
                                  const attachment = typeof val === 'object' && val ? val : null;
                                  const src = attachment?.file_url || attachment?.url || attachment?.storage_path || section.file_url;
                                  return (
                                    <div className="rounded-md border border-dashed border-border p-3 space-y-2">
                                      <div className="flex items-center justify-between gap-3">
                                        <span className="text-xs text-muted-foreground truncate">{attachment?.name || (src ? 'Attached file' : 'No file uploaded yet')}</span>
                                        {src && <Button asChild type="button" variant="outline" size="sm" className="h-7 text-[10px]"><SignedLink href={src}>Open</SignedLink></Button>}
                                      </div>
                                      {isEditing && (
                                        <div className="flex flex-wrap items-center gap-2">
                                          <label className="cursor-pointer">
                                            <Badge variant="outline" className="cursor-pointer text-[10px] hover:bg-accent"><Upload className="w-3 h-3 mr-1" />{src ? 'Replace' : 'Upload'}</Badge>
                                            <input type="file" accept={el.type === 'html_doc' ? '.html,.htm,text/html' : undefined} className="hidden" onChange={(e) => { const file = e.target.files?.[0]; if (file) setAttachment(file); e.target.value = ''; }} />
                                          </label>
                                          {src && <Button type="button" variant="ghost" size="sm" className="h-7 text-[10px] text-destructive" onClick={clearAttachment}>Remove</Button>}
                                        </div>
                                      )}
                                    </div>
                                  );
                                }
                                default:
                                  return <Textarea value={val ?? ''} onChange={(e) => setValue(e.target.value)} disabled={!isEditing} rows={2} className="text-xs" placeholder={`(${el.type})`} />;
                              }
                            })()}
                          </div>
                        );
                      })}
                    </div>
                  ))}
                </CardContent>
              </CollapsibleContent>
            </Card>
          </Collapsible>
        )}

          </>
        )}

        {/* Summary footer */}
        {totalSections > 0 && (
          <div className="flex flex-wrap gap-2 text-xs">
            {feasibilitySections.length > 0 && <Badge variant="secondary">✓ Feasibility</Badge>}
            {iprSections.length > 0 && <Badge variant="secondary">✓ {iprSections.length} IPR</Badge>}
            {movementSections.length > 0 && <Badge variant="secondary">✓ {movementSections.length} Movement</Badge>}
            {modelSections.length > 0 && <Badge variant="secondary">✓ Model Analysis</Badge>}
            {cephSections.length > 0 && <Badge variant="secondary">✓ Cephalometric</Badge>}
            {toothChartSections.length > 0 && <Badge variant="secondary">✓ {toothChartSections.length} Tooth Chart</Badge>}
            {imageSections.length > 0 && <Badge variant="secondary">✓ {imageSections.length} Images</Badge>}
            {videoSections.length > 0 && <Badge variant="secondary">✓ {videoSections.length} Videos</Badge>}
            {audioSections.length > 0 && <Badge variant="secondary">✓ {audioSections.length} Audio</Badge>}
            {tableSections.length > 0 && <Badge variant="secondary">✓ {tableSections.length} Tables</Badge>}
            {embedSections.length > 0 && <Badge variant="secondary">✓ {embedSections.length} Viewer</Badge>}
            {formSections.length > 0 && <Badge variant="secondary">✓ {formSections.length} Form fields</Badge>}
          </div>
        )}
      </main>

      {/* Mobile-only sticky footer: only shows section count; primary actions live in the top header. */}
      <div className="md:hidden fixed bottom-16 left-0 right-0 bg-card/95 backdrop-blur border-t border-border px-3 py-2 flex items-center justify-between z-10 pb-[env(safe-area-inset-bottom)]">
        <span className="text-xs text-muted-foreground">{totalSections} section{totalSections !== 1 ? 's' : ''}</span>
        {isEditing && (
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={savePlan} disabled={saving}>
              <Save className="w-3 h-3 mr-1" /> {saving ? 'Saving…' : 'Save'}
            </Button>
            <Button size="sm" onClick={publishPlan} className="dental-gradient" disabled={saving || !planName || !canPublishPlan}>
              <Eye className="w-3 h-3 mr-1" /> Publish
            </Button>
          </div>
        )}
      </div>

      {/* Asset Picker Dialog */}
      <AssetPickerDialog
        open={assetPickerOpen}
        onClose={() => { setAssetPickerOpen(false); setAssetPickerTarget(null); }}
        multiSelect={assetPickerTarget === 'image'}
        filterTypes={assetPickerTarget ? [assetPickerTarget] : undefined}
        onSelect={(picked) => {
          if (!assetPickerTarget) return;
          picked.forEach(p => {
            const section: SectionItem = {
              section_type: assetPickerTarget,
              data_json: null,
              file_url: p.url,
              caption: p.name || `${assetPickerTarget} from library`,
              sort_order: 0,
            };
            switch (assetPickerTarget) {
              case 'image':
                setImageSections(prev => [...prev, { ...section, sort_order: prev.length }]);
                setOpenSections(prev => ({ ...prev, images: true }));
                break;
              case 'video':
                setVideoSections(prev => [...prev, { ...section, sort_order: prev.length }]);
                setOpenSections(prev => ({ ...prev, videos: true }));
                break;
              case 'audio':
                setAudioSections(prev => [...prev, { ...section, sort_order: prev.length }]);
                setOpenSections(prev => ({ ...prev, audio: true }));
                break;
            }
          });
          toast.success(`${picked.length} file${picked.length !== 1 ? 's' : ''} added from library`);
        }}
      />
      <ConfirmDialog
        open={confirmUnpublishOpen}
        onOpenChange={setConfirmUnpublishOpen}
        title="Unpublish this plan?"
        description="The public share link will stop working and the patient will no longer see this plan."
        confirmLabel="Unpublish"
        destructive
        onConfirm={() => unpublishPlan()}
      />
      {planId && (
        <ShareSettingsDialog
          open={shareSettingsOpen}
          onOpenChange={setShareSettingsOpen}
          target="plan"
          targetId={planId}
          entityLabel={planName || 'this plan'}
        />
      )}
    </div>
  );
}

/** Tooth chart picker for plan sections — same chart as the clinical module,
 *  including the deciduous (baby teeth) arch toggle. */
function PlanToothChartPicker({
  selected, onChange, readOnly,
}: { selected: Set<string>; onChange: (next: Set<string>) => void; readOnly?: boolean }) {
  // Baby teeth show automatically when the saved selection already has some.
  const [showDeciduous, setShowDeciduous] = useState(
    () => Array.from(selected).some(t => /^[5-8][1-5]$/.test(t)),
  );
  return (
    <PalmerToothPicker
      selected={selected}
      onChange={onChange}
      readOnly={readOnly}
      showDeciduous={showDeciduous}
      onShowDeciduousChange={setShowDeciduous}
      showArchActions={!readOnly}
    />
  );
}
