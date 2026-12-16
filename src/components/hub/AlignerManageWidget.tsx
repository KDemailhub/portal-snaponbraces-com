/**
 * AlignerManageWidget — manage one or more active aligner treatments per patient.
 *
 * - Patient name shown prominently in the header.
 * - When a patient has BOTH arches active (separate treatments), an arch switcher
 *   lets the doctor flip between Upper and Lower without leaving the widget.
 * - Per-row Confirm / Backtrack (-1) / Fast-track (+1) buttons each open an inline
 *   action panel where the user can attach files and add a note before saving.
 * - Team tab and Messages tab unchanged.
 */
import { useEffect, useMemo, useState } from 'react';
import { uploadAsset, linkAssetTo } from '@/services/assets';
import { useNavigate } from '@/lib/router-compat';
import { Loader2, CheckCircle2, ChevronLeft, ChevronRight, MessageSquare, Save, Paperclip, X as XIcon, FileText, RefreshCw, Archive, Link2, Image as ImageIcon, ExternalLink, CalendarCog, PauseCircle, PlayCircle, Ban } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from '@/components/ui/dialog';
import AlignerProgressRing from '@/components/aligner/AlignerProgressRing';
import { confirmChangeDoctor, getTreatment, listChanges, listActiveTreatments, listAllTreatments, updateTeam,
  adjustSchedule, adjustDueDate, supersedeTreatment, latestPlanForPatient, linkPlanToTreatment, listPlansForPatient, listTreatmentAssets,
  pauseTreatment, resumeTreatment, cancelTreatment,
  type AlignerChange, type AlignerTreatment } from '@/services/aligner';
import ReasonDialog from '@/components/ReasonDialog';
import { logStateChange } from '@/lib/state-change';
import { notify } from '@/lib/notify';
import { loadAssignableProfiles, type AssigneeOption } from '@/lib/assignee-options';
import { useAuth } from '@/hooks/useAuth';
import { useUserScope } from '@/hooks/useUserScope';
import { usePermissions } from '@/hooks/usePermissions';
import { useRole } from '@/hooks/useRole';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { friendlyUploadError, snapshotPickedFile } from '@/lib/upload-errors';
import type { WidgetProps } from '@/lib/intent-registry';
import AlignerOverdueBadge from '@/components/aligner/AlignerOverdueBadge';
import PhotoLink from '@/components/aligner/PhotoLink';
import { SignedLink } from '@/components/SignedImage';
import PendingFilePreview from '@/components/PendingFilePreview';

type ActionKind = 'confirm' | 'back' | 'forward' | 'adjust';
const ARCH_LABEL: Record<string, string> = { upper: 'Upper arch', lower: 'Lower arch', both: 'Both arches' };

