import { latestCreated, resolveProjectPlanSelection } from '@/lib/project-plan-selection';
import { getRouteApi } from '@tanstack/react-router';
import BackButton from '@/components/BackButton';
import { useEffect, useState, useCallback, lazy, Suspense } from 'react';
import PatientQRSticker from '@/components/PatientQRSticker';
import CasePulse from '@/components/pulse/CasePulse';
import OwnerChips from '@/components/OwnerChips';
import EntityRail from '@/components/EntityRail';
import { Dialog as QRDialog, DialogContent as QRDialogContent, DialogHeader as QRDialogHeader, DialogTitle as QRDialogTitle } from '@/components/ui/dialog';
import { QrCode, KeyRound } from 'lucide-react';
import PatientLoginDialog from '@/components/PatientLoginDialog';
import { useRealtimePatient } from '@/hooks/useRealtimePatient';
import { Skeleton } from '@/components/ui/skeleton';
import { formatDate, formatDateTime } from '@/lib/utils';
import { formatMoney, formatBase, convertToBase } from '@/lib/money';
import { projectInvoiceAmounts, projectInvoiceFilter } from '@/lib/project-invoice';
import { estimateStage } from '@/services/estimates';
import { RelationalChip } from '@/components/RelationalChip';
import { SHARE_BASE_URL, getInAppShareUrl, getPublicUrl } from '@/lib/share-utils';
import { useNavigate, useParams, useSearchParams, useLocation } from '@/lib/router-compat';
import { useAuth } from '@/hooks/useAuth';
import { useRole } from '@/hooks/useRole';
import { useUserScope } from '@/hooks/useUserScope';
import { supabase } from '@/integrations/supabase/client';
import {
  createPatient,
  updatePatient,
  insertPhase,
  insertPhaseSilent,
  updatePhaseName as svcUpdatePhaseName,
  deletePhase,
  deleteTreatmentPlanRow,
  updateTreatmentPlanStatus,
  decideTreatmentPlan,
  insertPlanRemark,
  addPlanRemark,
  insertCommunication,
  updateAllAssetsViewableForCase,
  updateAllAssetsDownloadableForCase,
  updateAssetViewable,
  updateAssetDownloadable,
  insertTask,
  updateTaskStatus as svcUpdateTaskStatus,
  deleteTask,
  insertAppointment,
  updateAppointmentStatus,
  deletePlanRemark,
} from '@/services/patients';
import { SignedImage, SignedLink } from '@/components/SignedImage';
import { SignedVideo, SignedAudio } from '@/components/SignedVideo';
import RichTextView from '@/components/RichTextView';
import HtmlDocFrame from '@/components/HtmlDocFrame';
import PdfEmbed from '@/components/PdfEmbed';
import TableSectionView from '@/components/TableSectionView';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion';
import JobStageStrip from '@/components/production/JobStageStrip';
import ExecutionLifecycle from '@/components/lifecycle/ExecutionLifecycle';
import {
  Collapsible, CollapsibleContent, CollapsibleTrigger } from
'@/components/ui/collapsible';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from
'@/components/ui/alert-dialog';
import { toast } from 'sonner';
import { readSnapshot, saveSnapshot, evictSnapshot } from '@/lib/offline-cache';
import AsOfStamp from '@/components/AsOfStamp';
import { format } from 'date-fns';
import { sanitizeSvg } from '@/lib/sanitize';
import {
  ArrowLeft, Plus,
  Edit, Trash2, Copy, Share2, Save, FileText, MessageSquare, Users,
  CreditCard, DollarSign, History, ImageIcon, Download, ExternalLink, Clock,
  Briefcase, Receipt, Paperclip, CalendarDays, CheckCircle, XCircle, Factory,
  HeartPulse, Stethoscope, ClipboardList, Syringe, Activity, ChevronDown, Calendar, Network as NetworkIcon } from
  'lucide-react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, DropdownMenuSeparator } from '@/components/ui/dropdown-menu';
import ShareSettingsDialog from '@/components/ShareSettingsDialog';
import ShareBookingLinkDialog from '@/components/booking/ShareBookingLinkDialog';
import { ShieldCheck } from 'lucide-react';
// Lazy-load heavy tab content — only load when user opens that tab
const MedicalHistoryForm = lazy(() => import('@/components/clinical/MedicalHistoryForm'));
const DentalHistoryForm = lazy(() => import('@/components/clinical/DentalHistoryForm'));
const CommunicationHub = lazy(() => import('@/components/CommunicationHub'));
const ClinicalWorkflowPanel = lazy(() => import('@/components/clinical/ClinicalWorkflowPanel'));
const PatientAlignersTab = lazy(() => import('@/components/aligner/PatientAlignersTab'));
const LotsTracker = lazy(() => import('@/components/lots/LotsTracker'));
const RequestProductionFromReport = lazy(() => import('@/components/lots/RequestProductionFromReport'));
const ClinicalExecutionDashboard = lazy(() => import('@/components/clinical/ClinicalExecutionDashboard'));
import { formatDistanceToNow } from 'date-fns';
import SnaponLogo from '@/components/SnaponLogo';
import FeasibilityCard from '@/components/FeasibilityCard';
import { logAction } from '@/lib/audit';
import IPRQuadrantDiagram from '@/components/clinical/IPRQuadrantDiagram';
import ToothMovementChart from '@/components/ToothMovementChart';
import FilePreviewModal, { PreviewFile } from '@/components/FilePreviewModal';
import { useAssetPolicy } from '@/hooks/useAssetPolicy';
import { resolveAssetAccess } from '@/lib/asset-access';
import { usePermissions } from '@/hooks/usePermissions';
import { IPRData, ToothMovementData } from '@/lib/csv-parser';
import { AssigneeOption, formatAssigneeLabel, loadAssignableProfiles } from '@/lib/assignee-options';
import DelegationBar from '@/components/delegation/DelegationBar';
import { recordRecentView } from '@/hooks/useRecentlyViewed';
import ProductionStatusStrip from '@/components/ProductionStatusStrip';
import { fetchProjectClinicalBundle } from '@/lib/offline-warmup-fetchers';
import { resolveMediaUrl } from '@/lib/media-utils';
import { extractCaseFilesPath } from '@/lib/asset-url';
import CreateInvoiceFromPlanButton from '@/components/billing/CreateInvoiceFromPlanButton';
import PlanContentTabs from '@/components/plan/PlanContentTabs';
import { resolvePresetFieldsForPlans, clearPlanPresetCache } from '@/lib/plan-preset-resolver';
import ThumbnailPickerSheet from '@/components/ThumbnailPickerSheet';
import { EntityAvatar } from '@/components/ui/entity-avatar';
import { ImagePlus } from 'lucide-react';
import RecordPaymentDialog from '@/components/billing/RecordPaymentDialog';
import IssueInvoiceMenuItem from '@/components/billing/IssueInvoiceMenuItem';
import { canRecordPayment, canEditInvoice, canDeleteInvoice, canViewInvoice } from '@/lib/billing-permissions';
import { MoreVertical, Eye, Pencil, Settings as SettingsIcon } from 'lucide-react';
import SendToProductionDialog from '@/components/production/SendToProductionDialog';
import AppointmentChangeRequestsPanel from '@/components/appointments/AppointmentChangeRequestsPanel';
import { ReadFailure } from '@/components/ui/read-failure';
import { readErrorMessage } from '@/lib/read-error';
import WhoCanSeeThis from '@/components/access/WhoCanSeeThis';
const LifecycleTimeline = lazy(() => import('@/components/LifecycleTimeline'));

interface Phase {
  id: string;
  phase_name: string;
  phase_order: number;
  status: string | null;
  created_at: string;
  share_token: string | null;
}

interface Plan {
  id: string;
  phase_id: string;
  plan_name: string;
  plan_date: string | null;
  notes: string | null;
  status: string;
  share_token: string | null;
  sort_order: number;
  created_at: string;
}

interface PlanSection {
  id: string;
  plan_id: string;
  section_type: string;
  data_json: any;
  file_url: string | null;
  caption: string | null;
  sort_order: number;
}

interface Remark {
  id: string;
  plan_id: string;
  remark_text: string;
  created_at: string;
  user_id: string | null;
  display_name?: string;
  /** Guest remarks arrive from share-link holders — identity is unverified. */
  is_guest?: boolean;
  guest_name?: string | null;
  guest_phone?: string | null;
  guest_email?: string | null;
  guest_location?: string | null;
  guest_ip?: string | null;
}

interface PatientData {
  id: string;
  patient_name: string;
  patient_id_label: string | null;
  share_token: string | null;
  doctor_name: string | null;
  clinic_name: string | null;
  lab_name: string | null;
  country: string | null;
  contact_email: string | null;
  contact_phone: string | null;
  patient_age: number | null;
  patient_sex: string | null;
  company_name: string | null;
  primary_user_id: string | null;
  secondary_user_id: string | null;
}

interface ProfileItem {
  user_id: string;
  display_name: string | null;
  email: string | null;
  assignmentSummary: string;
}

interface InvoiceRow {
  id: string;
  patient_id?: string | null;
  items?: unknown;
  amount_usd: number;
  status: string;
  created_at: string;
  patient_name: string;
  display_id?: string | null;
  invoice_number?: string | null;
  currency_local?: string | null;
  balance_due?: number | null;
  exchange_rate?: number | null;
  type?: string | null;
  parent_invoice_id?: string | null;
  share_expires_at?: string | null;
}

interface ReceiptRow {
  id: string;
  invoice_id: string;
  amount: number;
  currency_local?: string | null;
  payment_date: string;
  payment_method: string;
  reference_number: string | null;
  invoice_number?: string | null;
}

interface ExpenseRow {
  id: string;
  invoice_id: string | null;
  patient_id: string | null;
  vendor_name: string | null;
  description: string;
  amount: number;
  currency: string | null;
  category: string;
  is_billable: boolean | null;
  created_at: string;
}

interface AssetRow {
  id: string;
  file_url: string;
  file_type: string;
  category: string;
  original_name?: string;
  is_viewable: boolean;
  is_downloadable: boolean;
  created_at: string;
  display_id?: string;
  uploaded_by?: string | null;
}

function inferAssetFileType(fileType: string | null | undefined, fileUrl: string | null | undefined, name?: string, category?: string): string {
  const current = (fileType || '').toLowerCase();
  if (current && current !== 'application/octet-stream') return fileType || current;
  const probe = `${fileUrl || ''} ${name || ''} ${category || ''}`.toLowerCase();
  if (/\.(jpe?g|png|gif|webp|heic|bmp|svg)(\?|#|$|\s)/.test(probe)) return probe.includes('.png') ? 'image/png' : probe.includes('.webp') ? 'image/webp' : 'image/jpeg';
  if (/\.(mp4|m4v)(\?|#|$|\s)/.test(probe) || /\bvideo\b/.test(probe)) return 'video/mp4';
  if (/\.webm(\?|#|$|\s)/.test(probe)) return 'video/webm';
  if (/\.mov(\?|#|$|\s)/.test(probe)) return 'video/quicktime';
  if (/\.(mp3|m4a|wav|ogg|aac)(\?|#|$|\s)/.test(probe) || /\baudio\b/.test(probe)) return 'audio/mpeg';
  if (/\.pdf(\?|#|$|\s)/.test(probe)) return 'application/pdf';
  return fileType || 'application/octet-stream';
}

interface AuditRow {
  id: string;
  action: string;
  target_name: string | null;
  user_name: string | null;
  details: string | null;
  created_at: string;
}

export default function PatientDetail() {
  const { id } = useParams();
  const isNew = id === 'new';
  const { user } = useAuth();
  const { isAdmin, isPatient, isReceptionist, isDoctor, isCoordinator, isAccounts, isDesigner, isProduction, isDispatch, isUser, isClinic, isLab, role, loading: roleLoading } = useRole();
  // Mirrors the roles allowed on the case-submission page.
  const canSubmitCaseHere = !!role && ['admin', 'coordinator', 'doctor', 'customer_agent', 'sales', 'receptionist', 'lab', 'clinic', 'user'].includes(role);
  // Layer 3: "Create and manage share links" is a switch in the Roles &
  // Permissions grid (sharing.manage). Viewing a shared page in-app is not
  // gated here — only copying links and opening link settings.
  const { can: canPerm } = usePermissions();
  const canManageShareLinks = isAdmin || canPerm('sharing', 'manage');
  const [loginOpen, setLoginOpen] = useState(false);
  // Treat external client roles (user / clinic / lab) as read-only stakeholders that still
  // need visibility into the case workbench, clinical content, assets and billing.
  const isExternalClient = isUser || isClinic || isLab;
  const { filterEntities: scopeFilterEntities } = useUserScope();
  const navigate = useNavigate();

  // Offline read snapshot (allow-listed kind 'project-detail', LRU-capped to 10
  // projects per user). Clinical shape only — never money documents.
  const [offlineAsOf, setOfflineAsOf] = useState<string | null>(null);
  const readProjectSnapshot = useCallback(async (patientId: string) => {
    if (!user) return null;
    const row = await readSnapshot<any>('project-detail', patientId, user.id);
    return row ? { ...(row.payload as any), savedAt: row.savedAt } : null;
  }, [user]);
  const writeProjectSnapshot = useCallback(async (patientId: string, payload: any) => {
    if (!user) return;
    await saveSnapshot('project-detail', patientId, user.id, payload);
  }, [user]);
  const evictProjectSnapshot = useCallback(async (patientId: string) => {
    if (!user) return;
    await evictSnapshot('project-detail', patientId, user.id);
  }, [user]);

  const [patient, setPatient] = useState<PatientData | null>(null);
  const [sendToProductionPlan, setSendToProductionPlan] = useState<{ id: string; name: string; phaseId: string | null; isAligner: boolean } | null>(null);
  const [patientName, setPatientName] = useState('');
  const [editCaseOpen, setEditCaseOpen] = useState(false);
  const [patientIdLabel, setPatientIdLabel] = useState('');
  const [doctorName, setDoctorName] = useState('');
  const [clinicName, setClinicName] = useState('');
  const [labName, setLabName] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [country, setCountry] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [patientAge, setPatientAge] = useState('');
  const [patientSex, setPatientSex] = useState('');
  const [primaryUserId, setPrimaryUserId] = useState('');
  const [secondaryUserId, setSecondaryUserId] = useState('');

  const [phases, setPhases] = useState<Phase[]>([]);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [planPresetFields, setPlanPresetFields] = useState<Record<string, unknown | null>>({});
  const [thumbPickerOpen, setThumbPickerOpen] = useState(false);
  const [thumbRefreshTick, setThumbRefreshTick] = useState(0);
  const [sections, setSections] = useState<PlanSection[]>([]);
  const [remarks, setRemarks] = useState<Remark[]>([]);
  const [profiles, setProfiles] = useState<Record<string, string>>({});
  const [allProfiles, setAllProfiles] = useState<ProfileItem[]>([]);
  const [loading, setLoading] = useState(!isNew);
  const [saving, setSaving] = useState(false);
  const [newRemarkText, setNewRemarkText] = useState<Record<string, string>>({});
  const [editingPhase, setEditingPhase] = useState<string | null>(null);
  const [editPhaseName, setEditPhaseName] = useState('');
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const updateNavigation = getRouteApi('/_shell/patient/$id').useNavigate();
  const rawTab = searchParams.get('tab');
  const initialTab = (rawTab === 'timeline' || rawTab === 'execution') ? 'lifecycle' : (rawTab || (isDoctor ? 'procedures' : 'workbench'));
  const [activeTab, setActiveTab] = useState(initialTab);
  const visiblePlans = isAdmin ? plans : plans.filter(pl => ['published', 'ongoing', 'approved', 'hold', 'rejected'].includes(pl.status));
  const latestPhaseId = latestCreated(phases)?.id;
  const hashPhaseId = location.hash.replace(/^#/, '').match(/^phase-([0-9a-f-]+)$/i)?.[1];
  const selection = resolveProjectPlanSelection(phases, visiblePlans, searchParams.get('phase') || hashPhaseId, searchParams.get('plan'));
  const activePhaseId = selection.phaseId;
  const activePlanId = selection.planId;
  const latestPlanId = latestCreated(visiblePlans.filter(plan => plan.phase_id === activePhaseId))?.id;
  const planSubTab = ['details', 'files', 'chat'].includes(searchParams.get('planTab') || '') ? searchParams.get('planTab')! : 'details';
  const setActivePhaseId = (phase: string) => { void updateNavigation({ to: '.', search: prev => ({ ...prev, phase, plan: undefined, planTab: undefined }), hash: '', resetScroll: false }); };
  const setActivePlanId = (plan: string) => { void updateNavigation({ to: '.', search: prev => ({ ...prev, phase: activePhaseId, plan, planTab: undefined }), hash: '', resetScroll: false }); };
  const setPlanSubTab = (planTab: string) => { void updateNavigation({ to: '.', search: prev => ({ ...prev, phase: activePhaseId, plan: activePlanId, planTab }), hash: '', resetScroll: false }); };
  // Findings → Plan workflow state (now managed inside ClinicalWorkflowPanel)
  // Pending unbilled procedures for billing tab
  const [unbilledProcedures, setUnbilledProcedures] = useState<any[]>([]);

  // Billing & Logs
  const [invoices, setInvoices] = useState<InvoiceRow[]>([]);
  const [estimates, setEstimates] = useState<InvoiceRow[]>([]);
  const [receipts, setReceipts] = useState<ReceiptRow[]>([]);
  const [expenses, setExpenses] = useState<ExpenseRow[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditRow[]>([]);
  // Inline payment dialog for the patient Billing tab kebab menu.
  const [paymentInvoice, setPaymentInvoice] = useState<InvoiceRow | null>(null);

  // Assets from assets table
  const [assets, setAssets] = useState<AssetRow[]>([]);
  const [assetPreviewFile, setAssetPreviewFile] = useState<PreviewFile | null>(null);
  const [assetPreviewAccess, setAssetPreviewAccess] = useState<{ allowDownload: boolean; mustWatermark: boolean }>({ allowDownload: false, mustWatermark: true });
  const { policy: assetPolicy } = useAssetPolicy();
  const openAssetPreview = (asset: AssetRow) => {
    const access = resolveAssetAccess({ uploaded_by: asset.uploaded_by }, user?.id, assetPolicy, isAdmin);
    setAssetPreviewAccess({
      allowDownload: access.canDownload && (asset.is_downloadable ?? true),
      mustWatermark: access.mustWatermark,
    });
    setAssetPreviewFile({ name: asset.original_name || asset.category, url: asset.file_url, type: asset.file_type, size: 0 });
  };
  
  // Tasks
  const [tasks, setTasks] = useState<{ id: string; title: string; description: string | null; assigned_to: string | null; due_date: string | null; status: string | null; created_at: string; created_by: string }[]>([]);
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskDesc, setNewTaskDesc] = useState('');
  const [newTaskAssignee, setNewTaskAssignee] = useState('');
  const [newTaskDue, setNewTaskDue] = useState('');
  const [showAddTask, setShowAddTask] = useState(false);

  // All files across sections for Assets tab — accepts legacy URLs and private
  // storage paths, both rendered through Signed* components.
  const allFiles = sections.map((s) => ({ section: s, url: resolveMediaUrl(s as any) }))
    .filter((item) => item.url && !item.url.startsWith('blob:'))
    .map(({ section, url }) => ({
      id: section.id,
      url: url!,
      type: section.section_type,
      caption: section.caption,
    }));

  // Delete confirmation
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  const [shareSettingsOpen, setShareSettingsOpen] = useState(false);
  /** Which link the Share settings dialog is managing (companion, phase or plan). */
  const [shareSettingsTarget, setShareSettingsTarget] = useState<{ target: 'patient' | 'phase' | 'plan'; id: string; label?: string }>({ target: 'patient', id: '' });
  const [shareBookingOpen, setShareBookingOpen] = useState(false);
  const [deleteType, setDeleteType] = useState<'phase' | 'plan'>('phase');
  const [deleteTargetId, setDeleteTargetId] = useState<string>('');
  const [deleteTargetName, setDeleteTargetName] = useState('');

  const [settingsEntities, setSettingsEntities] = useState<{id: string;entity_name: string;entity_type: string;}[]>([]);

  useEffect(() => {
    if (!isNew && id) loadPatient(id);
    fetchSettingsEntities();
  }, [id, isNew]);

  useEffect(() => {
    if (roleLoading) return;
    fetchAllProfiles();
  }, [user?.id, isAdmin, roleLoading]);

  // Realtime: ONE consolidated channel for this patient (replaces 4 previous channels).
  // Reduces WebSocket overhead and prevents duplicate event handlers.
  useEffect(() => {
    if (!id || isNew) return;
    // Note: invoices listener removed — useRealtimePatient(id) below already
    // subscribes to `invoices` for this patient and invalidates the react-query
    // cache. Keeping it here too caused a duplicate WebSocket subscription per
    // patient page open.
    const ch = supabase
      .channel(`patient-detail-${id}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'assets', filter: `case_id=eq.${id}` },
        (payload) => { setAssets(prev => [payload.new as AssetRow, ...prev.filter(a => a.id !== (payload.new as any).id)]); })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'plan_sections' },
        (payload) => {
          const sec = payload.new as PlanSection;
          setSections(prev => prev.some(s => s.id === sec.id) ? prev : [...prev, sec]);
        })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'presets' },
        () => {
          // A preset's section titles may have changed — re-resolve overlay for
          // every open plan so renamed tab labels appear without a page reload.
          clearPlanPresetCache();
          setPlans((current) => {
            void resolvePresetFieldsForPlans(current.map((p: any) => ({
              id: p.id, notes: p.notes,
              plan_preset_id: p.plan_preset_id || null,
              case_request_id: p.case_request_id || null,
            }))).then(setPlanPresetFields);
            return current;
          });
        })
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [id, isNew]);

  // Shared cache invalidator (used by sub-components on react-query) — no-op for now, future-proof
  useRealtimePatient(id && !isNew ? id : undefined);

  const fetchSettingsEntities = async () => {
    const { data } = await supabase.from('settings_entities').select('*').eq('is_deleted', false).order('entity_name');
    setSettingsEntities(data || []);
  };

  const fetchAllProfiles = async () => {
    const all = await loadAssignableProfiles(user?.id, isAdmin);
    setAllProfiles(all);
  };

  const loadPatient = async (patientId: string) => {
    setLoading(true);
    const { data: p, error: pErr } = await supabase.from('patients').select('*').eq('id', patientId).maybeSingle();
    if (!p) {
      if (pErr) {
        // Read failed (typically offline). Replay the clinical snapshot if we
        // hold one; money documents are never cached, so those tabs stay empty.
        const snap = await readProjectSnapshot(patientId);
        if (snap) {
          setPatient(snap.patient as any);
          setPatientName(snap.patient?.patient_name || '');
          setPhases(snap.phases as any[]);
          setPlans(snap.plans as any[]);
          setSections(snap.sections as any[]);
          setRemarks(snap.remarks as any[]);
          setTasks(snap.tasks as any[]);
          setOfflineAsOf(snap.savedAt);
          setLoading(false);
          return;
        }
        toast.error('Could not load this project — you appear to be offline.');
        setLoading(false);
        return;
      }
      // Server answered and the project is gone (deleted). Evict the device copy.
      void evictProjectSnapshot(patientId);
      toast.error('Case not found');
      navigate('/');
      return;
    }
    setOfflineAsOf(null);
    // Archived server-side: keep it viewable online, but never leave an offline
    // copy of a project that has been withdrawn from the active set.
    if (p.archived_at) void evictProjectSnapshot(patientId);
    setPatient(p);
    setPatientName(p.patient_name);
    setPatientIdLabel(p.patient_id_label || '');
    recordRecentView({ id: p.id, label: p.patient_name, path: `/patient/${p.id}`, type: 'patient' });
    setDoctorName(p.doctor_name || '');
    setClinicName(p.clinic_name || '');
    setLabName(p.lab_name || '');
    setCompanyName(p.company_name || '');
    setCountry(p.country || '');
    setContactEmail(p.contact_email || '');
    setContactPhone(p.contact_phone || '');
    setPatientAge(p.patient_age?.toString() || '');
    setPatientSex(p.patient_sex || '');
    setPrimaryUserId(p.primary_user_id || '');
    setSecondaryUserId(p.secondary_user_id || '');

    // Round 2: Parallelize ALL independent queries. The clinical bundle
    // (phases, plans, sections, remarks, tasks) comes from the shared fetcher,
    // so the snapshot written below and the sign-in warm-up share one
    // definition. Money documents stay in this screen — they are never cached.
    const [
      bundle,
      { data: invData },
      { data: expData },
      { data: assetData },
      { data: caseReqData },
    ] = await Promise.all([
      fetchProjectClinicalBundle(patientId),
      supabase.from('invoices').select('id, patient_id, items, amount_usd, status, created_at, patient_name, display_id, invoice_number, currency_local, balance_due, exchange_rate, type, parent_invoice_id, share_expires_at').or(projectInvoiceFilter(patientId)).eq('is_deleted', false).order('created_at', { ascending: false }).limit(1000),
      supabase.from('expenses').select('id, invoice_id, patient_id, vendor_name, description, amount, currency, category, is_billable, created_at').eq('patient_id', patientId).eq('is_deleted', false).order('created_at', { ascending: false }),
      supabase.from('assets').select('*').eq('case_id', patientId).eq('is_deleted', false).order('created_at', { ascending: false }),
      supabase.from('case_requests').select('attachments').eq('patient_id', patientId).eq('is_deleted', false),
    ]);
    const phaseData = bundle.phases;
    const taskData = bundle.tasks;
    const planRows = bundle.planRows;
    const fetchedPlanData = bundle.plans;
    const allSections = bundle.sections;
    const fetchedRemarkData = bundle.remarks;

    setPhases(phaseData || []);
    // Estimates live in the same table (type = 'estimate') but are a pre-sale
    // artefact — they must never be counted as invoices or as revenue.
    setInvoices((invData || []).filter(i => i.type !== 'estimate'));
    setEstimates((invData || []).filter(i => i.type === 'estimate'));
    setExpenses((expData || []) as unknown as ExpenseRow[]);
    const invoiceIdsForReceipts = (invData || []).map(inv => inv.id);
    if (invoiceIdsForReceipts.length > 0) {
      const { data: receiptData } = await supabase.from('receipts')
        .select('id, invoice_id, amount, currency_local, payment_date, payment_method, reference_number')
        .eq('is_deleted', false)
        .in('invoice_id', invoiceIdsForReceipts)
        .order('payment_date', { ascending: false });
      const invoiceLabel = new Map((invData || []).map(inv => [inv.id, inv.invoice_number || inv.display_id || 'Invoice']));
      setReceipts(((receiptData || []) as unknown as ReceiptRow[]).map(r => ({ ...r, invoice_number: invoiceLabel.get(r.invoice_id) })));
    } else {
      setReceipts([]);
    }
    setTasks(taskData || []);

    // Merge case request attachments into assets
    const caseReqAssets: AssetRow[] = [];
    (caseReqData || []).forEach((cr: any) => {
      const attachments = cr.attachments || [];
      attachments.forEach((att: any, idx: number) => {
        caseReqAssets.push({
          id: `cr-att-${idx}-${att.name}`,
          file_url: att.url,
          file_type: att.type || 'application/octet-stream',
          category: 'case_request_attachment',
          original_name: att.name,
          is_viewable: true,
          is_downloadable: true,
          created_at: new Date().toISOString(),
        });
      });
    });
    const sectionPlanName = new Map<string, string>();
    planRows.forEach((plan: any) => (plan.plan_sections || []).forEach((section: any) => sectionPlanName.set(section.id, plan.plan_name || 'Plan')));
    const planMediaAssets: AssetRow[] = allSections
      .filter((section: any) => ['image', 'video', 'audio', 'model_analysis', 'cephalometric', 'pdf_doc', 'html_doc', 'file', 'form'].includes(section.section_type))
      .map((section: any) => {
        const url = resolveMediaUrl(section as any);
        if (!url) return null;
        const elementType = section.data_json?.element?.type || section.data_json?._builder?.element_type || '';
        const lower = String(url).split('?')[0].split('#')[0].toLowerCase();
        const type = section.section_type === 'image' ? 'image/jpeg'
          : section.section_type === 'video' ? 'video/mp4'
          : section.section_type === 'audio' ? 'audio/mpeg'
          : section.section_type === 'model_analysis' || elementType === 'pdf_doc' || lower.endsWith('.pdf') ? 'application/pdf'
          : section.section_type === 'cephalometric' || elementType === 'html_doc' || lower.endsWith('.html') || lower.endsWith('.htm') ? 'text/html'
          : 'application/octet-stream';
        return {
          id: `plan-section-${section.id || section.plan_id}-${section.sort_order}`,
          file_url: url,
          file_type: type,
          category: 'Plan Section',
          original_name: section.caption || `${sectionPlanName.get(section.id) || 'Plan'} ${section.section_type}`,
          is_viewable: true,
          is_downloadable: true,
          created_at: section.created_at || new Date().toISOString(),
        } as AssetRow;
      })
      .filter(Boolean) as AssetRow[];
    const normalizedAssetData = (assetData || []).map((asset: any) => ({
      ...asset,
      file_type: inferAssetFileType(asset.file_type, asset.file_url, asset.original_name, asset.category),
    }));
    const mergedAssets = [...normalizedAssetData, ...caseReqAssets, ...planMediaAssets].filter((asset, index, collection) =>
      collection.findIndex(candidate => candidate.file_url === asset.file_url || candidate.id === asset.id) === index,
    );
    setAssets(mergedAssets);

    setPlans(fetchedPlanData);
    setSections(allSections);
    setRemarks(fetchedRemarkData);
    setLoading(false);

    // Offline snapshot: clinical shape only — patient, phases, plans, sections,
    // remarks, tasks. Invoices, estimates, expenses and receipts are money
    // documents and are deliberately excluded from the allow-list.
    if (!p.archived_at) {
      void writeProjectSnapshot(patientId, {
        patient: p,
        phases: phaseData || [],
        plans: fetchedPlanData,
        sections: allSections,
        remarks: fetchedRemarkData,
        tasks: taskData || [],
      });
    }

    // Resolve renamed preset section titles in the background so legacy plans
    // (created before builder metadata existed) still render with the current
    // preset's tab labels.
    void resolvePresetFieldsForPlans(fetchedPlanData.map((p: any) => ({ id: p.id, notes: p.notes, plan_preset_id: p.plan_preset_id || null, case_request_id: p.case_request_id || null }))).then(setPlanPresetFields);

    // Background enrichments: never block first usable paint
    void (async () => {
      if (fetchedRemarkData.length > 0) {
        const userIds = [...new Set(fetchedRemarkData.map((r) => r.user_id))];
        const { data: profileData } = await supabase.from('profiles_public').select('user_id, display_name').in('user_id', userIds);
        const profileMap: Record<string, string> = {};
        profileData?.forEach((p) => { if (p.user_id) profileMap[p.user_id] = p.display_name || 'Unknown'; });
        setProfiles(profileMap);
        setRemarks(fetchedRemarkData.map((r) => ({ ...r, display_name: profileMap[r.user_id] || 'Unknown' })));
      }

      const phaseIds2 = (phaseData || []).map((ph: any) => ph.id);
      const localPlanIds = fetchedPlanData.map((pl: any) => pl.id);
      const allTargetIds = [patientId, ...phaseIds2, ...localPlanIds];

      if (isAdmin) {
        const { data: logData } = await supabase.from('audit_logs')
          .select('id, action, target_name, user_name, details, created_at')
          .in('target_id', allTargetIds)
          .order('created_at', { ascending: false }).limit(100);
        setAuditLogs(logData || []);
        return;
      }

      const timelineItems: AuditRow[] = [];
      const [commsRes, caseHistoryRes] = await Promise.all([
        patientId ? supabase.from('communications').select('id, message, sender_name, created_at').eq('case_id', patientId).order('created_at', { ascending: false }).limit(50) : Promise.resolve({ data: null }),
        supabase.from('case_requests').select('history').eq('patient_id', patientId).eq('is_deleted', false),
      ]);

      (commsRes.data || []).forEach((c: any) => {
        timelineItems.push({
          id: c.id, action: 'Message', target_name: 'Communication',
          user_name: c.sender_name || 'Unknown', details: c.message?.substring(0, 80) || '', created_at: c.created_at,
        });
      });

      fetchedRemarkData.forEach((r: any) => {
        timelineItems.push({
          id: r.id, action: 'Remark', target_name: 'Plan Note',
          user_name: r.display_name || 'Unknown', details: r.remark_text?.substring(0, 80) || '', created_at: r.created_at,
        });
      });

      (caseHistoryRes.data || []).forEach((cr: any) => {
        ((cr.history || []) as any[]).forEach((h: any) => {
          timelineItems.push({
            id: h.id || crypto.randomUUID(), action: h.action || 'Update', target_name: 'Case Request',
            user_name: h.user_name || 'Unknown', details: '', created_at: h.created_at,
          });
        });
      });

      timelineItems.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
      setAuditLogs(timelineItems.slice(0, 100));
    })();
  };

  const savePatient = async () => {
    if (!user || !patientName.trim()) return;
    setSaving(true);
    try {
      const payload: any = {
        patient_name: patientName,
        patient_id_label: patientIdLabel || null,
        doctor_name: doctorName || null,
        clinic_name: clinicName || null,
        lab_name: labName || null,
        company_name: companyName || null,
        country: country || null,
        contact_email: contactEmail || null,
        contact_phone: contactPhone || null,
        patient_age: patientAge ? parseInt(patientAge) : null,
        patient_sex: patientSex || null,
        primary_user_id: primaryUserId || null,
        secondary_user_id: secondaryUserId || null
      };

      if (isNew) {
        if (!isAdmin) { toast.error('Only admin can create cases'); setSaving(false); return; }
        const { data, error } = await createPatient({ ...payload, user_id: user.id });
        if (error) throw error;
        await insertPhaseSilent({ patient_id: data.id, phase_name: 'Initial Treatment', phase_order: 0 });
        await logAction({ action: 'Create Patient', target_type: 'patient', target_id: data.id, target_name: patientName, user_id: user.id, user_name: user.email || '', details: 'New case created' });
        toast.success('Case created!');
        navigate(`/patient/${data.id}`);
      } else if (patient) {
        const { error } = await updatePatient(patient.id, payload);
        if (error) throw error;
        await logAction({ action: 'Update Patient', target_type: 'patient', target_id: patient.id, target_name: patientName, user_id: user.id, user_name: user.email || '', details: 'Case info updated' });
        toast.success('Case updated!');
        setEditCaseOpen(false);
      }
    } catch (err: any) {toast.error(err.message || 'Failed to save');}
    setSaving(false);
  };

  const addPhase = async () => {
    if (!patient || !user) return;
    const { data, error } = await insertPhase({ patient_id: patient.id, phase_name: `Phase ${phases.length + 1}`, phase_order: phases.length });
    if (!error && data) {
      setPhases((prev) => [...prev, data]);setActivePhaseId(data.id);toast.success('Phase added!');
      await logAction({ action: 'Add Phase', target_type: 'phase', target_id: data.id, target_name: data.phase_name, user_id: user.id, user_name: user.email || '', details: `Phase added to ${patientName}` });
    }
  };

  const updatePhaseName = async (phaseId: string) => {
    if (!editPhaseName.trim()) return;
    const { error } = await svcUpdatePhaseName(phaseId, editPhaseName);
    if (!error) {setPhases((prev) => prev.map((ph) => ph.id === phaseId ? { ...ph, phase_name: editPhaseName } : ph));setEditingPhase(null);}
  };

  const confirmDeletePhase = (phaseId: string, phaseName: string) => {
    setDeleteType('phase');setDeleteTargetId(phaseId);setDeleteTargetName(phaseName);setDeleteDialogOpen(true);
  };

  const confirmDeletePlan = (planId: string, planName: string, e: React.MouseEvent) => {
    e.stopPropagation();setDeleteType('plan');setDeleteTargetId(planId);setDeleteTargetName(planName);setDeleteDialogOpen(true);
  };

  const handleConfirmDelete = async () => {
    if (deleteType === 'phase') {
      const { error } = await deletePhase(deleteTargetId);
      if (!error) {setPhases((prev) => prev.filter((ph) => ph.id !== deleteTargetId));setPlans((prev) => prev.filter((pl) => pl.phase_id !== deleteTargetId));toast.success('Phase deleted');}
    } else {
      const { error } = await deleteTreatmentPlanRow(deleteTargetId);
      if (!error) {setPlans((prev) => prev.filter((pl) => pl.id !== deleteTargetId));toast.success('Plan deleted');}
    }
    setDeleteDialogOpen(false);
  };

  const copyShareLink = (shareToken: string, type: 'plan' | 'journey' | 'phase') => {
    const path = type === 'journey' ? 'journey' : type === 'phase' ? 'phase' : 'report';
    navigator.clipboard.writeText(`${SHARE_BASE_URL}/${path}/${shareToken}`);
    toast.success('Share link copied!');
  };

  /** Staff clean-up for unsolicited remarks left through a share link. */
  const deleteGuestRemark = async (remarkId: string) => {
    const { error, chatCopiesRemoved } = await deletePlanRemark(remarkId, {
      user_id: user?.id || '',
      user_name: (user?.id ? profiles[user.id] : '') || user?.email || 'Unknown',
    });
    if (error) { toast.error(error.message); return; }
    setRemarks((prev) => prev.filter((r) => r.id !== remarkId));
    toast.success(chatCopiesRemoved > 0 ? 'Guest remark deleted, including its chat copy' : 'Guest remark deleted');
  };

  const addRemark = async (planId: string) => {
    const text = newRemarkText[planId]?.trim();
    if (!text || !user) return;
    const displayName = profiles[user.id] || user.email || 'You';
    const plan = plans.find((p) => p.id === planId);
    const phase = plan ? phases.find((ph) => ph.id === plan.phase_id) : null;
    const { data, error } = await addPlanRemark({
      planId,
      userId: user.id,
      userName: displayName,
      text,
      context: patient
        ? {
            patientId: patient.id,
            patientName: patient.patient_name,
            planName: plan?.plan_name || '',
            phaseName: phase?.phase_name ?? null,
          }
        : undefined,
    });
    if (error || !data) { toast.error(error?.message || 'Failed to add remark'); return; }
    setRemarks((prev) => [{ ...data, display_name: displayName }, ...prev]);
    setNewRemarkText((prev) => ({ ...prev, [planId]: '' }));
  };

  // Preserve explicit phase links while opening unlinked projects latest-first.
  useEffect(() => {
    if (hashPhaseId && phases.some(p => p.id === hashPhaseId)) setActiveTab('workbench');
  }, [hashPhaseId, phases]);
  useEffect(() => {
    // Reveal the selected tab horizontally without moving the whole page.
    for (const tabId of [`phase-${activePhaseId}`, `plan-tab-${activePlanId}`]) {
      const tab = document.getElementById(tabId);
      const track = tab?.parentElement?.parentElement;
      if (!tab || !track) continue;
      const bounds = tab.getBoundingClientRect();
      const viewport = track.getBoundingClientRect();
      if (bounds.left < viewport.left) track.scrollLeft += bounds.left - viewport.left;
      else if (bounds.right > viewport.right) track.scrollLeft += bounds.right - viewport.right;
    }
  }, [activePhaseId, activePlanId]);
  const activePhase = phases.find(ph => ph.id === activePhaseId);
  const visibleActivePhasePlans = visiblePlans.filter(pl => pl.phase_id === activePhaseId);

  const doctorEntitiesAll = settingsEntities.filter((e) => e.entity_type === 'doctor');
  const clinicEntitiesAll = settingsEntities.filter((e) => e.entity_type === 'clinic');
  const labEntitiesAll = settingsEntities.filter((e) => e.entity_type === 'lab');
  const companyEntities = settingsEntities.filter((e) => e.entity_type === 'company');

  // For admin: show all settings_entities; for non-admin: show from assignments
  const doctorEntities = isAdmin ? doctorEntitiesAll : scopeFilterEntities(settingsEntities, 'doctor');
  const clinicEntities = isAdmin ? clinicEntitiesAll : scopeFilterEntities(settingsEntities, 'clinic');
  const labEntities = isAdmin ? labEntitiesAll : scopeFilterEntities(settingsEntities, 'lab');

  const renderFeasibilityCard = (data: any, caption: string | null) => {
    if (!data) return null;
    return <FeasibilityCard data={data} caption={caption} />;

  };

  const renderEntitySelect = (label: string, value: string, onChange: (v: string) => void, entities: {entity_name: string;}[], placeholder: string) =>
  <div className="space-y-1">
      <Label className="text-xs">{label}</Label>
      <SearchableSelect
        value={value || '__none__'}
        onValueChange={(v) => onChange(v === '__none__' ? '' : v)}
        options={[
          { value: "__none__", label: "None" },
          ...entities.map((e) => ({ value: e.entity_name, label: String(e.entity_name) })),
        ]}
        className="h-9"
      />
    </div>;


  const renderUserSelect = (label: string, value: string, onChange: (v: string) => void) =>
  <div className="space-y-1">
      <Label className="text-xs">{label}</Label>
      <SearchableSelect
        value={value || '__none__'}
        onValueChange={(v) => onChange(v === '__none__' ? '' : v)}
        options={[
          { value: "__none__", label: "None" },
          ...allProfiles.map((p) => ({ value: p.user_id, label: String("formatAssigneeLabel(p)") })),
        ]}
        placeholder="Select user..."
        className="h-9"
      />
    </div>;

  // One list drives both the header pill and the Billing tab: clients never see drafts.
  const visibleInvoices = invoices.filter(inv => (isAdmin || inv.status !== 'draft') && canViewInvoice(role));
  const unpaidBase = visibleInvoices.reduce((s, i) => {
    if (['paid', 'void', 'cancelled'].includes(i.status)) return s;
    return s + convertToBase(projectInvoiceAmounts(i, id || '').balance, Number(i.exchange_rate ?? 1) || 1);
  }, 0);

  if (loading) return (
    <div className="min-h-screen bg-background">
      <header className="border-b border-border/50 bg-card shadow-xs sticky top-0 z-10">
        <div className="container mx-auto flex items-center h-14 px-4 gap-3">
          <div className="h-8 w-8 rounded bg-muted animate-pulse" />
          <div className="h-4 w-32 rounded bg-muted animate-pulse" />
        </div>
      </header>
      <main className="container mx-auto px-4 py-6 max-w-6xl space-y-4">
        <div className="h-10 w-full rounded bg-muted animate-pulse" />
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="h-48 rounded bg-muted animate-pulse" />
          <div className="h-48 rounded bg-muted animate-pulse" />
        </div>
      </main>
    </div>
  );

  // New patient form - admin only
  if (isNew) {
    if (!isAdmin) {navigate('/');return null;}
    return (
      <div className="min-h-screen bg-background">
        <header className="border-b border-border/50 bg-card shadow-xs sticky top-0 z-10">
          <div className="container mx-auto flex items-center h-14 px-4 gap-3">
            <BackButton fallback="/" />
            <SnaponLogo size={24} />
            <span className="font-semibold text-sm">New Project</span>
          </div>
        </header>
        <main className="container mx-auto px-4 py-6 max-w-3xl">
          <Card>
            <CardHeader>
              <CardTitle>Project Information</CardTitle>
              <CardDescription>Add the details for a new project</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-2"><Label>Project Name *</Label><Input value={patientName} onChange={(e) => setPatientName(e.target.value)} placeholder="John Doe" /></div>
                <div className="space-y-2"><Label>Project ID / Label</Label><Input value={patientIdLabel} onChange={(e) => setPatientIdLabel(e.target.value)} placeholder="PAT-001" /></div>
                <div className="space-y-2"><Label>Age</Label><Input type="number" value={patientAge} onChange={(e) => setPatientAge(e.target.value)} placeholder="25" /></div>
                <div className="space-y-2"><Label>Sex</Label><Select value={patientSex} onValueChange={setPatientSex}><SelectTrigger><SelectValue placeholder="Select..." /></SelectTrigger><SelectContent><SelectItem value="M">Male</SelectItem><SelectItem value="F">Female</SelectItem><SelectItem value="Other">Other</SelectItem></SelectContent></Select></div>
                {renderEntitySelect('Doctor', doctorName, setDoctorName, doctorEntities, 'Select doctor...')}
                {renderEntitySelect('Clinic', clinicName, setClinicName, clinicEntities, 'Select clinic...')}
                {renderEntitySelect('Lab', labName, setLabName, labEntities, 'Select lab...')}
                {renderEntitySelect('Company', companyName, setCompanyName, companyEntities, 'Select company...')}
                <div className="space-y-2"><Label>Country / Location</Label><Input value={country} onChange={(e) => setCountry(e.target.value)} placeholder="India" /></div>
                <div className="space-y-2"><Label>Contact Email</Label><Input type="email" value={contactEmail} onChange={(e) => setContactEmail(e.target.value)} placeholder="contact@email.com" /></div>
                <div className="space-y-2"><Label>Contact Phone</Label><Input value={contactPhone} onChange={(e) => setContactPhone(e.target.value)} placeholder="With country code, e.g. +254 712 345 678" /></div>
              </div>
              {isAdmin && allProfiles.length > 0 &&
              <div className="pt-3 border-t border-border/50 space-y-3">
                  <div className="flex items-center gap-2 text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                    <Users className="w-3 h-3" /> User Assignment
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {renderUserSelect('Primary User', primaryUserId, setPrimaryUserId)}
                    {renderUserSelect('Secondary User', secondaryUserId, setSecondaryUserId)}
                  </div>
                </div>
              }
              <div className="flex gap-2">
                <Button variant="outline" onClick={() => navigate('/')}>Cancel</Button>
                <Button onClick={savePatient} disabled={saving || !patientName.trim()} className="dental-gradient">
                  <Save className="w-4 h-4 mr-1" /> Create Case
                </Button>
              </div>
            </CardContent>
          </Card>
        </main>
      </div>);

  }

  // ==================== EXISTING PATIENT DETAIL - 4-TAB HUB ====================
  return (
    <div className="min-h-screen bg-background">
      {offlineAsOf && (
        <div className="container mx-auto px-4 pt-3">
          <AsOfStamp
            asOf={offlineAsOf}
            note="Billing, assets and history are not stored on this device and stay empty until you reconnect."
          />
        </div>
      )}
      {/* Header */}
      <header className="border-b border-border/50 bg-card shadow-xs sticky top-0 z-10">
        <div className="container mx-auto flex flex-col md:flex-row md:items-center md:justify-between md:h-14 px-4 py-2 md:py-0 gap-2">
          <div className="items-center justify-start flex flex-row gap-[12px] shadow-none text-lg min-w-0">
            <BackButton fallback="/" />
            <SnaponLogo size={24} showText={false} />
            {patient?.id && (
              <div className="relative group shrink-0">
                <EntityAvatar key={thumbRefreshTick} patientId={patient.id} name={patientName} size={32} shape="circle" />
                {(isAdmin || isCoordinator) && (
                  <button
                    type="button"
                    onClick={() => setThumbPickerOpen(true)}
                    className="absolute inset-0 flex items-center justify-center rounded-full bg-black/40 opacity-0 group-hover:opacity-100 transition"
                    title="Change thumbnail"
                  >
                    <ImagePlus className="w-4 h-4 text-white" />
                  </button>
                )}
              </div>
            )}
            <span className="font-semibold shadow-none text-xl truncate">{patientName}</span>
            {patientIdLabel && <Badge variant="secondary" className="text-xs shrink-0">{patientIdLabel}</Badge>}
            {patientAge && <span className="text-xs text-muted-foreground shrink-0">{patientAge}y {patientSex}</span>}
            <OwnerChips clinicName={clinicName} doctorName={doctorName} className="ml-1 shrink-0" />
            {patient?.id && <EntityRail patientId={patient.id} />}
          </div>
          {/* Desktop: 2 primary + Share dropdown. Mobile: swipeable chip rail. */}
          <div className="hidden md:flex items-center gap-2 shrink-0">
            <Button variant="outline" size="sm" onClick={() => navigate(`/case/${id}`)} title="Open Project Timeline">
              <Activity className="w-3 h-3 mr-1" /> CaseGraph
            </Button>
            <Button variant="outline" size="sm" onClick={() => navigate(`/network/${id}`)} title="Open Connections Map">
              <NetworkIcon className="w-3 h-3 mr-1" /> Network
            </Button>
            {patient?.share_token && canManageShareLinks && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="sm">
                    <Share2 className="w-3 h-3 mr-1" /> Share <ChevronDown className="w-3 h-3 ml-1" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onClick={() => copyShareLink(patient.share_token!, 'journey')}>
                    <Share2 className="w-3 h-3 mr-2" /> Copy care steps link
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => navigate(getInAppShareUrl('journey', patient.share_token!))}>
                    <ExternalLink className="w-3 h-3 mr-2" /> View care steps
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => {
                    const url = getPublicUrl(`/p/${patient.share_token}`);
                    navigator.clipboard.writeText(url);
                    toast.success('Patient link copied');
                  }}>
                    <Share2 className="w-3 h-3 mr-2" /> Copy Companion link (aligners)
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={() => setShareBookingOpen(true)} disabled={!user?.id}>
                    <Calendar className="w-3 h-3 mr-2" /> Share booking link (appointments)
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => { setShareSettingsTarget({ target: 'patient', id: id! }); setShareSettingsOpen(true); }}>
                    <ShieldCheck className="w-3 h-3 mr-2" /> Sharing &amp; links
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
            {!patient?.share_token && canManageShareLinks && (
              <Button variant="outline" size="sm" title="No sharing link yet — create one" onClick={() => { setShareSettingsTarget({ target: 'patient', id: id! }); setShareSettingsOpen(true); }}>
                <Share2 className="w-3 h-3 mr-1" /> Share
              </Button>
            )}
            {canSubmitCaseHere && (
              <Button size="sm" title="Submit a new case request for this project" onClick={() => navigate(`/case-submission?project=${id}`)}>
                <ImagePlus className="w-3 h-3 mr-1" /> New case request
              </Button>
            )}
            <Button variant="outline" size="sm" title="Show printable Snap QR sticker for this project" onClick={() => setQrOpen(true)}>
              <QrCode className="w-3 h-3 mr-1" /> Snap QR
            </Button>
            {patient && (isAdmin || canPerm('clinical', 'edit')) && (
              <Button variant="outline" size="sm" title="Give the patient their own portal login" onClick={() => setLoginOpen(true)}>
                <KeyRound className="w-3 h-3 mr-1" /> Patient login
              </Button>
            )}
            {patient && loginOpen && (
              <PatientLoginDialog open={loginOpen} onOpenChange={setLoginOpen} patientId={patient.id} patientName={patient.patient_name} defaultEmail={(patient as any).contact_email} />
            )}
          </div>
          {/* Mobile chip rail */}
          <div className="md:hidden relative -mx-4 px-4">
            <div className="flex items-center gap-2 overflow-x-auto snap-x snap-mandatory pb-1 scrollbar-none">
              <Button variant="outline" size="sm" className="snap-start shrink-0 h-8" onClick={() => navigate(`/case/${id}`)}>
                <Activity className="w-3 h-3 mr-1" /> Graph
              </Button>
              <Button variant="outline" size="sm" className="snap-start shrink-0 h-8" onClick={() => navigate(`/network/${id}`)}>
                <NetworkIcon className="w-3 h-3 mr-1" /> Network
              </Button>
              {patient?.share_token && canManageShareLinks && <>
                <Button variant="outline" size="sm" className="snap-start shrink-0 h-8" onClick={() => copyShareLink(patient.share_token!, 'journey')}>
                  <Share2 className="w-3 h-3 mr-1" /> Care steps
                </Button>
                <Button variant="outline" size="sm" className="snap-start shrink-0 h-8" onClick={() => navigate(getInAppShareUrl('journey', patient.share_token!))}>
                  <ExternalLink className="w-3 h-3 mr-1" /> View
                </Button>
                <Button variant="outline" size="sm" className="snap-start shrink-0 h-8" onClick={() => {
                  const url = getPublicUrl(`/p/${patient.share_token}`);
                  navigator.clipboard.writeText(url);
                  toast.success('Patient link copied');
                }}>
                  <Share2 className="w-3 h-3 mr-1" /> Companion
                </Button>
              </>}
              {!patient?.share_token && canManageShareLinks && (
                <Button variant="outline" size="sm" className="snap-start shrink-0 h-8" onClick={() => { setShareSettingsTarget({ target: 'patient', id: id! }); setShareSettingsOpen(true); }}>
                  <Share2 className="w-3 h-3 mr-1" /> Share
                </Button>
              )}
              {canSubmitCaseHere && (
                <Button size="sm" className="snap-start shrink-0 h-8" onClick={() => navigate(`/case-submission?project=${id}`)}>
                  <ImagePlus className="w-3 h-3 mr-1" /> New request
                </Button>
              )}
              <Button variant="outline" size="sm" className="snap-start shrink-0 h-8" onClick={() => setQrOpen(true)}>
                <QrCode className="w-3 h-3 mr-1" /> Snap QR
              </Button>
            </div>
            <div className="pointer-events-none absolute right-0 top-0 bottom-1 w-8 bg-gradient-to-l from-card to-transparent" />
          </div>
        </div>
      </header>

      <main className="container mx-auto px-4 xl:px-8 py-6 max-w-screen-2xl">
        {/* 4-Tab Hub */}
        {/* Quick Links Row */}
        <div className="flex items-center gap-2 mb-4 overflow-x-auto pb-1">
          <Badge variant="outline" className="cursor-pointer hover:bg-accent gap-1 shrink-0 py-1.5" onClick={() => setActiveTab('billing')}>
            <Receipt className="w-3 h-3" /> {visibleInvoices.length} Invoice{visibleInvoices.length !== 1 ? 's' : ''}
            {unpaidBase > 0 &&
            <span className="text-destructive ml-1">{formatBase(unpaidBase)}</span>
            }
          </Badge>
          <Badge variant="outline" className="cursor-pointer hover:bg-accent gap-1 shrink-0 py-1.5" onClick={() => setActiveTab('assets')}>
            <Paperclip className="w-3 h-3" /> {assets.length + allFiles.length} Files
          </Badge>
          <Badge variant="outline" className="cursor-pointer hover:bg-accent gap-1 shrink-0 py-1.5" onClick={() => setActiveTab('lifecycle')}>
            <Clock className="w-3 h-3" /> {auditLogs.length} Events
          </Badge>
          {remarks.length > 0 &&
          <Badge variant="outline" className="gap-1 shrink-0 py-1.5">
              <MessageSquare className="w-3 h-3" /> Last remark {formatDistanceToNow(new Date(remarks[0].created_at), { addSuffix: true })}
            </Badge>
          }
          {patient?.share_token &&
                <Badge variant="outline" className="cursor-pointer hover:bg-accent gap-1 shrink-0 py-1.5" onClick={() => navigate(getInAppShareUrl('journey', patient.share_token!))}>
              <ExternalLink className="w-3 h-3" /> Share Report
            </Badge>
          }
        </div>

        <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
          <div className="overflow-x-auto mb-6 sticky top-14 z-[9] bg-background pb-2 pt-2 -mt-2" style={{ scrollSnapType: 'x mandatory' }}>
            <TabsList className="inline-flex w-auto min-w-full md:w-auto">
              {(isAdmin || isCoordinator || isExternalClient) && (
                <TabsTrigger value="workbench" aria-label="Workbench" title="Overview" className="gap-1.5 text-xs sm:text-sm scroll-snap-align-start">
                  <FileText className="w-3.5 h-3.5 sm:w-4 sm:h-4" /> <span className="hidden min-[420px]:inline">Overview</span>
                </TabsTrigger>
              )}
              {(isAdmin || isDoctor || isCoordinator || isPatient) && (
                <TabsTrigger value="procedures" aria-label="Clinical" title="Clinical" className="gap-1.5 text-xs sm:text-sm">
                  <Syringe className="w-3.5 h-3.5 sm:w-4 sm:h-4" /> <span className="hidden min-[420px]:inline">Clinical</span>
                </TabsTrigger>
              )}
              {(isAdmin || isDoctor || isCoordinator || isDesigner || isExternalClient || isPatient) && (
                <TabsTrigger value="assets" aria-label="Assets" title="Files" className="gap-1.5 text-xs sm:text-sm">
                  <ImageIcon className="w-3.5 h-3.5 sm:w-4 sm:h-4" /> <span className="hidden min-[420px]:inline">Files</span>
                </TabsTrigger>
              )}
              {(isAdmin || isDoctor || isReceptionist || isCoordinator || isAccounts || isPatient || isExternalClient) && (
                <TabsTrigger value="billing" aria-label="Billing" title="Billing" className="gap-1.5 text-xs sm:text-sm">
                  <CreditCard className="w-3.5 h-3.5 sm:w-4 sm:h-4" /> <span className="hidden min-[420px]:inline">Billing</span>
                </TabsTrigger>
              )}
              {(isAdmin || isDoctor || isCoordinator || isPatient || isExternalClient) && (
                <TabsTrigger value="aligners" aria-label="Aligners" title="Aligners" className="gap-1.5 text-xs sm:text-sm">
                  <Activity className="w-3.5 h-3.5 sm:w-4 sm:h-4" /> <span className="hidden min-[420px]:inline">Aligners</span>
                </TabsTrigger>
              )}
              {/* Secondary tabs collapsed into a "More" dropdown to reduce visual clutter */}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="ghost"
                    size="sm"
                    className={`gap-1.5 text-xs sm:text-sm h-9 px-3 ${['medical','dental','communication','tasks','production','lifecycle','appointments'].includes(activeTab) ? 'bg-background shadow-xs' : ''}`}
                  >
                    More <ChevronDown className="w-3.5 h-3.5" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-48">
                  {(isAdmin || isDoctor) && (
                    <DropdownMenuItem onSelect={() => setActiveTab('medical')}>
                      <HeartPulse className="w-4 h-4 mr-2" /> Medical
                    </DropdownMenuItem>
                  )}
                  {(isAdmin || isDoctor) && (
                    <DropdownMenuItem onSelect={() => setActiveTab('dental')}>
                      <Stethoscope className="w-4 h-4 mr-2" /> Dental
                    </DropdownMenuItem>
                  )}
                  {(isAdmin || isCoordinator || isExternalClient) && (
                    <DropdownMenuItem onSelect={() => setActiveTab('communication')}>
                      <MessageSquare className="w-4 h-4 mr-2" /> Chat
                    </DropdownMenuItem>
                  )}
                  {(isAdmin || isDoctor || isCoordinator || isExternalClient) && (
                    <DropdownMenuItem onSelect={() => setActiveTab('tasks')}>
                      <Briefcase className="w-4 h-4 mr-2" /> Tasks
                    </DropdownMenuItem>
                  )}
                  {(isAdmin || isCoordinator || isProduction || isDesigner || isDispatch) && (
                    <DropdownMenuItem onSelect={() => setActiveTab('production')}>
                      <Factory className="w-4 h-4 mr-2" /> Production
                    </DropdownMenuItem>
                  )}
                  {(isAdmin || isDoctor || isCoordinator || isExternalClient) && (
                    <DropdownMenuItem onSelect={() => setActiveTab('lifecycle')}>
                      <Activity className="w-4 h-4 mr-2" /> Progress
                    </DropdownMenuItem>
                  )}
                  {(isDoctor || isAdmin) && (
                    <DropdownMenuItem onSelect={() => setActiveTab('appointments')}>
                      <CalendarDays className="w-4 h-4 mr-2" /> Appointments
                    </DropdownMenuItem>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            </TabsList>
          </div>

          {/* ===== TAB 1: TREATMENT WORKBENCH ===== */}
          <TabsContent value="workbench" className="space-y-6">
            {id && <CasePulse patientId={id} />}
            {/* Edit Case Info (collapsible) */}
            {isAdmin &&
            <Collapsible open={editCaseOpen} onOpenChange={setEditCaseOpen}>
                <CollapsibleTrigger asChild>
                  <Button variant="ghost" size="sm" className="text-muted-foreground"><Edit className="w-3 h-3 mr-1" /> Edit Case Info</Button>
                </CollapsibleTrigger>
                <CollapsibleContent className="mt-2">
                  <Card>
                    <CardContent className="pt-4 space-y-3">
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                        <div className="space-y-1"><Label className="text-xs">Name</Label><Input value={patientName} onChange={(e) => setPatientName(e.target.value)} /></div>
                        <div className="space-y-1"><Label className="text-xs">ID</Label><Input value={patientIdLabel} onChange={(e) => setPatientIdLabel(e.target.value)} /></div>
                        <div className="space-y-1"><Label className="text-xs">Age</Label><Input type="number" value={patientAge} onChange={(e) => setPatientAge(e.target.value)} /></div>
                        <div className="space-y-1"><Label className="text-xs">Sex</Label>
                          <Select value={patientSex} onValueChange={setPatientSex}><SelectTrigger className="h-9"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="M">Male</SelectItem><SelectItem value="F">Female</SelectItem><SelectItem value="Other">Other</SelectItem></SelectContent></Select>
                        </div>
                        {renderEntitySelect('Doctor', doctorName, setDoctorName, doctorEntities, 'Select...')}
                        {renderEntitySelect('Clinic', clinicName, setClinicName, clinicEntities, 'Select...')}
                        {renderEntitySelect('Lab', labName, setLabName, labEntities, 'Select...')}
                        {renderEntitySelect('Company', companyName, setCompanyName, companyEntities, 'Select...')}
                        <div className="space-y-1"><Label className="text-xs">Location</Label><Input value={country} onChange={(e) => setCountry(e.target.value)} /></div>
                        <div className="space-y-1"><Label className="text-xs">Email</Label><Input value={contactEmail} onChange={(e) => setContactEmail(e.target.value)} /></div>
                        <div className="space-y-1"><Label className="text-xs">Phone</Label><Input value={contactPhone} onChange={(e) => setContactPhone(e.target.value)} /></div>
                      </div>
                      {allProfiles.length > 0 &&
                    <div className="pt-3 border-t border-border/50 space-y-3">
                          <div className="flex items-center gap-2 text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                            <Users className="w-3 h-3" /> User Assignment
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            {renderUserSelect('Primary User', primaryUserId, setPrimaryUserId)}
                            {renderUserSelect('Secondary User', secondaryUserId, setSecondaryUserId)}
                          </div>
                        </div>
                    }
                      <div className="flex gap-2">
                        <Button size="sm" onClick={savePatient} disabled={saving}><Save className="w-3 h-3 mr-1" /> Save</Button>
                        <Button size="sm" variant="outline" onClick={() => { if (id) loadPatient(id); setEditCaseOpen(false); }}>Discard</Button>
                      </div>
                    </CardContent>
                  </Card>
                </CollapsibleContent>
              </Collapsible>
            }

            {/* Phase Tabs → Plan Tabs → Sub-tabs */}
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-bold text-lg text-primary">Treatment Phases</h2>
              {isAdmin && <Button size="sm" variant="outline" onClick={addPhase}><Plus className="w-3 h-3 mr-1" /> Add Phase</Button>}
            </div>

            {phases.length === 0 ?
            <Card className="p-8 text-center"><p className="text-muted-foreground">No phases yet. Add a phase to start.</p></Card> :

            <>
                <Tabs value={activePhaseId} onValueChange={setActivePhaseId} className="min-w-0">
                <div className="mb-3 min-w-0 overflow-x-auto rounded-lg border bg-muted/30 p-1">
                <TabsList aria-label="Treatment phases" className="h-auto w-max justify-start gap-1 bg-transparent p-0">
                  {phases.map((phase, i) =>
                <TabsTrigger key={phase.id} id={`phase-${phase.id}`} value={phase.id}
                  className="shrink-0 gap-2 border border-transparent px-3 py-2 text-xs data-[state=active]:border-primary data-[state=active]:bg-primary data-[state=active]:text-primary-foreground">
                      <span className="w-5 h-5 rounded-full bg-primary-foreground/20 flex items-center justify-center text-[10px] font-bold">{i + 1}</span>
                      {phase.phase_name}
                      <span className="shrink-0 text-[10px] font-normal">{formatDate(phase.created_at)}</span>
                      {phase.id === latestPhaseId && <span className="shrink-0 rounded border border-current/30 px-1 text-[9px]">Latest</span>}
                    </TabsTrigger>
                )}
                </TabsList></div>

                {activePhase &&
              <TabsContent value={activePhase.id} className="mt-0 min-w-0 space-y-3">
                    <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-card px-3 py-2">
                    {/* Phase actions */}
                    {/* Who this phase is currently with, and hand-over */}
                    {patient && (
                      <DelegationBar
                        entityType="phase"
                        entityId={activePhase.id}
                        patientId={patient.id}
                        subject={`${patientName} — ${activePhase.phase_name}`}
                      />
                    )}
                    {/* Phase share link - visible to all users */}
                    {activePhase.share_token && canManageShareLinks &&
                <Button variant="outline" size="sm" className="h-7 text-xs" onClick={() => copyShareLink(activePhase.share_token!, 'phase')}>
                          <Share2 className="w-3 h-3 mr-1" /> Share phase
                        </Button>
                }
                    {(isAdmin || (activePhase.share_token && canManageShareLinks)) && (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild><Button variant="outline" size="icon" className="h-8 w-8 sm:ml-auto" aria-label="Phase actions"><MoreVertical className="h-4 w-4" /></Button></DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          {activePhase.share_token && canManageShareLinks && <DropdownMenuItem onSelect={() => { setShareSettingsTarget({ target: 'phase', id: activePhase.id, label: activePhase.phase_name }); setShareSettingsOpen(true); }}><SettingsIcon className="mr-2 h-4 w-4" />Link settings</DropdownMenuItem>}
                          {isAdmin && <DropdownMenuItem onSelect={() => { setEditingPhase(activePhase.id); setEditPhaseName(activePhase.phase_name); }}><Edit className="mr-2 h-4 w-4" />Rename phase</DropdownMenuItem>}
                          {isAdmin && phases.length > 1 && <><DropdownMenuSeparator /><DropdownMenuItem className="text-destructive" onSelect={() => confirmDeletePhase(activePhase.id, activePhase.phase_name)}><Trash2 className="mr-2 h-4 w-4" />Delete Phase</DropdownMenuItem></>}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    )}
                    </div>
                    {isAdmin && editingPhase === activePhase.id && <div className="flex items-center gap-2">
                      <Input aria-label="Phase name" value={editPhaseName} onChange={e => setEditPhaseName(e.target.value)} className="min-w-0 max-w-sm" autoFocus onKeyDown={e => e.key === 'Enter' && updatePhaseName(activePhase.id)} />
                      <Button size="sm" onClick={() => updatePhaseName(activePhase.id)}>Save</Button>
                      <Button size="sm" variant="outline" onClick={() => setEditingPhase(null)}>Cancel</Button>
                    </div>}

                    {/* Plan horizontal tabs */}
                    {visibleActivePhasePlans.length === 0 ?
                <Card className="p-8 text-center">
                        <p className="text-sm text-muted-foreground">No treatment plans in this phase</p>
                        {isAdmin &&
                  <Button size="sm" variant="outline" className="mt-3" onClick={() => navigate(`/plan/new?phaseId=${activePhase.id}`)}>
                            <Plus className="w-3 h-3 mr-1" /> Add Plan
                          </Button>
                  }
                      </Card> :

                <>
                        <Tabs value={activePlanId} onValueChange={setActivePlanId} className="min-w-0">
                        <div className="flex min-w-0 items-center rounded-t-lg border border-b-0 bg-muted/40 px-2 pt-2">
                        <div className="min-w-0 flex-1 overflow-x-auto">
                        <TabsList aria-label="Treatment plans" className="h-auto w-max justify-start gap-1 rounded-none bg-transparent p-0">
                          {visibleActivePhasePlans.map((plan) =>
                    <TabsTrigger key={plan.id} id={`plan-tab-${plan.id}`} value={plan.id} title={plan.plan_name}
                      className="max-w-64 shrink-0 gap-2 rounded-b-none rounded-t-md border border-border border-b-2 px-3 py-2 text-xs hover:bg-accent data-[state=active]:border-primary data-[state=active]:bg-card data-[state=active]:text-primary data-[state=active]:shadow-none sm:max-w-80">
                              <span className="truncate">{plan.plan_name}</span>
                              <Badge variant="outline" className="shrink-0 text-[9px] h-4 font-normal text-muted-foreground">{plan.status === 'draft' ? 'Draft' : formatDate(plan.plan_date || plan.created_at)}</Badge>
                              {plan.id === latestPlanId && <span className="shrink-0 rounded border border-current/30 px-1 text-[9px]">Latest</span>}
                            </TabsTrigger>
                    )}
                        </TabsList></div>
                          {isAdmin &&
                    <Button aria-label="Add plan" size="sm" variant="outline" className="mb-1 ml-2 shrink-0 text-xs" onClick={() => navigate(`/plan/new?phaseId=${activePhase.id}`)}>
                              <Plus className="w-3 h-3" />
                            </Button>
                    }
                        </div>

                        {/* Active plan content with sub-tabs */}
                        {(() => {
                    const plan = visibleActivePhasePlans.find((p) => p.id === activePlanId) || visibleActivePhasePlans[0];
                    if (!plan) return null;
                    const planSections = sections.filter((s) => s.plan_id === plan.id);
                    const planRemarks = remarks.filter((r) => r.plan_id === plan.id);
                    const feasSecs = planSections.filter((s) => s.section_type === 'feasibility');
                    const iprSecs = planSections.filter((s) => s.section_type === 'ipr');
                    const movSecs = planSections.filter((s) => s.section_type === 'movement');
                    const imgSecs = planSections.filter((s) => s.section_type === 'image');
                    const vidSecs = planSections.filter((s) => s.section_type === 'video');
                    const audSecs = planSections.filter((s) => s.section_type === 'audio');
                    const modelSecs = planSections.filter((s) => s.section_type === 'model_analysis');
                    const cephSecs = planSections.filter((s) => s.section_type === 'cephalometric');
                    const tableSecs = planSections.filter((s) => s.section_type === 'table');
                    const planFiles = planSections.filter((s) => s.file_url);

                    return (
                      <TabsContent value={plan.id} className="mt-0">
                      <Card className="overflow-hidden rounded-t-none">
                              {/* Plan header */}
                              <div className="px-4 py-3 border-b border-border/50 space-y-2">
                                <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2">
                                  <div className="flex items-center gap-2 flex-wrap min-w-0">
                                    <span className="font-semibold text-lg">{plan.plan_name}</span>
                                    <Badge variant={plan.status === 'published' ? 'default' : 'outline'} className="text-xs">{plan.status}</Badge>
                                    {plan.plan_date && <span className="text-xs text-muted-foreground">{formatDate(plan.plan_date)}</span>}
                                    {activePhase && <Badge variant="outline" className="text-[9px]">Phase: {activePhase.phase_name}</Badge>}
                                  </div>

                                <div className="flex gap-1 shrink-0 flex-wrap">
                                  {/* Approve/Reject for non-admin users on published/ongoing plans */}
                                  {!isAdmin && ['published', 'ongoing'].includes(plan.status) && (
                                    <>
                                      <Button variant="outline" size="sm" className="text-success border-success/30 hover:bg-success/10 dark:hover:bg-success" onClick={async () => {
                                        try { await decideTreatmentPlan(plan.id, 'approved'); } catch (e) { toast.error(e instanceof Error ? e.message : 'Could not save your decision'); return; }
                                        setPlans(prev => prev.map(p => p.id === plan.id ? { ...p, status: 'approved' } : p));
                                        toast.success('Plan approved');
                                        if (user && patient) {
                                          const targetUid = patient.primary_user_id;
                                          if (targetUid && targetUid !== user.id) {
                                            await logAction({ action: 'Plan Approved', target_type: 'plan', target_id: plan.id, target_name: plan.plan_name, user_id: user.id, user_name: user.email || '', details: 'Approved by user' });
                                          }
                                          // Emit lifecycle event for the bus (best-effort)
                                          const { emitDomainEvent } = await import('@/lib/production-jobs');
                                          await emitDomainEvent('treatment_plan.approve', 'treatment_plan', plan.id, patient.id, {
                                            plan_name: plan.plan_name,
                                            phase_id: activePhase?.id ?? null,
                                            new_status: 'approved',
                                          });
                                        }
                                      }}>
                                        <CheckCircle className="w-3 h-3 mr-1" /> Approve
                                      </Button>
                                      <Button variant="outline" size="sm" className="text-destructive border-destructive/30 hover:bg-destructive/10 dark:hover:bg-destructive" onClick={async () => {
                                        try { await decideTreatmentPlan(plan.id, 'rejected'); } catch (e) { toast.error(e instanceof Error ? e.message : 'Could not save your decision'); return; }
                                        setPlans(prev => prev.map(p => p.id === plan.id ? { ...p, status: 'rejected' } : p));
                                        toast.success('Plan rejected');
                                        if (user && patient) {
                                          await logAction({ action: 'Plan Rejected', target_type: 'plan', target_id: plan.id, target_name: plan.plan_name, user_id: user.id, user_name: user.email || '', details: 'Rejected by user' });
                                        }
                                      }}>
                                        <XCircle className="w-3 h-3 mr-1" /> Reject
                                      </Button>
                                    </>
                                  )}
                                  {/* Show approval status badge for already approved/rejected */}
                                  {!isAdmin && plan.status === 'approved' && (
                                    <Badge className="bg-success/10 text-success text-xs">✓ Approved</Badge>
                                  )}
                                  {!isAdmin && plan.status === 'rejected' && (
                                    <Badge className="bg-destructive/10 text-destructive text-xs">✗ Rejected</Badge>
                                  )}
                                  {isAdmin && ['approved', 'published', 'ongoing'].includes(plan.status) && patient && user && (
                                    <Button variant="outline" size="sm" className="text-info border-info/30 hover:bg-info/10 dark:hover:bg-info"
                                      onClick={() => setSendToProductionPlan({
                                        id: plan.id,
                                        name: plan.plan_name,
                                        phaseId: activePhase?.id ?? null,
                                        isAligner: /aligner/i.test(plan.plan_name || ''),
                                      })}>
                                      <Factory className="w-3 h-3 mr-1" /> Send to production
                                    </Button>
                                  )}
                                   {isAdmin && patient && (
                                     <CreateInvoiceFromPlanButton
                                       patientId={patient.id}
                                       patientName={patientName}
                                       phaseId={activePhase?.id ?? null}
                                       planId={plan.id}
                                       label="Invoice"
                                     />
                                   )}
                                   {isAdmin && patient && <Button variant="outline" size="sm" onClick={() => navigate(`/plan/${plan.id}?from=patient:${patient.id}&edit=1`)}><Edit className="w-3 h-3 mr-1" /> Edit</Button>}
                                  {plan.share_token && plan.status === 'published' && canManageShareLinks &&
                            <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => copyShareLink(plan.share_token!, 'plan')}><Copy className="w-3 h-3" /></Button>
                            }
                                  {plan.share_token && plan.status === 'published' && canManageShareLinks &&
                            <Button variant="ghost" size="icon" className="h-8 w-8" title="Share link settings" onClick={() => { setShareSettingsTarget({ target: 'plan', id: plan.id, label: plan.plan_name }); setShareSettingsOpen(true); }}><SettingsIcon className="w-3 h-3" /></Button>
                            }
                                  {isAdmin && <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive" onClick={(e) => confirmDeletePlan(plan.id, plan.plan_name, e)}><Trash2 className="w-3 h-3" /></Button>}
                                </div>
                              </div>
                              {plan.notes && (
                                <div className="text-xs text-muted-foreground max-h-40 overflow-y-auto pr-1">
                                  <RichTextView html={plan.notes} />
                                </div>
                              )}
                              {plan.share_token && plan.status === 'published' && (
                                <div className="flex items-center gap-2">
                                  <Button variant="outline" size="sm" className="h-7 gap-1 text-xs" onClick={() => navigate(getInAppShareUrl('report', plan.share_token!))}>
                                    <ExternalLink className="w-3 h-3" /> Open published report
                                  </Button>
                                </div>
                              )}
                              <ProductionStatusStrip planId={plan.id} />
                            </div>


                              {/* Sub-tabs: Details | Files | Chat */}
                              <Tabs value={planSubTab} onValueChange={setPlanSubTab} className="w-full">
                                <TabsList className="w-full justify-start rounded-none border-b border-border/50 bg-transparent h-10 px-4">
                                  <TabsTrigger value="details" className="text-xs data-[state=active]:shadow-none data-[state=active]:border-b-2 data-[state=active]:border-primary rounded-none">Details</TabsTrigger>
                                  <TabsTrigger value="files" className="text-xs data-[state=active]:shadow-none data-[state=active]:border-b-2 data-[state=active]:border-primary rounded-none">Files ({planFiles.length})</TabsTrigger>
                                  <TabsTrigger value="chat" className="text-xs data-[state=active]:shadow-none data-[state=active]:border-b-2 data-[state=active]:border-primary rounded-none">Chat</TabsTrigger>
                                </TabsList>

                                <TabsContent value="details" className="p-4 space-y-4 mt-0">
                                  <PlanContentTabs
                                    planId={plan.id}
                                    sections={planSections}
                                    includeRemarks={false}
                                    allowDownload
                                    mediaMode="signed"
                                    presetFields={planPresetFields[plan.id]}
                                    planUuid={plan.id}
                                  />

                                  {/* Remarks */}
                                  <div className="space-y-3">
                                    <h4 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider flex items-center gap-1.5">
                                      <MessageSquare className="w-3 h-3" /> Remarks ({planRemarks.length})
                                    </h4>
                                    <div className="space-y-2 max-h-64 overflow-y-auto">
                                      {planRemarks.map((r) =>
                                <div key={r.id} className="flex items-start gap-2 p-2 rounded-lg bg-muted/30 text-xs">
                                          <div className="flex-1">
                                            <div className="flex flex-wrap items-center gap-2 mb-0.5">
                                              <span className="font-semibold text-foreground">{r.is_guest ? (r.guest_name || 'Guest') : (r.display_name || 'Unknown')}</span>
                                              {r.is_guest && <span className="rounded bg-muted px-1 text-[10px] text-muted-foreground">via link</span>}
                                              <span className="text-muted-foreground/60">{formatDateTime(r.created_at)}</span>
                                            </div>
                                            {r.is_guest && (
                                              <div className="mb-0.5 flex flex-wrap gap-2 text-[10px] text-muted-foreground">
                                                {r.guest_phone && <span>{r.guest_phone}</span>}
                                                {r.guest_email && <span>{r.guest_email}</span>}
                                                {r.guest_location && <span>{r.guest_location}</span>}
                                                {r.guest_ip && <span>IP {r.guest_ip}</span>}
                                              </div>
                                            )}
                                            <RichTextView html={r.remark_text} className="text-foreground/80" />
                                          </div>
                                          {r.is_guest && (
                                            <Button variant="ghost" size="icon" className="h-6 w-6 text-destructive" title="Delete guest remark"
                                              onClick={() => deleteGuestRemark(r.id)}>
                                              <Trash2 className="w-3 h-3" />
                                            </Button>
                                          )}
                                        </div>
                                )}
                                    </div>
                                    <div className="flex gap-2">
                                      <Input value={newRemarkText[plan.id] || ''} onChange={(e) => setNewRemarkText((prev) => ({ ...prev, [plan.id]: e.target.value }))}
                                placeholder="Add a remark..." className="h-7 text-xs" onKeyDown={(e) => e.key === 'Enter' && addRemark(plan.id)} />
                                      <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => addRemark(plan.id)} disabled={!newRemarkText[plan.id]?.trim()}>Add</Button>
                                    </div>
                                  </div>
                                </TabsContent>

                                <TabsContent value="files" className="p-4 mt-0">
                                  {planFiles.length === 0 ?
                            <p className="text-sm text-muted-foreground text-center py-8">No files in this plan</p> :

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                      {planFiles.map((sec) =>
                              <Card key={sec.id} className="p-3 space-y-2">
                                          {sec.section_type === 'image' && sec.file_url ?
                                 <SignedImage src={sec.file_url} alt={sec.caption || ''} className="w-full rounded-lg object-cover h-40" /> :
                                 sec.section_type === 'video' && sec.file_url ?
                                 <SignedVideo src={sec.file_url} controls className="w-full rounded-lg h-40 object-cover" /> :

                                <div className="h-40 rounded-lg bg-muted/50 flex items-center justify-center">
                                              <FileText className="w-8 h-8 text-muted-foreground" />
                                            </div>
                                }
                                          <div className="flex items-center justify-between">
                                            <span className="text-xs text-muted-foreground truncate">{sec.caption || sec.section_type}</span>
                                            {sec.file_url &&
                                  <Button variant="ghost" size="icon" className="h-6 w-6" asChild>
                                                <SignedLink href={sec.file_url} target="_blank" rel="noopener noreferrer"><ExternalLink className="w-3 h-3" /></SignedLink>
                                              </Button>
                                  }
                                          </div>
                                        </Card>
                              )}
                                    </div>
                            }
                                </TabsContent>

                                <TabsContent value="chat" className="mt-0">
                                  {patient && (
                                    <Suspense fallback={<Skeleton className="h-64 w-full" />}>
                                      <CommunicationHub caseId={patient.id} relatedType="plan" relatedId={plan.id} />
                                    </Suspense>
                                  )}
                                </TabsContent>
                              </Tabs>
                            </Card></TabsContent>);

                  })()}
                      </Tabs></>
                }
                  </TabsContent>
              }
              </Tabs></>
            }
          </TabsContent>

          {/* ===== MEDICAL HISTORY ===== */}
          <TabsContent value="medical" className="space-y-6">
            {patient && (
              <Suspense fallback={<Skeleton className="h-96 w-full" />}>
                <MedicalHistoryForm patientId={patient.id} />
              </Suspense>
            )}
          </TabsContent>

          {/* ===== DENTAL HISTORY ===== */}
          <TabsContent value="dental" className="space-y-6">
            {patient && (
              <Suspense fallback={<Skeleton className="h-96 w-full" />}>
                <DentalHistoryForm patientId={patient.id} />
              </Suspense>
            )}
          </TabsContent>

          {/* ===== PROCEDURES: Split-Pane Clinical Workflow ===== */}
          <TabsContent value="procedures" className="space-y-6">
            {patient && (
              <Suspense fallback={<Skeleton className="h-[600px] w-full" />}>
                <ClinicalWorkflowPanel
                  patientId={patient.id}
                  patientName={patientName}
                  doctorName={doctorName}
                  patientAge={patientAge}
                />
              </Suspense>
            )}
            {patient && (
              <div className="flex items-center justify-end">
                <Suspense fallback={null}>
                  <RequestProductionFromReport patientId={patient.id} />
                </Suspense>
              </div>
            )}
            {patient && (
              <Suspense fallback={<Skeleton className="h-32 w-full" />}>
                <LotsTracker patientId={patient.id} />
              </Suspense>
            )}
          </TabsContent>

          {/* ===== TAB 2: ASSETS WITH PERMISSIONS ===== */}
          <TabsContent value="assets" className="space-y-6">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold">Files</h2>
              {isAdmin && assets.length > 0 &&
              <div className="flex gap-2">
                  <Button variant="outline" size="sm" className="text-xs" onClick={async () => {
                  await updateAllAssetsViewableForCase(patient!.id, true);
                  setAssets((prev) => prev.map((a) => ({ ...a, is_viewable: true })));
                  toast.success('All assets marked viewable');
                }}>Mark All Viewable</Button>
                  <Button variant="outline" size="sm" className="text-xs" onClick={async () => {
                  await updateAllAssetsDownloadableForCase(patient!.id, true);
                  setAssets((prev) => prev.map((a) => ({ ...a, is_downloadable: true })));
                  toast.success('All assets marked downloadable');
                }}>Mark All Downloadable</Button>
                </div>
              }
            </div>
            {/* Combined: assets table + plan_sections files */}
            {assets.length === 0 && allFiles.length === 0 ?
            <Card className="p-8 text-center">
                <ImageIcon className="w-12 h-12 mx-auto text-muted-foreground/50 mb-4" />
                <p className="text-muted-foreground">No files attached to this case yet.</p>
              </Card> :

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {assets
                  .filter((a) => isAdmin || a.is_viewable)
                  .filter((a) => isAdmin || resolveAssetAccess({ uploaded_by: a.uploaded_by }, user?.id, assetPolicy, false).canView)
                  .map((asset) =>
              <Card key={asset.id} className="p-3 space-y-2">
                    {asset.file_type.startsWith('image') ?
                <SignedImage src={asset.file_url} alt={asset.original_name || ''} className="w-full rounded-lg object-cover h-40 cursor-pointer hover:opacity-80 transition-opacity"
                onClick={() => openAssetPreview(asset)} /> :
                asset.file_type.startsWith('video') ?
                <SignedVideo src={asset.file_url} controls className="w-full rounded-lg h-40 object-cover" /> :
                asset.file_type === 'application/pdf' ?
                <SignedLink href={asset.file_url} target="_blank" rel="noopener noreferrer"
                  className="h-40 rounded-lg bg-muted/50 flex items-center justify-center hover:bg-muted transition">
                  <FileText className="w-8 h-8 text-muted-foreground" />
                  <span className="ml-2 text-xs text-muted-foreground">Open PDF</span>
                </SignedLink> :

                <div className="h-40 rounded-lg bg-muted/50 flex items-center justify-center">
                        <FileText className="w-8 h-8 text-muted-foreground" />
                      </div>
                }
                    <div className="space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="text-xs text-muted-foreground truncate">{asset.original_name || asset.category}</span>
                        {asset.display_id && <span className="text-[9px] text-muted-foreground font-mono">{asset.display_id}</span>}
                      </div>
                      {/* Relational context badge */}
                      <div className="flex flex-wrap gap-1">
                        {asset.category === 'case_request_attachment' && <Badge variant="secondary" className="text-[9px] h-4">📋 Case Request</Badge>}
                        {asset.category !== 'case_request_attachment' && <Badge variant="outline" className="text-[9px] h-4">{asset.category || 'Direct Upload'}</Badge>}
                      </div>
                      <div className="flex items-center justify-between">
                        {(isAdmin || asset.is_downloadable) &&
                    <Button variant="ghost" size="icon" className="h-6 w-6" asChild>
                            <SignedLink href={asset.file_url} target="_blank" rel="noopener noreferrer" download><Download className="w-3 h-3" /></SignedLink>
                          </Button>
                    }
                        {isAdmin && !String(asset.id).startsWith('plan-section-') && !String(asset.id).startsWith('cr-att-') &&
                    <div className="flex items-center gap-3">
                            <label className="flex items-center gap-1 text-[10px] text-muted-foreground cursor-pointer">
                              <input type="checkbox" checked={asset.is_viewable} onChange={async (e) => {
                          const val = e.target.checked;
                          await updateAssetViewable(asset.id, val);
                          setAssets((prev) => prev.map((a) => a.id === asset.id ? { ...a, is_viewable: val } : a));
                        }} className="w-3 h-3" /> View
                            </label>
                            <label className="flex items-center gap-1 text-[10px] text-muted-foreground cursor-pointer">
                              <input type="checkbox" checked={asset.is_downloadable} onChange={async (e) => {
                          const val = e.target.checked;
                          await updateAssetDownloadable(asset.id, val);
                          setAssets((prev) => prev.map((a) => a.id === asset.id ? { ...a, is_downloadable: val } : a));
                        }} className="w-3 h-3" /> DL
                            </label>
                          </div>
                    }
                      </div>
                    </div>
                  </Card>
              )}
                {/* Plan section files */}
                {allFiles.filter((file) => !assets.some((asset) => (extractCaseFilesPath(asset.file_url) || asset.file_url) === (extractCaseFilesPath(file.url) || file.url))).map((file) => {
                  // Find relational context for plan section files
                  const section = sections.find(s => s.id === file.id);
                  const plan = section ? plans.find(p => p.id === section.plan_id) : null;
                  const phase = plan ? phases.find(ph => ph.id === plan.phase_id) : null;
                  return (
              <Card key={file.id} className="p-3 space-y-2">
                    {file.type === 'image' && file.url ?
                <SignedImage src={file.url} alt={file.caption || ''} className="w-full rounded-lg object-cover h-40" /> :
                file.type === 'video' && file.url ?
                <SignedVideo src={file.url} controls className="w-full rounded-lg h-40 object-cover" /> :

                <div className="h-40 rounded-lg bg-muted/50 flex items-center justify-center">
                        <FileText className="w-8 h-8 text-muted-foreground" />
                      </div>
                }
                    <div className="flex items-center justify-between">
                      <span className="text-xs text-muted-foreground truncate">{file.caption || file.type}</span>
                      <Button variant="ghost" size="icon" className="h-6 w-6" asChild>
                        <SignedLink href={file.url} target="_blank" rel="noopener noreferrer"><Download className="w-3 h-3" /></SignedLink>
                      </Button>
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {phase && <Badge variant="outline" className="text-[9px] h-4 cursor-pointer" onClick={() => { setActivePhaseId(phase.id); setActiveTab('workbench'); }}>Phase: {phase.phase_name}</Badge>}
                      {plan && <Badge variant="secondary" className="text-[9px] h-4 cursor-pointer" onClick={() => { setActivePlanId(plan.id); setActiveTab('workbench'); }}>Plan: {plan.plan_name}</Badge>}
                    </div>
                  </Card>
                  );
                })}
              </div>
            }
          </TabsContent>

          {/* ===== TAB 3: COMMUNICATION HUB ===== */}
          <TabsContent value="communication">
            <Card>
              <CardHeader className="pb-0">
                <CardTitle className="text-lg">Communication</CardTitle>
                <CardDescription>All messaging for this case (general + plan-specific)</CardDescription>
              </CardHeader>
              <CardContent className="p-0">
                {patient && (
                  <Suspense fallback={<Skeleton className="h-64 w-full" />}>
                    <CommunicationHub caseId={patient.id} />
                  </Suspense>
                )}
              </CardContent>
            </Card>
          </TabsContent>

          {/* ===== TAB: TASKS ===== */}
          <TabsContent value="tasks" className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold flex items-center gap-2"><Briefcase className="w-5 h-5" /> Tasks</h2>
              <Button size="sm" onClick={() => setShowAddTask(!showAddTask)} className="gap-1.5">
                <Plus className="w-3 h-3" /> Add Task
              </Button>
            </div>

            {showAddTask && (
              <Card className="p-4 space-y-3">
                <Input placeholder="Task title..." value={newTaskTitle} onChange={e => setNewTaskTitle(e.target.value)} />
                <Input placeholder="Description (optional)" value={newTaskDesc} onChange={e => setNewTaskDesc(e.target.value)} />
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <Label className="text-xs">Assign to</Label>
                    <SearchableSelect
                      value={newTaskAssignee || '__none__'}
                      onValueChange={v => setNewTaskAssignee(v === '__none__' ? '' : v)}
                      className="h-9"
                      placeholder="Select..."
                      searchPlaceholder="Search people…"
                      options={[{ value: '__none__', label: 'Unassigned' }, ...allProfiles.map(p => ({ value: p.user_id, label: formatAssigneeLabel(p) }))]}
                    />
                    {!isAdmin && <p className="text-[10px] text-muted-foreground mt-0.5">Showing users with access to this project</p>}
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Due date</Label>
                    <Input type="date" value={newTaskDue} onChange={e => setNewTaskDue(e.target.value)} className="h-9" />
                  </div>
                </div>
                <div className="flex gap-2">
                  <Button size="sm" disabled={!newTaskTitle.trim()} onClick={async () => {
                    if (!patient || !user) return;
                    const { data, error } = await insertTask({
                      patient_id: patient.id,
                      title: newTaskTitle.trim(),
                      description: newTaskDesc.trim(),
                      assigned_to: newTaskAssignee || null,
                      due_date: newTaskDue || null,
                      status: 'pending',
                      created_by: user.id,
                    });
                    if (!error && data) {
                      setTasks(prev => [data, ...prev]);
                      setNewTaskTitle(''); setNewTaskDesc(''); setNewTaskAssignee(''); setNewTaskDue('');
                      setShowAddTask(false);
                      toast.success('Task created');
                    } else {
                      toast.error('Failed to create task');
                    }
                  }}>Create</Button>
                  <Button size="sm" variant="ghost" onClick={() => setShowAddTask(false)}>Cancel</Button>
                </div>
              </Card>
            )}

            {tasks.length === 0 ? (
              <Card className="p-8 text-center">
                <Briefcase className="w-10 h-10 mx-auto text-muted-foreground/40 mb-3" />
                <p className="text-sm text-muted-foreground">No tasks yet. Add your first task to track work.</p>
              </Card>
            ) : (
              <div className="space-y-2">
                {tasks.map(task => {
                  const assignee = allProfiles.find(p => p.user_id === task.assigned_to);
                  return (
                    <Card key={task.id} className={`p-3 ${task.status === 'completed' ? 'opacity-60' : ''}`}>
                      <div className="flex items-start gap-3">
                        <input
                          type="checkbox"
                          checked={task.status === 'completed'}
                          onChange={async () => {
                            const newStatus = task.status === 'completed' ? 'pending' : 'completed';
                            await svcUpdateTaskStatus(task.id, newStatus);
                            setTasks(prev => prev.map(t => t.id === task.id ? { ...t, status: newStatus } : t));
                          }}
                          className="mt-1 h-4 w-4 rounded border-border"
                        />
                        <div className="flex-1 min-w-0">
                          <p className={`text-sm font-medium ${task.status === 'completed' ? 'line-through' : ''}`}>{task.title}</p>
                          {task.description && <p className="text-xs text-muted-foreground">{task.description}</p>}
                          <div className="flex items-center gap-2 mt-1 flex-wrap">
                            {assignee && <Badge variant="outline" className="text-[9px]">{assignee.display_name || 'User'}</Badge>}
                            {task.due_date && (
                              <span className="text-[10px] text-muted-foreground flex items-center gap-0.5">
                                <CalendarDays className="w-2.5 h-2.5" /> {formatDate(task.due_date)}
                              </span>
                            )}
                            <Badge variant={task.status === 'completed' ? 'default' : task.status === 'in_progress' ? 'secondary' : 'outline'} className="text-[9px]">
                              {(task.status ?? '').replace('_', ' ')}
                            </Badge>
                          </div>
                        </div>
                        {patient && task.status !== 'completed' && (
                          <DelegationBar
                            entityType="task"
                            entityId={task.id}
                            patientId={patient.id}
                            subject={task.title}
                            className="shrink-0"
                          />
                        )}
                        {isAdmin && (
                          <Button variant="ghost" size="icon" className="h-6 w-6 text-destructive shrink-0" onClick={async () => {
                            await deleteTask(task.id);
                            setTasks(prev => prev.filter(t => t.id !== task.id));
                            toast.success('Task deleted');
                          }}>
                            <Trash2 className="w-3 h-3" />
                          </Button>
                        )}
                      </div>
                    </Card>
                  );
                })}
              </div>
            )}
          </TabsContent>

          {/* ===== TAB: LIFECYCLE (Events / Activity / Clinical merged) ===== */}
          <TabsContent value="lifecycle" className="space-y-4">
            <h2 className="text-lg font-bold flex items-center gap-2"><Activity className="w-5 h-5" /> Progress</h2>
            <Tabs defaultValue="timeline" className="w-full">
              <TabsList className="w-full sm:w-auto">
                <TabsTrigger value="timeline" className="text-xs">Timeline</TabsTrigger>
                <TabsTrigger value="snapshot" className="text-xs">Summary</TabsTrigger>
              </TabsList>

              <TabsContent value="timeline" className="mt-4 space-y-2">
                <p className="text-xs text-muted-foreground">
                  Unified narrative for this project — system events and user actions merged, filter by lane.
                </p>
                {patient && (
                  <Suspense fallback={<Skeleton className="h-32" />}>
                    <LifecycleTimeline patientId={patient.id} auditLogs={auditLogs} />
                  </Suspense>
                )}
              </TabsContent>

              <TabsContent value="snapshot" className="mt-4">
                <Suspense fallback={<div className="text-sm text-muted-foreground py-8 text-center animate-pulse">Loading clinical summary…</div>}>
                  <ClinicalExecutionDashboard patientId={id!} />
                </Suspense>
              </TabsContent>
            </Tabs>

            {/* Read-only: who can reach this case, and by what route. */}
            {patient && <WhoCanSeeThis patientId={patient.id} />}
          </TabsContent>

          {/* ===== TAB 5: BILLING ===== */}
          <TabsContent value="billing" className="space-y-6">
            <div className="flex items-center justify-between mb-2">
              <h2 className="text-lg font-bold">Billing</h2>
              {isAdmin && patient && (
                <CreateInvoiceFromPlanButton
                  patientId={patient.id}
                  patientName={patientName}
                  phaseId={activePhaseId ?? null}
                  variant="default"
                  className=""
                  label="Bill This Case"
                  hideIcon
                />
              )}
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <Card>
                <CardHeader>
                  <CardTitle className="text-base flex items-center gap-2"><CreditCard className="w-4 h-4" /> Invoices</CardTitle>
                </CardHeader>
                <CardContent>
                  {visibleInvoices.length === 0 ?
                  <p className="text-sm text-muted-foreground text-center py-4">No invoices for this case.</p> :

                  <div className="space-y-2">
                      {visibleInvoices.map((inv) => (
                    <div key={inv.id} className="flex items-center justify-between gap-2 p-2 rounded-lg bg-muted/30 text-sm">
                          <div className="flex-1 min-w-0 cursor-pointer" onClick={() => navigate(`/billing/${inv.id}?view=true`)}>
                            <span className="font-medium">{formatMoney(projectInvoiceAmounts(inv, id || '').total, inv.currency_local || 'USD')}</span>
                            {projectInvoiceAmounts(inv, id || '').combined && <span className="text-xs text-muted-foreground ml-2">Combined invoice · total {formatMoney(inv.amount_usd, inv.currency_local || 'USD')}</span>}
                            {(inv.invoice_number || inv.display_id) && <span className="text-[10px] text-muted-foreground ml-1 font-mono">{inv.invoice_number || inv.display_id}</span>}
                            <span className="text-xs text-muted-foreground ml-2">{formatDate(inv.created_at)}</span>
                            {projectInvoiceAmounts(inv, id || '').balance > 0 && <span className="text-[10px] text-destructive ml-2">Due {formatMoney(projectInvoiceAmounts(inv, id || '').balance, inv.currency_local || 'USD')}</span>}
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <Badge variant={inv.status === 'paid' ? 'default' : 'outline'} className="text-xs capitalize">{String(inv.status ?? '').replace(/_/g, ' ')}</Badge>
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <Button variant="ghost" size="icon" className="h-7 w-7" title="Actions" onClick={e => e.stopPropagation()}>
                                  <MoreVertical className="w-3.5 h-3.5" />
                                </Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end" onClick={e => e.stopPropagation()}>
                                <DropdownMenuItem onClick={() => navigate(`/billing/${inv.id}?view=true`)}>
                                  <Eye className="w-3 h-3 mr-2" /> View
                                </DropdownMenuItem>
                                {canEditInvoice(role) && inv.status === 'draft' && (
                                  <IssueInvoiceMenuItem invoiceId={inv.id} onIssued={() => setInvoices(prev => prev.map(row => row.id === inv.id ? { ...row, status: 'sent' } : row))} />
                                )}
                                {canEditInvoice(role) && (
                                  <DropdownMenuItem onClick={() => navigate(`/billing/${inv.id}?edit=true`)}>
                                    <Pencil className="w-3 h-3 mr-2" /> Edit
                                  </DropdownMenuItem>
                                )}
                                {canRecordPayment(role) && inv.status !== 'paid' && inv.status !== 'cancelled' && (
                                  <DropdownMenuItem onClick={() => setPaymentInvoice(inv)}>
                                    <Receipt className="w-3 h-3 mr-2" /> Record Payment
                                  </DropdownMenuItem>
                                )}
                                {canDeleteInvoice(role) && (
                                  <>
                                    <DropdownMenuSeparator />
                                    <DropdownMenuItem className="text-destructive focus:text-destructive" onClick={async () => {
                                      const { softDeleteInvoice } = await import('@/services/billing');
                                      const res = await softDeleteInvoice(inv.id, { patientId: id, invoiceNumber: inv.invoice_number || undefined });
                                      if (!res.saved) { toast.error(res.error || 'Failed to delete'); return; }
                                      setInvoices(prev => prev.filter(x => x.id !== inv.id));
                                      toast.success('Invoice deleted');
                                    }}>
                                      <Trash2 className="w-3 h-3 mr-2" /> Delete
                                    </DropdownMenuItem>
                                  </>
                                )}
                              </DropdownMenuContent>
                            </DropdownMenu>
                          </div>
                        </div>
                    ))}
                    </div>
                  }
                </CardContent>
              </Card>

              {estimates.length > 0 && (
                <Card>
                  <CardHeader>
                    <CardTitle className="text-base flex items-center gap-2"><FileText className="w-4 h-4" /> Estimates</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="space-y-2">
                      {estimates.map((est) => {
                        const stage = estimateStage({ status: est.status, share_expires_at: est.share_expires_at ?? null } as never);
                        return (
                          <div key={est.id} className="flex items-center justify-between gap-2 p-2 rounded-lg bg-muted/30 text-sm">
                            <div className="flex-1 min-w-0 cursor-pointer" onClick={() => navigate(`/billing/estimate/${est.id}`)}>
                              <span className="font-medium">{formatMoney(est.amount_usd, est.currency_local || 'USD')}</span>
                              {(est.invoice_number || est.display_id) && (
                                <span className="text-[10px] text-muted-foreground ml-1 font-mono">{est.invoice_number || est.display_id}</span>
                              )}
                              <span className="text-xs text-muted-foreground ml-2">{formatDate(est.created_at)}</span>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <Badge variant={stage === 'approved' ? 'default' : 'outline'} className="text-xs capitalize">{stage}</Badge>
                              {est.parent_invoice_id && (
                                <RelationalChip type="invoice" id={est.parent_invoice_id} label="Invoice" />
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </CardContent>
                </Card>
              )}

              <Card>
                <CardHeader>
                  <CardTitle className="text-base flex items-center gap-2"><Receipt className="w-4 h-4" /> Receipts</CardTitle>
                </CardHeader>
                <CardContent>
                  {receipts.length === 0 ? (
                    <p className="text-sm text-muted-foreground text-center py-4">No receipts recorded for this case.</p>
                  ) : (
                    <div className="space-y-2">
                      {receipts.map((rec) => (
                        <div key={rec.id} className="flex items-center justify-between p-2 rounded-lg bg-muted/30 text-sm cursor-pointer hover:bg-muted/50" onClick={() => navigate(`/billing/${rec.invoice_id}?view=true`)}>
                          <div>
                            <span className="font-medium">{formatMoney(rec.amount, rec.currency_local || 'USD')}</span>
                            <span className="text-[10px] text-muted-foreground ml-2 font-mono">{rec.invoice_number}</span>
                            <p className="text-[10px] text-muted-foreground mt-0.5">{formatDate(rec.payment_date)} • {rec.payment_method.replace('_', ' ')}</p>
                          </div>
                          {rec.reference_number && <span className="text-[10px] text-muted-foreground font-mono">{rec.reference_number}</span>}
                        </div>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="text-base flex items-center gap-2"><DollarSign className="w-4 h-4" /> Expenses</CardTitle>
                </CardHeader>
                <CardContent>
                  {expenses.length === 0 ? (
                    <p className="text-sm text-muted-foreground text-center py-4">No expenses for this case.</p>
                  ) : (
                    <div className="space-y-2">
                      {expenses.map((exp) => (
                        <div key={exp.id} className="p-2 rounded-lg bg-muted/30 text-sm space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-medium truncate">{exp.description}</span>
                            <span className="font-semibold shrink-0">{formatMoney(exp.amount, exp.currency || 'USD')}</span>
                          </div>
                          <div className="flex items-center gap-2 flex-wrap text-[10px] text-muted-foreground">
                            {exp.vendor_name && <span>{exp.vendor_name}</span>}
                            <Badge variant="outline" className="text-[9px] h-4">{exp.category}</Badge>
                            {exp.is_billable && <Badge variant="secondary" className="text-[9px] h-4">Billable</Badge>}
                            {exp.invoice_id && <Button variant="link" size="sm" className="h-auto p-0 text-[10px]" onClick={() => navigate(`/billing/${exp.invoice_id}?view=true`)}>Invoice</Button>}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>

              {isAdmin &&
              <Card className="lg:col-span-3">
                  <CardHeader>
                    <CardTitle className="text-base flex items-center gap-2"><History className="w-4 h-4" /> Activity History</CardTitle>
                  </CardHeader>
                  <CardContent>
                    {auditLogs.length === 0 ?
                  <p className="text-sm text-muted-foreground text-center py-4">No activity recorded.</p> :

                  <div className="space-y-2 max-h-80 overflow-y-auto">
                        {auditLogs.map((log) =>
                    <div key={log.id} className="p-2 rounded-lg bg-muted/30 text-xs space-y-0.5">
                            <div className="flex items-center gap-2">
                              <span className="font-semibold">{log.user_name}</span>
                              <Badge variant="outline" className="text-[9px]">{log.action}</Badge>
                            </div>
                            <p className="text-muted-foreground">{log.details || log.target_name}</p>
                            <p className="text-muted-foreground/60">{format(new Date(log.created_at), 'MMM d, h:mm a')}</p>
                          </div>
                    )}
                      </div>
                  }
                  </CardContent>
                </Card>
              }
            </div>
          </TabsContent>

          {/* ===== TAB: PRODUCTION ===== */}
          <TabsContent value="production" className="space-y-6">
            <ProductionJobsTab patientId={id!} navigate={navigate} />
          </TabsContent>

          {/* ===== TAB: PATIENT APPOINTMENTS (Doctor) ===== */}
          <TabsContent value="appointments" className="space-y-6">
            <PatientAppointmentsTab patientId={id!} userId={user?.id || ''} profiles={profiles} navigate={navigate} />
          </TabsContent>

          {/* ===== TAB: ALIGNERS ===== */}
          <TabsContent value="aligners" className="space-y-6">
            <Suspense fallback={<div className="text-sm text-muted-foreground py-8 text-center animate-pulse">Loading aligner tracker…</div>}>
              <PatientAlignersTab
                patientId={id!}
                patientName={patientName || patient?.patient_name || ''}
                canManage={isAdmin || canPerm('aligner_tracking', 'edit')}
              />
            </Suspense>
          </TabsContent>


        </Tabs>
      </main>

      <ShareSettingsDialog
        open={shareSettingsOpen}
        onOpenChange={setShareSettingsOpen}
        target={shareSettingsTarget.target}
        patientId={id!}
        targetId={shareSettingsTarget.target === 'patient' ? undefined : shareSettingsTarget.id}
        entityLabel={shareSettingsTarget.label}
        patientName={patientName || patient?.patient_name}
      />

      {user?.id && (
        <ShareBookingLinkDialog
          open={shareBookingOpen}
          onOpenChange={setShareBookingOpen}
          providerId={user.id}
          providerName={user.email || 'You'}
          patientId={id || null}
          defaultScope="patient_companion"
        />
      )}

      {/* Patient QR Sticker (printable) */}
      <QRDialog open={qrOpen} onOpenChange={setQrOpen}>
        <QRDialogContent className="max-w-xs">
          <QRDialogHeader>
            <QRDialogTitle>Patient QR Sticker</QRDialogTitle>
          </QRDialogHeader>
          <div className="flex flex-col items-center gap-3 py-2">
            <PatientQRSticker
              patientId={id!}
              patientName={patientName || patient?.patient_name}
              patientIdLabel={patientIdLabel}
              shareToken={patient?.share_token}
            />
            <p className="text-xs text-muted-foreground text-center">
              Print and stick on the patient folder. Scan with the in-app QR button to open this case instantly.
            </p>
            <Button size="sm" variant="outline" onClick={() => window.print()}>Print</Button>
          </div>
        </QRDialogContent>
      </QRDialog>

      <RecordPaymentDialog
        open={!!paymentInvoice}
        onOpenChange={(v) => { if (!v) setPaymentInvoice(null); }}
        invoice={paymentInvoice ? {
          id: paymentInvoice.id,
          invoice_number: paymentInvoice.invoice_number ?? null,
          display_id: paymentInvoice.display_id ?? null,
          amount_usd: paymentInvoice.amount_usd,
          balance_due: paymentInvoice.balance_due ?? 0,
          currency_local: paymentInvoice.currency_local || 'USD',
          status: paymentInvoice.status,
          patient_id: id || null,
          patient_name: patientName || null,
        } : null}
        onRecorded={() => { setPaymentInvoice(null); if (id) loadPatient(id); }}
      />

      {/* Delete Confirmation */}
      <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {deleteType === 'phase' ? 'Phase' : 'Plan'}</AlertDialogTitle>
            <AlertDialogDescription>
              Delete "{deleteTargetName}" and all its {deleteType === 'phase' ? 'plans and data' : 'sections and data'}? This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleConfirmDelete} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <FilePreviewModal
        file={assetPreviewFile}
        isOpen={!!assetPreviewFile}
        onClose={() => setAssetPreviewFile(null)}
        allowDownload={assetPreviewAccess.allowDownload}
        forceWatermarkDownload={assetPreviewAccess.mustWatermark} />
      {sendToProductionPlan && patient && user && (
        <SendToProductionDialog
          open={!!sendToProductionPlan}
          onOpenChange={(open) => { if (!open) setSendToProductionPlan(null); }}
          planId={sendToProductionPlan.id}
          phaseId={sendToProductionPlan.phaseId}
          patientId={patient.id}
          planName={sendToProductionPlan.name}
          isAlignerPlan={sendToProductionPlan.isAligner}
          createdBy={user.id}
        />
      )}
      {patient?.id && (
        <ThumbnailPickerSheet
          open={thumbPickerOpen}
          onOpenChange={setThumbPickerOpen}
          entityId={patient.id}
          table="patients"
          patientId={patient.id}
          onSaved={() => setThumbRefreshTick(t => t + 1)}
        />
      )}
    </div>);

}

function ProductionJobsTab({ patientId, navigate }: { patientId: string; navigate: (path: string) => void }) {
  const [jobs, setJobs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState<string[]>([]);

  const fetchJobs = () => {
    return supabase
      .from('production_jobs')
      .select('*')
      .eq('patient_id', patientId)
      .eq('is_deleted', false)
      .order('created_at', { ascending: false })
      .then(({ data }) => {
        setJobs(data || []);
        setLoading(false);
      });
  };

  useEffect(() => {
    fetchJobs();
    const ch = supabase
      .channel(`patient-prod-${patientId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'production_jobs', filter: `patient_id=eq.${patientId}` },
        () => fetchJobs())
      .subscribe();
    return () => { supabase.removeChannel(ch); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [patientId]);

  const STAGE_LABELS: Record<string, string> = {
    scan_received: 'Scan Received', design: 'Design', design_approval: 'Design Approval',
    printing: 'Printing', thermoforming: 'Thermoforming', trimming: 'Trimming',
    qc: 'QC', packing: 'Packing', ready_dispatch: 'Ready', dispatched: 'Dispatched', delivered: 'Delivered',
  };

  if (loading) return <div className="text-sm text-muted-foreground animate-pulse py-8 text-center">Loading production jobs...</div>;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <h2 className="text-lg font-bold">Production Jobs</h2>
        <div className="flex gap-2">
          {expanded.length > 0 && (
            <Button size="sm" variant="ghost" onClick={() => setExpanded([])}>
              Collapse all
            </Button>
          )}
          <Button size="sm" variant="outline" onClick={() => navigate('/production/new')}>
            <Plus className="h-3 w-3 mr-1" /> New Job
          </Button>
        </div>
      </div>
      {jobs.length === 0 ? (
        <Card><CardContent className="p-8 text-center text-sm text-muted-foreground">No production jobs linked to this project.</CardContent></Card>
      ) : (
        <Accordion type="multiple" value={expanded} onValueChange={setExpanded} className="space-y-2">
          {jobs.map(job => {
            const overdue = job.expected_ship_date && new Date(job.expected_ship_date) < new Date() && !['completed', 'cancelled'].includes(job.status);
            return (
              <AccordionItem key={job.id} value={job.id} className={`border rounded-lg bg-card ${overdue ? 'border-l-4 border-l-destructive' : ''}`}>
                <AccordionTrigger className="px-4 py-3 hover:no-underline">
                  <div className="flex-1 flex items-center gap-3 min-w-0 text-left">
                    <Factory className="h-4 w-4 text-muted-foreground shrink-0" />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-semibold text-base capitalize truncate">{job.job_type || 'Job'}</span>
                        <Badge variant="secondary" className="text-[10px] capitalize">{String(job.status ?? '').replace(/_/g, ' ')}</Badge>
                        {job.priority && job.priority !== 'normal' && (
                          <Badge variant="outline" className="text-[10px] capitalize">{job.priority}</Badge>
                        )}
                        {job.display_id && <span className="text-[10px] text-muted-foreground">#{job.display_id}</span>}
                      </div>
                      <p className="text-[11px] text-muted-foreground mt-0.5">
                        {job.arch} arch · {STAGE_LABELS[job.current_stage] || job.current_stage}
                        {job.expected_ship_date && (
                          <span className={overdue ? ' text-destructive font-medium' : ''}>
                            {' · Ship '}{format(new Date(job.expected_ship_date), 'dd/MM/yyyy')}
                          </span>
                        )}
                      </p>
                    </div>
                  </div>
                </AccordionTrigger>
                <AccordionContent className="px-4 pb-4 space-y-4">
                  <JobStageStrip
                    jobId={job.id}
                    patientId={patientId}
                    caseRequestId={job.case_request_id}
                    currentStage={job.current_stage}
                    jobDisplayId={job.display_id || undefined}
                    onChanged={() => fetchJobs()}
                  />
                  <div className="border-t pt-3">
                    <h4 className="text-xs font-semibold text-muted-foreground mb-2">Job Progress</h4>
                    <ExecutionLifecycle patientId={patientId} jobId={job.id} />
                  </div>
                  <div className="flex justify-end">
                    <Button size="sm" variant="ghost" onClick={() => navigate(`/production/${job.id}`)}>
                      Open full job →
                    </Button>
                  </div>
                </AccordionContent>
              </AccordionItem>
            );
          })}
        </Accordion>
      )}
    </div>
  );
}

function PatientAppointmentsTab({ patientId, userId, profiles, navigate }: { patientId: string; userId: string; profiles: Record<string, string>; navigate: (path: string) => void }) {
  const [appts, setAppts] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [showNewAppt, setShowNewAppt] = useState(false);
  const [doctors, setDoctors] = useState<{ user_id: string; display_name: string }[]>([]);
  const [newApptDate, setNewApptDate] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [newApptTime, setNewApptTime] = useState('09:00');
  const [newApptDuration, setNewApptDuration] = useState('30');
  const [newApptType, setNewApptType] = useState('consultation');
  const [newApptDoctor, setNewApptDoctor] = useState('');
  const [newApptRoom, setNewApptRoom] = useState('');
  const [savingAppt, setSavingAppt] = useState(false);
  const [apptError, setApptError] = useState<string | null>(null);

  const loadAppts = () => {
    supabase.from('appointments').select('*')
      .eq('patient_id', patientId)
      .eq('is_deleted', false)
      .order('appointment_date', { ascending: false })
      .order('start_time', { ascending: false })
      .then(({ data, error }) => {
        // "No appointments" and "we could not read appointments" must differ.
        if (error) setApptError(readErrorMessage(error));
        else { setApptError(null); setAppts(data || []); }
        setLoading(false);
      });
  };

  useEffect(() => {
    loadAppts();
    // Load doctors
    Promise.all([
      supabase.from('user_roles').select('user_id').in('role', ['doctor', 'admin']),
      supabase.from('profiles_public').select('user_id, display_name'),
    ]).then(([rolesRes, profsRes]) => {
      const pMap: Record<string, string> = {};
      profsRes.data?.forEach(p => { if (p.user_id) pMap[p.user_id] = p.display_name || 'Unknown'; });
      const docIds = [...new Set((rolesRes.data || []).map(r => r.user_id))];
      setDoctors(docIds.map(uid => ({ user_id: uid, display_name: pMap[uid] || 'Unknown' })));
    });

    const channel = supabase
      .channel(`patient-appts-${patientId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'appointments', filter: `patient_id=eq.${patientId}` }, () => loadAppts())
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [patientId]);

  const createAppointment = async () => {
    if (!newApptDoctor) { toast.error('Select a doctor'); return; }
    setSavingAppt(true);
    const providerName = doctors.find(d => d.user_id === newApptDoctor)?.display_name || null;
    const { error } = await insertAppointment({
      patient_id: patientId,
      provider_id: newApptDoctor,
      provider_name: providerName,
      appointment_date: newApptDate,
      start_time: newApptTime,
      duration_minutes: parseInt(newApptDuration),
      type: newApptType,
      room: newApptRoom || null,
      created_by: userId,
    });
    if (error) toast.error('Failed to create');
    else {
      toast.success('Appointment created');
      setShowNewAppt(false);
      loadAppts();
    }
    setSavingAppt(false);
  };

  const updateStatus = async (apptId: string, status: string) => {
    const { error } = await updateAppointmentStatus(apptId, status);
    if (error) toast.error('Failed to update');
    else toast.success(`Marked as ${status.replace('_', ' ')}`);
  };

  if (loading) return <div className="text-sm text-muted-foreground animate-pulse py-8 text-center">Loading appointments...</div>;
  if (apptError) return <ReadFailure what="appointments" detail={apptError} onRetry={() => { setLoading(true); loadAppts(); }} />;

  const STATUS_COLORS: Record<string, string> = {
    scheduled: 'bg-info/10 text-info',
    confirmed: 'bg-success/10 text-success',
    checked_in: 'bg-success/10 text-success',
    in_progress: 'bg-warning/10 text-warning',
    completed: 'bg-primary/10 text-primary',
    cancelled: 'bg-destructive/10 text-destructive',
    no_show: 'bg-muted text-muted-foreground',
  };

  const TYPES = ['consultation', 'procedure', 'followup', 'emergency', 'checkup'];

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-bold">Patient Appointments</h2>
        <Button size="sm" onClick={() => setShowNewAppt(!showNewAppt)} className="gap-1">
          <Plus className="w-3 h-3" /> New Appointment
        </Button>
      </div>

      {/* Pending change requests (incl. companion-link submissions) scoped to this patient */}
      <AppointmentChangeRequestsPanel patientId={patientId} onChange={loadAppts} />

      {showNewAppt && (
        <Card className="border-primary/20 bg-primary/5 p-4 space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <div className="space-y-1">
              <Label className="text-xs">Date</Label>
              <Input type="date" className="h-8 text-xs" value={newApptDate} onChange={e => setNewApptDate(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Time</Label>
              <Input type="time" className="h-8 text-xs" value={newApptTime} onChange={e => setNewApptTime(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Duration</Label>
              <Select value={newApptDuration} onValueChange={setNewApptDuration}>
                <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="15">15 min</SelectItem>
                  <SelectItem value="30">30 min</SelectItem>
                  <SelectItem value="45">45 min</SelectItem>
                  <SelectItem value="60">60 min</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Type</Label>
              <Select value={newApptType} onValueChange={setNewApptType}>
                <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {TYPES.map(t => <SelectItem key={t} value={t} className="capitalize">{t}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <Label className="text-xs">Doctor</Label>
              <SearchableSelect
                value={newApptDoctor}
                onValueChange={setNewApptDoctor}
                className="h-8 text-xs"
                placeholder="Select doctor"
                searchPlaceholder="Search doctors…"
                options={doctors.map(d => ({ value: d.user_id, label: d.display_name }))}
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Room</Label>
              <Input className="h-8 text-xs" placeholder="e.g. Room 1" value={newApptRoom} onChange={e => setNewApptRoom(e.target.value)} />
            </div>
          </div>
          <div className="flex gap-2 justify-end">
            <Button size="sm" variant="ghost" onClick={() => setShowNewAppt(false)}>Cancel</Button>
            <Button size="sm" onClick={createAppointment} disabled={savingAppt}>{savingAppt ? 'Creating...' : 'Create'}</Button>
          </div>
        </Card>
      )}

      {appts.length === 0 && !showNewAppt ? (
        <Card><CardContent className="p-8 text-center text-sm text-muted-foreground">No appointments for this patient.</CardContent></Card>
      ) : (
        <div className="space-y-2">
          {appts.map(appt => (
            <Card key={appt.id}>
              <CardContent className="p-4 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="text-center min-w-[70px]">
                    <p className="text-xs font-medium">{format(new Date(appt.appointment_date), 'dd/MM/yyyy')}</p>
                    <p className="text-sm font-mono font-bold">{appt.start_time?.slice(0, 5)}</p>
                  </div>
                  <div>
                    <p className="text-sm font-medium capitalize">{appt.type}</p>
                    <p className="text-xs text-muted-foreground">
                      Dr. {profiles[appt.provider_id] || appt.provider_name || 'Unknown'}
                      {appt.room ? ` • Room ${appt.room}` : ''}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Badge className={`text-[10px] ${STATUS_COLORS[appt.status] || 'bg-muted'}`}>{appt.status.replace('_', ' ')}</Badge>
                  <Button size="sm" className="text-xs" onClick={() => navigate(`/visit/${appt.id}`)}>Open visit</Button>
                  {appt.status === 'checked_in' && (
                    <Button size="sm" variant="outline" className="text-xs" onClick={() => updateStatus(appt.id, 'in_progress')}>Start</Button>
                  )}
                  {appt.status === 'in_progress' && (
                    <Button size="sm" variant="outline" className="text-xs" onClick={() => updateStatus(appt.id, 'completed')}>Complete</Button>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}