export default function AlignerManageWidget({ entities = {}, onDone }: WidgetProps) {
  const e = entities as Record<string, unknown>;
  const { user } = useAuth();
  const { isAdmin } = useUserScope();
  const { role, isPatient, isDoctor, isCoordinator } = useRole();
  const navigate = useNavigate();

  // Capability matrix
  const { can } = usePermissions();
  const canManageSchedule = isAdmin || can('aligner_tracking', 'edit');
  const canManageTeam = canManageSchedule;
  const canSendMessages = true; // patients and team can both message
  const canRefine = canManageSchedule;
  // Patients: confirm current OR backtrack -1 only. No fast-track, no schedule adjust, no team edit.
  const canConfirmAny = canManageSchedule;
  const canBacktrack = canManageSchedule || isPatient;
  const canFastTrack = canManageSchedule;
  const canPatientConfirm = isPatient;

  const [loading, setLoading] = useState(true);
  const [patientName, setPatientName] = useState<string>('');
  const [allTreatments, setAllTreatments] = useState<AlignerTreatment[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [changes, setChanges] = useState<AlignerChange[]>([]);
  const [profiles, setProfiles] = useState<AssigneeOption[]>([]);
  const [busy, setBusy] = useState<number | null>(null);
  const [savingTeam, setSavingTeam] = useState(false);
  const [messageBody, setMessageBody] = useState('');
  const [sending, setSending] = useState(false);

  // Adjust-schedule state
  const [adjTotal, setAdjTotal] = useState<number>(0);
  const [adjDays, setAdjDays] = useState<number>(0);
  const [adjReason, setAdjReason] = useState('');
  const [adjusting, setAdjusting] = useState(false);

  // Per-row action panel
  const [openAction, setOpenAction] = useState<{ n: number; kind: ActionKind } | null>(null);
  const [actionDate, setActionDate] = useState<string>(new Date().toISOString().slice(0, 10));
  const [actionNote, setActionNote] = useState('');
  const [actionFile, setActionFile] = useState<File | null>(null);

  // Team form state
  const [primaryDoctor, setPrimaryDoctor] = useState('');
  const [designer, setDesigner] = useState('');
  const [secondary, setSecondary] = useState<string[]>([]);

  // Plan link + refinement chain
  const [planName, setPlanName] = useState<string | null>(null);
  const [refinementCount, setRefinementCount] = useState<number>(0);

  // Refinement dialog state
  const [refineOpen, setRefineOpen] = useState(false);
  const [refineTotal, setRefineTotal] = useState<number>(0);
  const [refineDays, setRefineDays] = useState<number>(14);
  const [refineReason, setRefineReason] = useState<string>('refinement');
  const [refinePlanId, setRefinePlanId] = useState<string | null>(null);
  const [refinePlanName, setRefinePlanName] = useState<string | null>(null);
  const [refining, setRefining] = useState(false);

  // Lifecycle action (pause/resume/cancel) — opens shared ReasonDialog
  const [lifecycleAction, setLifecycleAction] = useState<'pause' | 'resume' | 'cancel' | null>(null);

  // Plan link / change dialog
  const [planDialogOpen, setPlanDialogOpen] = useState(false);
  const [planOptions, setPlanOptions] = useState<Array<{ id: string; plan_name: string; status: string | null }>>([]);
  const [pickedPlanId, setPickedPlanId] = useState<string | null>(null);
  const [savingLink, setSavingLink] = useState(false);

  // Attachments + history state
  const [treatmentAssets, setTreatmentAssets] = useState<Array<{ id: string; file_url: string; original_name: string | null; file_type: string | null; created_at: string; tags: string[] | null }>>([]);
  const [historyOpenId, setHistoryOpenId] = useState<string | null>(null);
  const [historyChanges, setHistoryChanges] = useState<AlignerChange[]>([]);
  const [historyPlanName, setHistoryPlanName] = useState<string | null>(null);

  // Adjusted stages — set of aligner_numbers whose due_date was manually moved.
  // Populated from edit_history (entity_type='aligner_change', field_name='aligner_<n>_due_date').
  const [adjustedStages, setAdjustedStages] = useState<Set<number>>(new Set());

  // Active treatments only — drives the arch switcher and main view
  const treatments = useMemo(
    () => allTreatments.filter((t) => t.status === 'active'),
    [allTreatments]
  );
  const archivedTreatments = useMemo(
    () => allTreatments.filter((t) => t.status !== 'active'),
    [allTreatments]
  );

  const treatment = useMemo(
    () => treatments.find((t) => t.id === activeId) ?? null,
    [treatments, activeId]
  );

  const [accessDenied, setAccessDenied] = useState(false);

  // Initial load — patient-scope guard: refuse to render foreign patient data
  useEffect(() => {
    (async () => {
      setLoading(true);
      try {
        let list: AlignerTreatment[] = [];
        let pid = '';
        if (typeof e.treatment_id === 'string') {
          const t = await getTreatment(e.treatment_id);
          if (t) { list = [t]; pid = t.patient_id; }
        } else if (e.patient_id) {
          pid = String(e.patient_id);
          // Fetch ALL (active + superseded + completed + paused) so the user can see history
          list = await listAllTreatments(pid);
        }
        // RBAC guard: a patient must have this patient_id in their assignments
        if (isPatient && pid && user?.id) {
          const { data: a } = await supabase.from('user_assignments').select('id')
            .eq('user_id', user.id).eq('assignment_type', 'patient').eq('assignment_value', pid).maybeSingle();
          if (!a) { setAccessDenied(true); return; }
        }
        setAllTreatments(list);
        const firstActive = list.find((t) => t.status === 'active');
        setActiveId(firstActive?.id ?? list[0]?.id ?? null);
        if (pid) {
          const { data: pat } = await supabase.from('patients').select('patient_name').eq('id', pid).maybeSingle();
          setPatientName(pat?.patient_name ?? '');
        }
      } finally { setLoading(false); }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Load changes whenever active treatment changes
  useEffect(() => {
    if (!treatment) { setChanges([]); setPlanName(null); setRefinementCount(0); setTreatmentAssets([]); setAdjustedStages(new Set()); return; }
    listChanges(treatment.id).then(setChanges).catch(() => setChanges([]));
    listTreatmentAssets(treatment.id).then((rows) => setTreatmentAssets(rows as never)).catch(() => setTreatmentAssets([]));
    // Pull manual-adjust history for this treatment so we can flag deviated rows
    supabase.from('edit_history')
      .select('field_name')
      .eq('entity_type', 'aligner_change')
      .eq('entity_id', treatment.id)
      .like('field_name', 'aligner_%_due_date')
      .then(({ data }) => {
        const set = new Set<number>();
        (data ?? []).forEach((row: { field_name: string }) => {
          const m = row.field_name.match(/^aligner_(\d+)_due_date$/);
          if (m) set.add(parseInt(m[1], 10));
        });
        setAdjustedStages(set);
      });
    setPrimaryDoctor(treatment.primary_doctor_id ?? '');
    setDesigner(treatment.assigned_designer_id ?? '');
    setSecondary(treatment.secondary_user_ids ?? []);
    setAdjTotal(treatment.total_aligners);
    setAdjDays(treatment.days_per_aligner);
    setAdjReason('');
    setRefineTotal(treatment.total_aligners);
    setRefineDays(treatment.days_per_aligner);
    setRefinePlanId(treatment.plan_id ?? null);
    setPickedPlanId(treatment.plan_id ?? null);

    // Load linked plan name
    if (treatment.plan_id) {
      supabase.from('treatment_plans').select('plan_name').eq('id', treatment.plan_id).maybeSingle()
        .then(({ data }) => setPlanName((data as { plan_name?: string } | null)?.plan_name ?? null));
    } else {
      setPlanName(null);
    }
    // Refinement chain count: only past superseded series for the same arch (excludes paused/cancelled).
    supabase.from('aligner_treatments')
      .select('id', { count: 'exact', head: true })
      .eq('patient_id', treatment.patient_id).eq('arch', treatment.arch)
      .eq('status', 'superseded')
      .neq('id', treatment.id)
      .then(({ count }) => setRefinementCount(count ?? 0));
  }, [treatment]);

  // Load plan candidates once per patient (for the link dialog)
  useEffect(() => {
    if (!treatment?.patient_id) return;
    listPlansForPatient(treatment.patient_id).then(setPlanOptions).catch(() => setPlanOptions([]));
  }, [treatment?.patient_id]);

  useEffect(() => {
    loadAssignableProfiles(user?.id, isAdmin).then(setProfiles).catch(() => setProfiles([]));
  }, [user?.id, isAdmin]);

  const profileLabel = (id: string) => {
    const p = profiles.find((x) => x.user_id === id);
    return p?.display_name || p?.email || id.slice(0, 8);
  };

  const openActionPanel = (n: number, kind: ActionKind) => {
    setOpenAction({ n, kind });
    if (kind === 'adjust') {
      // Default to the stage's existing due date so the user only changes what they intend to change.
      const row = changes.find((c) => c.aligner_number === n);
      setActionDate(row?.due_date ?? new Date().toISOString().slice(0, 10));
    } else {
      setActionDate(new Date().toISOString().slice(0, 10));
    }
    setActionNote('');
    setActionFile(null);
  };

  const submitAction = async () => {
    if (!treatment || !openAction) return;
    const { n, kind } = openAction;

    // Manual adjust requires a reason — it's a clinical decision and must be auditable in chat.
    if (kind === 'adjust' && !actionNote.trim()) {
      toast.error('A reason is required when adjusting a stage date');
      return;
    }

    setBusy(n);
    try {
      // 1. Optional attachment upload to assets bucket (skipped for adjust — adjust is a date-only edit)
      let photoUrl: string | null = null;
      if (actionFile && kind !== 'adjust') {
        const up = await uploadAsset(actionFile, {
          context: 'progress',
          caseId: treatment.patient_id,
          folder: `aligners/${treatment.id}`,
          tags: ['aligner', `aligner-${n}`],
          category: 'Aligner',
        });
        photoUrl = up.file_url;
        await linkAssetTo(up.asset_id, 'generic', treatment.id);
      }

      // 2. Apply the action
      if (kind === 'adjust') {
        // Manual date shift — does NOT confirm the stage. Future stages slide by the same delta.
        await adjustDueDate(treatment.id, n, actionDate, actionNote.trim());
      } else {
        // Confirm / Backtrack / Fast-track — re-baseline series via existing RPC
        await confirmChangeDoctor(treatment.id, n, actionDate);
        // Patch the change row with note + photo
        if (actionNote || photoUrl) {
          const patch: Record<string, string | null> = {};
          if (actionNote) patch.notes = actionNote;
          if (photoUrl) patch.photo_url = photoUrl;
          await supabase.from('aligner_changes').update(patch as never)
            .eq('treatment_id', treatment.id).eq('aligner_number', n);
        }
      }

      // 3. Post the reason / note to the patient's chat history so the team sees the rationale.
      const archLabel = ARCH_LABEL[treatment.arch] ?? treatment.arch;
      const verb = kind === 'back' ? 'Backtracked' : kind === 'forward' ? 'Fast-tracked' : kind === 'adjust' ? 'Adjusted' : 'Confirmed';
      const recipients = Array.from(new Set([
        treatment.primary_doctor_id, treatment.assigned_designer_id, ...(treatment.secondary_user_ids ?? []),
      ].filter((x): x is string => !!x && x !== user?.id)));

      const chatSubject = `${archLabel} · Aligner #${n} ${verb.toLowerCase()}`;
      const chatBody = kind === 'adjust'
        ? `Stage #${n} due date moved to ${actionDate}. Reason: ${actionNote.trim()}`
        : `${verb} on ${actionDate}${actionNote ? ` — ${actionNote}` : ''}`;

      // Always log to patient chat hub so it's discoverable in the timeline
      await supabase.from('communications').insert({
        sender_id: user?.id ?? '', sender_name: user?.email ?? 'User',
        case_id: treatment.patient_id,
        subject: chatSubject, message: chatBody, content: chatBody,
        recipient_ids: recipients,
        related_id: treatment.id, related_type: 'aligner_treatment',
        type: 'internal',
      } as never);

      // 4. Notify the team
      if (recipients.length) {
        await notify({
          eventType: 'aligner_team_update',
          placeholders: {
            patient_name: patientName || 'Patient',
            title: `${patientName || 'Patient'}: aligner #${n} ${verb.toLowerCase()}`,
            body: chatBody,
          },
          link: `/patient/${treatment.patient_id}?tab=aligners`,
          to: { userIds: recipients },
        });
      }
      toast.success(`Aligner #${n} ${verb.toLowerCase()}`);
      setOpenAction(null);
      const fresh = await listChanges(treatment.id);
      setChanges(fresh);
      // Reload aligner-tagged assets so the Attachments tab reflects new uploads immediately
      listTreatmentAssets(treatment.id).then((rows) => setTreatmentAssets(rows as never)).catch(() => {});
      const t = await getTreatment(treatment.id);
      if (t) setAllTreatments(allTreatments.map((x) => (x.id === t.id ? t : x)));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed');
    } finally { setBusy(null); }
  };

  const onSaveTeam = async () => {
    if (!treatment) return;
    setSavingTeam(true);
    try {
      const updated = await updateTeam(treatment.id, {
        primary_doctor_id: primaryDoctor || null,
        assigned_designer_id: designer || null,
        secondary_user_ids: secondary,
      });
      setAllTreatments(allTreatments.map((x) => (x.id === updated.id ? updated : x)));
      toast.success('Team updated');
    } catch (err) { toast.error(err instanceof Error ? err.message : 'Failed'); }
    finally { setSavingTeam(false); }
  };

  const onSendMessage = async () => {
    if (!treatment || !messageBody.trim()) return;
    setSending(true);
    try {
      const recipients = Array.from(new Set([
        treatment.primary_doctor_id, treatment.assigned_designer_id, ...(treatment.secondary_user_ids ?? []),
      ].filter((x): x is string => !!x && x !== user?.id)));
      const subject = `${patientName || 'Patient'} · ${ARCH_LABEL[treatment.arch] ?? treatment.arch} · Aligner #${treatment.current_aligner_number}/${treatment.total_aligners}`;
      const { data: inserted, error } = await supabase.from('communications').insert({
        sender_id: user?.id ?? '', sender_name: user?.email ?? 'User',
        case_id: treatment.patient_id,
        subject, message: messageBody, content: messageBody,
        recipient_ids: recipients,
        related_id: treatment.id, related_type: 'aligner_treatment',
        type: 'internal',
      } as never).select('id').single();
      if (error) throw error;
      if (inserted?.id) {
        try {
          const { notifyCommunicationActivity } = await import('@/lib/communication-activity.functions');
          await notifyCommunicationActivity({ data: { communicationId: inserted.id } });
        } catch { toast.info('Message saved, but some alerts could not be sent.'); }
      }
      toast.success('Message sent to team');
      setMessageBody('');
    } catch (err) { toast.error(err instanceof Error ? err.message : 'Failed'); }
    finally { setSending(false); }
  };

  const nextDue = useMemo(() => changes.find((c) => !c.confirmed_at) ?? null, [changes]);

  const openRefineDialog = async () => {
    if (!treatment) return;
    setRefineTotal(treatment.total_aligners);
    setRefineDays(treatment.days_per_aligner);
    setRefineReason('refinement');
    setRefinePlanId(treatment.plan_id ?? null);
    setRefinePlanName(planName);
    // Suggest the latest plan for this patient
    try {
      const latest = await latestPlanForPatient(treatment.patient_id);
      if (latest && !treatment.plan_id) {
        setRefinePlanId(latest.id);
        setRefinePlanName(latest.plan_name);
      }
    } catch { /* non-blocking */ }
    setRefineOpen(true);
  };

  const submitRefinement = async () => {
    if (!treatment) return;
    if (refineTotal < 1 || refineDays < 1) { toast.error('Total and days must be at least 1'); return; }
    setRefining(true);
    try {
      const newId = await supersedeTreatment({
        old_id: treatment.id,
        new_total: refineTotal,
        new_days: refineDays,
        new_plan_id: refinePlanId,
        reason: refineReason,
      });
      // Notify team about the refinement
      const recipients = Array.from(new Set([
        treatment.primary_doctor_id, treatment.assigned_designer_id, ...(treatment.secondary_user_ids ?? []),
      ].filter((x): x is string => !!x && x !== user?.id)));
      if (recipients.length) {
        await notify({
          eventType: 'aligner_team_update',
          placeholders: {
            patient_name: patientName || 'Patient',
            title: `${patientName || 'Patient'}: ${ARCH_LABEL[treatment.arch] ?? treatment.arch} refinement started`,
            body: `${refineReason} — new series of ${refineTotal} stages every ${refineDays}d`,
          },
          link: `/patient/${treatment.patient_id}?tab=aligners`,
          to: { userIds: recipients },
        });
      }
      toast.success('Refinement series started');
      setRefineOpen(false);
      // Reload all (so the just-superseded series shows up under History)
      const fresh = await listAllTreatments(treatment.patient_id);
      setAllTreatments(fresh);
      setActiveId(newId ?? fresh.find((t) => t.status === 'active')?.id ?? null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Refinement failed');
    } finally {
      setRefining(false);
    }
  };

  // Link / change / clear the workbench plan attached to this treatment
  const submitPlanLink = async () => {
    if (!treatment) return;
    setSavingLink(true);
    try {
      await linkPlanToTreatment(treatment.id, pickedPlanId);
      const t = await getTreatment(treatment.id);
      if (t) setAllTreatments(allTreatments.map((x) => (x.id === t.id ? t : x)));
      toast.success(pickedPlanId ? 'Plan linked' : 'Plan link removed');
      setPlanDialogOpen(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to update link');
    } finally { setSavingLink(false); }
  };

  // Open archived series detail (changes list + linked plan label)
  const openHistory = async (t: AlignerTreatment) => {
    setHistoryOpenId(t.id);
    setHistoryChanges([]);
    setHistoryPlanName(null);
    const [chs, pl] = await Promise.all([
      listChanges(t.id),
      t.plan_id
        ? supabase.from('treatment_plans').select('plan_name').eq('id', t.plan_id).maybeSingle()
        : Promise.resolve({ data: null }),
    ]);
    setHistoryChanges(chs);
    setHistoryPlanName((pl?.data as { plan_name?: string } | null)?.plan_name ?? null);
  };

  if (loading) return <div className="flex items-center justify-center py-8 text-muted-foreground">
    <Loader2 className="h-4 w-4 animate-spin mr-2" />Loading…</div>;
  if (accessDenied) return (
    <div className="p-4 text-sm rounded border border-destructive/30 bg-destructive/5 text-destructive">
      You don't have access to this patient's aligner treatment.
    </div>
  );
  if (treatments.length === 0) return (
    <div className="text-sm text-muted-foreground space-y-2">
      <p>No active aligner treatment found for {patientName || 'this patient'}.</p>
      <p className="text-xs">Use <strong>Start Aligners</strong> from Search &amp; Ask to begin tracking.</p>
    </div>
  );
  if (!treatment) return null;

  return (
    <div className="space-y-4">
      {/* Patient + arch header — colour band per arch for at-a-glance safety */}
      <div className={`flex flex-col gap-3 rounded-lg border bg-card p-3 sm:p-4 border-l-4 ${treatment.arch === 'upper' ? 'border-l-sky-500' : treatment.arch === 'lower' ? 'border-l-amber-500' : 'border-l-primary'}`}>
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div>
            <p className="text-xs uppercase tracking-wider text-muted-foreground">Patient</p>
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-base sm:text-lg font-semibold">{patientName || 'Unknown patient'}</h3>
              {treatment?.patient_id && <AlignerOverdueBadge patientId={treatment.patient_id} />}
            </div>
          </div>
          {treatments.length > 1 && (
            <div className="flex items-center gap-1 rounded-md border p-1 bg-muted/40">
              {treatments.map((t) => (
                <Button
                  key={t.id}
                  size="sm"
                  variant={t.id === activeId ? 'default' : 'ghost'}
                  className="h-7 px-3 text-xs"
                  onClick={() => setActiveId(t.id)}
                >
                  {ARCH_LABEL[t.arch] ?? t.arch}
                </Button>
              ))}
            </div>
          )}
        </div>

        <div className="flex items-center gap-4">
          <AlignerProgressRing
            current={treatment.current_aligner_number}
            total={treatment.total_aligners}
            label={treatment.arch}
            tone={nextDue && nextDue.due_date < new Date().toISOString().slice(0, 10) ? 'destructive' : 'primary'}
          />
          <div className="flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <Badge variant="outline">{treatment.status}</Badge>
              <Badge variant="secondary">{ARCH_LABEL[treatment.arch] ?? treatment.arch}</Badge>
              <Badge variant="secondary">Every {treatment.days_per_aligner}d</Badge>
              {planName ? (
                <Badge variant="outline" className="cursor-pointer gap-1 hover:bg-accent"
                  onClick={() => treatment.plan_id && navigate(`/patient/${treatment.patient_id}?tab=workbench&plan=${treatment.plan_id}`)}
                  title="Open source plan">
                  <FileText className="h-3 w-3" /> Plan: {planName}
                </Badge>
              ) : (
                canManageSchedule && (
                  <Badge variant="outline" className="cursor-pointer gap-1 hover:bg-accent border-dashed"
                    onClick={() => setPlanDialogOpen(true)} title="Link a treatment plan">
                    <Link2 className="h-3 w-3" /> Link plan
                  </Badge>
                )
              )}
              {planName && canManageSchedule && (
                <Button size="sm" variant="ghost" className="h-5 px-1 text-[10px]"
                  onClick={() => setPlanDialogOpen(true)}>Change</Button>
              )}
              {refinementCount > 0 && (
                <Badge variant="outline">Refinement #{refinementCount + 1}</Badge>
              )}
              {(() => {
                const dev = changes.filter((c) => c.confirmed_at && new Date(c.confirmed_at).toISOString().slice(0,10) !== c.due_date).length;
                const adj = adjustedStages.size;
                if (dev + adj === 0) return null;
                return (
                  <Badge variant="outline" className="border-info/30 text-info" title="Stages where the patient deviated from schedule, or staff manually moved a date">
                    {dev > 0 && `${dev} deviated`}{dev > 0 && adj > 0 && ' · '}{adj > 0 && `${adj} adjusted`}
                  </Badge>
                );
              })()}
              {nextDue && <span className="text-xs text-muted-foreground">Next due: {nextDue.due_date}</span>}
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              Started {treatment.start_date} · {treatment.current_aligner_number} of {treatment.total_aligners}
            </p>
          </div>
          <div className="flex items-center gap-1 flex-wrap">
            {canManageSchedule && treatment.status === 'active' && (
              <Button size="sm" variant="outline" onClick={() => setLifecycleAction('pause')} title="Pause this treatment (requires reason)">
                <PauseCircle className="h-3.5 w-3.5 mr-1" /> Pause
              </Button>
            )}
            {canManageSchedule && treatment.status === 'paused' && (
              <Button size="sm" variant="outline" onClick={() => setLifecycleAction('resume')} title="Resume this treatment (requires reason)">
                <PlayCircle className="h-3.5 w-3.5 mr-1" /> Resume
              </Button>
            )}
            {canManageSchedule && (treatment.status === 'active' || treatment.status === 'paused') && (
              <Button size="sm" variant="outline" className="text-destructive border-destructive/30 hover:bg-destructive/10" onClick={() => setLifecycleAction('cancel')} title="Cancel this treatment (requires reason)">
                <Ban className="h-3.5 w-3.5 mr-1" /> Cancel
              </Button>
            )}
            {canRefine && (
              <Button size="sm" variant="outline" onClick={openRefineDialog} title="End this series and start a refinement">
                <RefreshCw className="h-3.5 w-3.5 mr-1" /> Start refinement
              </Button>
            )}
          </div>
        </div>
      </div>

      <Tabs defaultValue="schedule">
        <TabsList className="flex-wrap h-auto">
          <TabsTrigger value="schedule">Schedule</TabsTrigger>
          {canManageTeam && <TabsTrigger value="team">Team</TabsTrigger>}
          <TabsTrigger value="messages">Messages</TabsTrigger>
          <TabsTrigger value="attachments">
            Attachments {treatmentAssets.length > 0 && <Badge variant="secondary" className="ml-1 h-4 text-[10px]">{treatmentAssets.length}</Badge>}
          </TabsTrigger>
          {canManageSchedule && <TabsTrigger value="adjust">Adjust</TabsTrigger>}
          {archivedTreatments.length > 0 && (
            <TabsTrigger value="history">
              History <Badge variant="secondary" className="ml-1 h-4 text-[10px]">{archivedTreatments.length}</Badge>
            </TabsTrigger>
          )}
        </TabsList>

        {/* SCHEDULE */}
        <TabsContent value="schedule">
          <Card><CardContent className="p-0 max-h-[50vh] overflow-auto">
            <ul className="divide-y">
              {changes.map((c) => {
                const today = new Date().toISOString().slice(0, 10);
                const overdue = !c.confirmed_at && c.due_date < today;
                const isCurrent = c.aligner_number === treatment.current_aligner_number;
                // Deviation: confirmed earlier (fast) or later (back) than the originally-due date.
                const confirmedDate = c.confirmed_at ? new Date(c.confirmed_at).toISOString().slice(0, 10) : null;
                const deviationDays = confirmedDate
                  ? Math.round((new Date(confirmedDate).getTime() - new Date(c.due_date).getTime()) / 86400000)
                  : 0;
                const wasFast = deviationDays < 0; // confirmed before due
                const wasLate = deviationDays > 0; // confirmed after due
                const wasAdjusted = adjustedStages.has(c.aligner_number);
                // Patients: only confirm CURRENT or backtrack to current-1.
                const allowedConfirm = !c.confirmed_at && (
                  canConfirmAny
                    ? Math.abs(c.aligner_number - treatment.current_aligner_number) <= 2
                    : (canPatientConfirm && c.aligner_number === treatment.current_aligner_number)
                );
                const isBackTarget = c.aligner_number === treatment.current_aligner_number - 1 && canBacktrack;
                const isForwardTarget = c.aligner_number === treatment.current_aligner_number + 1 && canFastTrack;
                const rowOpen = openAction?.n === c.aligner_number;
                // Compose row tint: deviations win over the "current" highlight to make them obvious.
                const rowTint = wasLate ? 'bg-destructive/5 border-l-4 border-l-destructive'
                  : wasFast ? 'bg-warning border-l-4 border-l-amber-500'
                  : wasAdjusted ? 'bg-info border-l-4 border-l-sky-500'
                  : isCurrent ? 'bg-accent/40' : '';
                return (
                  <li key={c.id} className={rowTint}>
                    <div className="flex items-center gap-3 px-3 py-2 flex-wrap">
                      <div className="w-12 text-sm font-mono">#{c.aligner_number}</div>
                      <div className="flex-1 text-sm min-w-[140px]">
                        <span className={overdue ? 'text-destructive font-medium' : ''}>{c.due_date}</span>
                        {c.confirmed_at && (
                          <span className="ml-2 text-xs text-muted-foreground">
                            ✓ {new Date(c.confirmed_at).toISOString().slice(0, 10)} via {c.confirmed_via ?? '—'}
                          </span>
                        )}
                        {wasLate && (
                          <Badge variant="outline" className="ml-2 h-4 text-[10px] border-destructive/40 text-destructive">+{deviationDays}d late</Badge>
                        )}
                        {wasFast && (
                          <Badge variant="outline" className="ml-2 h-4 text-[10px] border-warning/30 text-warning">{deviationDays}d early</Badge>
                        )}
                        {wasAdjusted && !c.confirmed_at && (
                          <Badge variant="outline" className="ml-2 h-4 text-[10px] border-info/30 text-info">manually adjusted</Badge>
                        )}
                        {c.notes && <p className="text-xs text-muted-foreground italic mt-0.5 line-clamp-1">{c.notes}</p>}
                        {c.photo_url && <PhotoLink value={c.photo_url} />}
                      </div>
                      <div className="flex items-center gap-1">
                        {canBacktrack && (
                          <Button size="sm" variant="outline"
                            disabled={busy === c.aligner_number || !isBackTarget}
                            onClick={() => openActionPanel(c.aligner_number, 'back')}
                            title="Backtrack to this aligner">
                            <ChevronLeft className="h-3.5 w-3.5" />
                          </Button>
                        )}
                        <Button size="sm" disabled={busy === c.aligner_number || !allowedConfirm}
                          onClick={() => openActionPanel(c.aligner_number, 'confirm')}>
                          {busy === c.aligner_number ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                          <span className="ml-1 text-xs">Confirm</span>
                        </Button>
                        {canFastTrack && (
                          <Button size="sm" variant="outline"
                            disabled={busy === c.aligner_number || !isForwardTarget}
                            onClick={() => openActionPanel(c.aligner_number, 'forward')}
                            title="Fast-track to this aligner">
                            <ChevronRight className="h-3.5 w-3.5" />
                          </Button>
                        )}
                        {/* Manual date adjust — superior roles only, on ANY unconfirmed stage. */}
                        {canManageSchedule && !c.confirmed_at && (
                          <Button size="sm" variant="ghost"
                            disabled={busy === c.aligner_number}
                            onClick={() => openActionPanel(c.aligner_number, 'adjust')}
                            title="Manually move this stage's due date — interval to later stages stays the same">
                            <CalendarCog className="h-3.5 w-3.5" />
                          </Button>
                        )}
                      </div>
                    </div>
                    {rowOpen && (
                      <div className="px-3 pb-3 pt-1 space-y-2 bg-muted/30">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <div>
                            <Label className="text-xs">
                              {openAction.kind === 'back' ? 'Backtrack date'
                                : openAction.kind === 'forward' ? 'Fast-track date'
                                : openAction.kind === 'adjust' ? 'New due date'
                                : 'Change date'}
                            </Label>
                            <Input type="date" value={actionDate} onChange={(ev) => setActionDate(ev.target.value)} />
                            {openAction.kind === 'adjust' && (
                              <p className="text-[11px] text-muted-foreground mt-1">
                                All later unconfirmed stages will shift by the same number of days. The interval stays as set.
                              </p>
                            )}
                          </div>
                          {openAction.kind !== 'adjust' && (
                            <div>
                              <Label className="text-xs">Attach photo / scan (optional)</Label>
                              <div className="flex items-center gap-2">
                                <Input type="file" accept="image/*,.stl,.pdf"
                                  onChange={async (ev) => {
                                    const picked = ev.target.files?.[0] ?? null;
                                    ev.target.value = '';
                                    if (!picked) { setActionFile(null); return; }
                                    // The upload happens when the action is
                                    // saved, so copy the bytes at pick time.
                                    try { setActionFile(await snapshotPickedFile(picked)); }
                                    catch (err) { setActionFile(null); toast.error(friendlyUploadError(err, picked.name)); }
                                  }} />
                                {actionFile && (
                                  <PendingFilePreview file={actionFile} label="Preview" className="shrink-0 text-xs" />
                                )}
                                {actionFile && (
                                  <button type="button" onClick={() => setActionFile(null)}
                                    className="text-muted-foreground hover:text-foreground" aria-label="Remove file">
                                    <XIcon className="h-4 w-4" />
                                  </button>
                                )}
                              </div>
                            </div>
                          )}
                        </div>
                        <div>
                          <Label className="text-xs">
                            {openAction.kind === 'adjust' ? 'Reason (required)' : 'Note (optional)'}
                          </Label>
                          <Textarea rows={2} value={actionNote} onChange={(ev) => setActionNote(ev.target.value)}
                            placeholder={openAction.kind === 'back'
                              ? 'Why backtrack? e.g. fit issue, retainer not seating fully…'
                              : openAction.kind === 'forward'
                              ? 'Why fast-track? e.g. excellent fit, patient on travel…'
                              : openAction.kind === 'adjust'
                              ? 'Why move this date? e.g. patient travel, public holiday, clinic closed…'
                              : 'Anything to note about this change?'} />
                        </div>
                        <div className="flex justify-end gap-2">
                          <Button variant="ghost" size="sm" onClick={() => setOpenAction(null)}>Cancel</Button>
                          <Button size="sm" onClick={submitAction}
                            disabled={busy === c.aligner_number || (openAction.kind === 'adjust' && !actionNote.trim())}>
                            {busy === c.aligner_number ? <Loader2 className="h-3.5 w-3.5 mr-2 animate-spin" /> : <Paperclip className="h-3.5 w-3.5 mr-2" />}
                            Save & post to chat
                          </Button>
                        </div>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </CardContent></Card>
          <p className="text-xs text-muted-foreground mt-2">
            Backtrack/fast-track allowed within ±2 of the current aligner. Use the calendar icon to manually move any
            future stage to a new date — later stages slide together so the interval stays the same.
            Every change posts to the patient chat with the reason.
          </p>
        </TabsContent>

        {/* TEAM */}
        {canManageTeam && (
        <TabsContent value="team">
          <Card><CardContent className="p-4 space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <Label className="text-xs">Primary doctor</Label>
                <SearchableSelect
                  value={primaryDoctor || 'none'}
                  onValueChange={(v) => setPrimaryDoctor(v === 'none' ? '' : v)}
                  options={[
                    { value: "none", label: "— none —" },
                    ...profiles.map((p) => ({ value: p.user_id, label: String("p.display_name || p.email || p.user_id.slice(0, 8)") })),
                  ]}
                />
              </div>
              <div>
                <Label className="text-xs">Assigned designer</Label>
                <SearchableSelect
                  value={designer || 'none'}
                  onValueChange={(v) => setDesigner(v === 'none' ? '' : v)}
                  options={[
                    { value: "none", label: "— none —" },
                    ...profiles.map((p) => ({ value: p.user_id, label: String("p.display_name || p.email || p.user_id.slice(0, 8)") })),
                  ]}
                />
              </div>
            </div>
            <div>
              <Label className="text-xs">Secondary team</Label>
              <SearchableSelect
                value="__add__"
                onValueChange={(v) => {
                  if (v && v !== '__add__' && !secondary.includes(v)) setSecondary([...secondary, v]);
                }}
                placeholder="Add team member"
                searchPlaceholder="Search people…"
                options={[
                  { value: '__add__', label: 'Pick someone…', disabled: true },
                  ...profiles
                    .filter((p) => p.user_id !== primaryDoctor && !secondary.includes(p.user_id))
                    .map((p) => ({ value: p.user_id, label: p.display_name || p.email || p.user_id.slice(0, 8), keywords: p.email ?? '' })),
                ]}
              />
              {secondary.length > 0 && (
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {secondary.map((id) => (
                    <Badge key={id} variant="secondary" className="gap-1">
                      {profileLabel(id)}
                      <button onClick={() => setSecondary(secondary.filter((x) => x !== id))}>×</button>
                    </Badge>
                  ))}
                </div>
              )}
            </div>
            <Button onClick={onSaveTeam} disabled={savingTeam}>
              {savingTeam ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Save className="h-4 w-4 mr-2" />}
              Save team
            </Button>
          </CardContent></Card>
        </TabsContent>
        )}

        {/* ADJUST SCHEDULE */}
        {canManageSchedule && (
        <TabsContent value="adjust">
          <Card><CardContent className="p-4 space-y-3">
            <p className="text-xs text-muted-foreground">
              Change the total number of stages or days per stage mid-treatment. Already-confirmed stages are
              preserved; future due dates re-baseline from the last confirmed change (or the start date).
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <Label className="text-xs">Total aligners</Label>
                <Input type="number" min={1} max={200} value={adjTotal}
                  onChange={(ev) => setAdjTotal(Number(ev.target.value) || 0)} />
              </div>
              <div>
                <Label className="text-xs">Days per aligner</Label>
                <Input type="number" min={1} max={90} value={adjDays}
                  onChange={(ev) => setAdjDays(Number(ev.target.value) || 0)} />
              </div>
            </div>
            <div>
              <Label className="text-xs">Reason (recommended)</Label>
              <Textarea rows={2} value={adjReason} onChange={(ev) => setAdjReason(ev.target.value)}
                placeholder="e.g. patient travelling — extending interval to 21 days for next 4 stages" />
            </div>
            <div className="flex justify-end">
              <Button disabled={adjusting || !treatment ||
                (adjTotal === treatment.total_aligners && adjDays === treatment.days_per_aligner)}
                onClick={async () => {
                  if (!treatment) return;
                  setAdjusting(true);
                  try {
                    await adjustSchedule(treatment.id, adjTotal, adjDays, adjReason || undefined);
                    toast.success('Schedule adjusted');
                    const [t, fresh] = await Promise.all([getTreatment(treatment.id), listChanges(treatment.id)]);
                    if (t) setAllTreatments(allTreatments.map((x) => (x.id === t.id ? t : x)));
                    setChanges(fresh);
                  } catch (err) { toast.error(err instanceof Error ? err.message : 'Failed'); }
                  finally { setAdjusting(false); }
                }}>
                {adjusting ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Save className="h-4 w-4 mr-2" />}
                Apply changes
              </Button>
            </div>
          </CardContent></Card>
        </TabsContent>
        )}


        {/* MESSAGES */}
        <TabsContent value="messages">
          <Card><CardContent className="p-4 space-y-3">
            <Label className="text-xs">Send message about this aligner treatment</Label>
            <Textarea value={messageBody} onChange={(ev) => setMessageBody(ev.target.value)}
              placeholder="Quick update or question for the team…" rows={4} />
            <div className="flex justify-end">
              <Button onClick={onSendMessage} disabled={sending || !messageBody.trim()}>
                {sending ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <MessageSquare className="h-4 w-4 mr-2" />}
                Send to team
              </Button>
            </div>
          </CardContent></Card>
        </TabsContent>

        {/* ATTACHMENTS — aligner-tagged assets uploaded via Confirm/Backtrack/Fast-track panels */}
        <TabsContent value="attachments">
          <Card><CardContent className="p-4 space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-xs text-muted-foreground">
                Photos, scans and notes attached to aligner change events for this series.
                Files also appear in the patient's <button onClick={() => navigate(`/patient/${treatment.patient_id}?tab=assets`)} className="underline">Files tab</button> and
                {' '}<button onClick={() => navigate(`/assets`)} className="underline">All Files</button>.
              </p>
            </div>
            {treatmentAssets.length === 0 ? (
              <p className="text-sm text-muted-foreground">No attachments yet. Use the Confirm / Backtrack / Fast-track buttons on the Schedule tab to attach a photo or note.</p>
            ) : (
              <ul className="divide-y border rounded-md">
                {treatmentAssets.map((a) => (
                  <li key={a.id} className="flex items-center gap-3 p-2">
                    <ImageIcon className="h-4 w-4 text-muted-foreground shrink-0" />
                    <div className="flex-1 min-w-0">
                      <p className="text-sm truncate">{a.original_name || 'Attachment'}</p>
                      <p className="text-[11px] text-muted-foreground">
                        {new Date(a.created_at).toISOString().slice(0, 10)} · {(a.tags || []).join(', ')}
                      </p>
                    </div>
                    <SignedLink href={a.file_url}
                      className="text-xs underline inline-flex items-center gap-1">
                      Open <ExternalLink className="h-3 w-3" />
                    </SignedLink>
                  </li>
                ))}
              </ul>
            )}
            <p className="text-[11px] text-muted-foreground">
              Team chat for this series → use the <strong>Messages</strong> tab. All messages are also saved in the patient's chat hub with <code>aligner_treatment</code> context.
            </p>
          </CardContent></Card>
        </TabsContent>

        {/* HISTORY — superseded / completed / paused / cancelled series */}
        {archivedTreatments.length > 0 && (
        <TabsContent value="history">
          <Card><CardContent className="p-4 space-y-2">
            <p className="text-xs text-muted-foreground">
              Past series for this patient (refinements, completed, or cancelled). Click a row to view its stage-by-stage record.
            </p>
            <ul className="divide-y border rounded-md">
              {archivedTreatments.map((t) => (
                <li key={t.id} className="p-2 hover:bg-accent/40 cursor-pointer" onClick={() => openHistory(t)}>
                  <div className="flex items-center gap-2 flex-wrap">
                    <Badge variant="outline" className="capitalize">{t.status}</Badge>
                    <Badge variant="secondary">{ARCH_LABEL[t.arch] ?? t.arch}</Badge>
                    <span className="text-sm">{t.total_aligners} stages × {t.days_per_aligner}d</span>
                    <span className="text-xs text-muted-foreground">started {t.start_date}</span>
                    {t.plan_id && <Badge variant="outline" className="gap-1"><FileText className="h-3 w-3" />Plan linked</Badge>}
                    {t.notes && <span className="text-xs text-muted-foreground italic line-clamp-1">— {t.notes}</span>}
                  </div>
                </li>
              ))}
            </ul>
          </CardContent></Card>
        </TabsContent>
        )}
      </Tabs>

      {/* Plan link / change dialog */}
      <Dialog open={planDialogOpen} onOpenChange={setPlanDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{planName ? 'Change linked plan' : 'Link workbench plan'}</DialogTitle>
            <DialogDescription>
              Linking a plan lets the team see which feasibility this aligner series came from, and supports refinement chains.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Select value={pickedPlanId ?? 'none'} onValueChange={(v) => setPickedPlanId(v === 'none' ? null : v)}>
              <SelectTrigger><SelectValue placeholder="Select a plan…" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="none">— Not linked —</SelectItem>
                {planOptions.map((p) => (
                  <SelectItem key={p.id} value={p.id}>{p.plan_name}{p.status ? ` · ${p.status}` : ''}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            {planOptions.length === 0 && <p className="text-[11px] text-muted-foreground">No plans found for this patient yet.</p>}
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setPlanDialogOpen(false)} disabled={savingLink}>Cancel</Button>
            <Button onClick={submitPlanLink} disabled={savingLink}>
              {savingLink ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Link2 className="h-4 w-4 mr-2" />}
              Save link
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Archived series detail dialog */}
      <Dialog open={!!historyOpenId} onOpenChange={(o) => !o && setHistoryOpenId(null)}>
        <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Archive className="h-4 w-4" /> Archived aligner series
            </DialogTitle>
            <DialogDescription>Stage-by-stage record for this past series, including confirmed dates, notes and photos.</DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            {historyPlanName && (
              <p className="text-xs text-muted-foreground">Linked plan: <strong>{historyPlanName}</strong></p>
            )}
            {historyChanges.length === 0 ? (
              <p className="text-sm text-muted-foreground">Loading…</p>
            ) : (
              <ul className="divide-y border rounded-md">
                {historyChanges.map((c) => (
                  <li key={c.id} className="flex items-center gap-3 p-2 text-sm">
                    <span className="w-10 font-mono">#{c.aligner_number}</span>
                    <span className="flex-1">{c.due_date}</span>
                    {c.confirmed_at ? (
                      <Badge variant="outline" className="text-[10px]">✓ {new Date(c.confirmed_at).toISOString().slice(0, 10)}</Badge>
                    ) : (
                      <Badge variant="secondary" className="text-[10px]">pending</Badge>
                    )}
                    {c.notes && <span className="text-xs text-muted-foreground italic line-clamp-1 max-w-[40%]">{c.notes}</span>}
                    {c.photo_url && <PhotoLink value={c.photo_url} />}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Refinement dialog */}
      <Dialog open={refineOpen} onOpenChange={setRefineOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Start refinement · {ARCH_LABEL[treatment.arch] ?? treatment.arch}</DialogTitle>
            <DialogDescription>
              The current series will be marked superseded and a fresh series will start today for the same arch. Confirmed stages on the old series remain in history.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label className="text-xs">New total stages</Label>
                <Input type="number" min={1} max={200} value={refineTotal}
                  onChange={(ev) => setRefineTotal(Number(ev.target.value) || 0)} />
              </div>
              <div>
                <Label className="text-xs">Days per aligner</Label>
                <Input type="number" min={1} max={90} value={refineDays}
                  onChange={(ev) => setRefineDays(Number(ev.target.value) || 0)} />
              </div>
            </div>
            <div>
              <Label className="text-xs">Reason</Label>
              <Select value={refineReason} onValueChange={setRefineReason}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="refinement">Refinement</SelectItem>
                  <SelectItem value="replan">Re-plan</SelectItem>
                  <SelectItem value="mid-course correction">Mid-course correction</SelectItem>
                  <SelectItem value="fit issue">Fit issue / restart</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {refinePlanName && (
              <p className="text-xs text-muted-foreground">
                Linked plan: <strong>{refinePlanName}</strong>
              </p>
            )}
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setRefineOpen(false)} disabled={refining}>Cancel</Button>
            <Button onClick={submitRefinement} disabled={refining}>
              {refining ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <RefreshCw className="h-4 w-4 mr-2" />}
              Start refinement
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Lifecycle reason dialog — pause/resume/cancel all require an actor-tagged reason
          which is logged to the patient timeline + audit + team notifications via log_state_change. */}
      <ReasonDialog
        open={!!lifecycleAction}
        onOpenChange={(v) => { if (!v) setLifecycleAction(null); }}
        title={lifecycleAction === 'pause' ? 'Pause aligner treatment'
          : lifecycleAction === 'resume' ? 'Resume aligner treatment'
          : 'Cancel aligner treatment'}
        description="The reason will appear in the patient's timeline and notify the assigned team."
        presetReasons={lifecycleAction === 'pause'
          ? ['Patient travel', 'Fit issue', 'Awaiting refinement', 'Hygiene concern', 'Patient request']
          : lifecycleAction === 'resume'
          ? ['Patient returned', 'Issue resolved', 'Refinement received']
          : ['Patient discontinued', 'Treatment failed', 'Switched to refinement', 'Clinical decision']}
        confirmLabel={lifecycleAction === 'cancel' ? 'Cancel treatment' : lifecycleAction === 'pause' ? 'Pause' : 'Resume'}
        destructive={lifecycleAction === 'cancel'}
        onConfirm={async (reason) => {
          if (!treatment || !lifecycleAction) return;
          const oldStatus = treatment.status;
          const newStatus = lifecycleAction === 'pause' ? 'paused' : lifecycleAction === 'resume' ? 'active' : 'cancelled';
          if (lifecycleAction === 'pause') await pauseTreatment(treatment.id);
          else if (lifecycleAction === 'resume') await resumeTreatment(treatment.id);
          else await cancelTreatment(treatment.id);
          const recipients = [treatment.primary_doctor_id, treatment.assigned_designer_id, ...(treatment.secondary_user_ids ?? [])]
            .filter((x): x is string => !!x && x !== user?.id);
          await logStateChange({
            entity_type: 'aligner_treatment', entity_id: treatment.id, patient_id: treatment.patient_id,
            action: lifecycleAction === 'pause' ? 'Paused' : lifecycleAction === 'resume' ? 'Resumed' : 'Cancelled',
            reason, old_value: oldStatus, new_value: newStatus, recipients,
            link: `/patient/${treatment.patient_id}?tab=aligners`,
          });
          toast.success(`Treatment ${newStatus}`);
          const fresh = await listAllTreatments(treatment.patient_id);
          setAllTreatments(fresh);
        }}
      />
    </div>
  );
}
