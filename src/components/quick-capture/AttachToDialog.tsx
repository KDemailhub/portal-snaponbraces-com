/**
 * AttachToDialog — pick a destination for one or more captures.
 * Deterministic suggestions based on the suggested patient + labels + teeth.
 * Once the destination is picked, captures are flipped to status='attached'
 * with attached_to back-link, and an audit_logs row is written.
 *
 * Destinations covered:
 *   • asset            — adds row(s) to public.assets for the patient
 *   • finding          — creates a clinical_findings row aggregating teeth + text
 *   • case_request_new — creates a draft case_requests row
 *   • plan_section     — appends a 'note' section to a chosen treatment_plan
 *   • phase_note       — appends a communications row scoped to a chosen phase
 *   • communication    — appends a communications row to the patient timeline
 *   • invoice          — appends to invoice's items.attachments JSON for a chosen invoice
 *   • clinical_note    — creates a clinical_notes row (+ assets for media)
 *   • appointment      — appends to a chosen appointment's notes (opens the visit)
 *   • production_job   — appends to a chosen production job's notes
 */
import { useEffect, useMemo, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Loader2, Search, Stethoscope, FilePlus, FolderOpen, ClipboardList, FileText, MessageSquare, Layers, Receipt, NotebookPen, CalendarClock, Factory } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { logAction } from '@/lib/audit';
import { toast } from 'sonner';
import type { QuickCapture } from '@/hooks/useQuickCaptures';
import { useNavigate } from '@/lib/router-compat';
import { reprefixFileName } from '@/lib/capture-naming';

/** Ad-hoc payload (e.g. teeth picked in ToothChartSelector outside the inbox). */
export interface AdHocCapturePayload {
  teeth?: string[];
  body_text?: string;
  labels?: string[];
  suggested_patient_id?: string | null;
}

interface AttachToDialogProps {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  /** Existing capture rows from the inbox. Provide either this OR adHoc. */
  captures?: QuickCapture[];
  /** Ad-hoc one-shot payload (no row in quick_captures yet); skips status flip. */
  adHoc?: AdHocCapturePayload;
  onAttached: () => void;
}

interface PatientHit { id: string; patient_name: string; }

type Destination =
  | { kind: 'asset'; patient_id: string; patient_name: string }
  | { kind: 'case_request_new'; patient_id?: string; patient_name?: string }
  | { kind: 'finding'; patient_id: string; patient_name: string }
  | { kind: 'plan_section'; patient_id: string; patient_name: string; plan_id: string; plan_name: string }
  | { kind: 'phase_note'; patient_id: string; patient_name: string; phase_id: string; phase_name: string }
  | { kind: 'communication'; patient_id: string; patient_name: string }
  | { kind: 'invoice'; patient_id: string; patient_name: string; invoice_id: string; invoice_label: string }
  | { kind: 'clinical_note'; patient_id: string; patient_name: string }
  | { kind: 'appointment'; patient_id: string; patient_name: string; appointment_id: string; appointment_label: string }
  | { kind: 'production_job'; patient_id: string; patient_name: string; job_id: string; job_label: string };

interface PlanRow { id: string; plan_name: string }
interface PhaseRow { id: string; phase_name: string }
interface InvoiceRow { id: string; invoice_number: string | null; display_id: string | null }
interface AppointmentRow { id: string; appointment_date: string; start_time: string; type: string | null }
interface JobRow { id: string; display_id: string | null; job_type: string; current_stage: string | null }

export default function AttachToDialog({ open, onOpenChange, captures: capturesProp, adHoc, onAttached }: AttachToDialogProps) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [patientQuery, setPatientQuery] = useState('');
  const [hits, setHits] = useState<PatientHit[]>([]);
  const [busy, setBusy] = useState(false);

  // Synthesize a virtual capture row for ad-hoc payloads so the rest of the
  // flow (suggestions, finding aggregation, etc.) works unchanged.
  const captures = useMemo<QuickCapture[]>(() => {
    if (capturesProp && capturesProp.length) return capturesProp;
    if (!adHoc) return [];
    const teethSel = adHoc.teeth?.length
      ? [{ id: 'adhoc', teeth: adHoc.teeth, workType: 'Note', notes: '' }]
      : [];
    return [{
      id: 'adhoc',
      user_id: user?.id ?? '',
      body_text: adHoc.body_text ?? null,
      teeth: teethSel,
      captured_at: null,
      suggested_patient_id: adHoc.suggested_patient_id ?? null,
      labels: adHoc.labels ?? [],
      status: 'pending',
      attached_to: null,
      is_deleted: false,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      event_name: null,
      event_group_id: null,
      quick_capture_attachments: [],
    }];
  }, [capturesProp, adHoc, user?.id]);

  const isAdHoc = !capturesProp || capturesProp.length === 0;

  // Suggested patient = the one shared by all captures (or the first one set)
  const suggestedPatientId = useMemo(() => {
    const ids = Array.from(new Set(captures.map((c) => c.suggested_patient_id).filter(Boolean))) as string[];
    return ids.length === 1 ? ids[0] : null;
  }, [captures]);

  const [suggestedPatient, setSuggestedPatient] = useState<PatientHit | null>(null);

  // Sub-selection state for plan/phase/invoice destinations
  const [plans, setPlans] = useState<PlanRow[]>([]);
  const [phases, setPhases] = useState<PhaseRow[]>([]);
  const [invoices, setInvoices] = useState<InvoiceRow[]>([]);
  const [appointments, setAppointments] = useState<AppointmentRow[]>([]);
  const [jobs, setJobs] = useState<JobRow[]>([]);
  const [selectedPlanId, setSelectedPlanId] = useState<string>('');
  const [selectedPhaseId, setSelectedPhaseId] = useState<string>('');
  const [selectedInvoiceId, setSelectedInvoiceId] = useState<string>('');
  const [selectedAppointmentId, setSelectedAppointmentId] = useState<string>('');
  const [selectedJobId, setSelectedJobId] = useState<string>('');

  useEffect(() => {
    if (!open) {
      setPatientQuery(''); setHits([]); setSuggestedPatient(null);
      setPlans([]); setPhases([]); setInvoices([]); setAppointments([]); setJobs([]);
      setSelectedPlanId(''); setSelectedPhaseId(''); setSelectedInvoiceId('');
      setSelectedAppointmentId(''); setSelectedJobId('');
      return;
    }
    if (suggestedPatientId) {
      supabase.from('patients').select('id, patient_name').eq('id', suggestedPatientId).maybeSingle()
        .then(({ data }) => { if (data) setSuggestedPatient(data as PatientHit); });
    }
  }, [open, suggestedPatientId]);

  // Load plan/phase/invoice rows whenever the suggested patient changes
  useEffect(() => {
    if (!suggestedPatient) {
      setPlans([]); setPhases([]); setInvoices([]); setAppointments([]); setJobs([]); return;
    }
    let cancelled = false;
    (async () => {
      const [{ data: phaseData }, { data: invoiceData }, { data: apptData }, { data: jobData }] = await Promise.all([
        supabase.from('phases').select('id, phase_name').eq('patient_id', suggestedPatient.id).eq('is_deleted', false).order('phase_order'),
        supabase.from('invoices').select('id, invoice_number, display_id').eq('patient_id', suggestedPatient.id).eq('is_deleted', false).order('created_at', { ascending: false }).limit(20),
        supabase.from('appointments').select('id, appointment_date, start_time, type').eq('patient_id', suggestedPatient.id).eq('is_deleted', false).order('appointment_date', { ascending: false }).limit(20),
        supabase.from('production_jobs').select('id, display_id, job_type, current_stage').eq('patient_id', suggestedPatient.id).eq('is_deleted', false).order('created_at', { ascending: false }).limit(20),
      ]);
      if (cancelled) return;
      const phaseIds = (phaseData ?? []).map((p) => p.id);
      let planRows: PlanRow[] = [];
      if (phaseIds.length > 0) {
        const { data: planData } = await supabase
          .from('treatment_plans')
          .select('id, plan_name, phase_id')
          .in('phase_id', phaseIds)
          .eq('is_deleted', false)
          .order('created_at', { ascending: false });
        planRows = (planData ?? []) as PlanRow[];
      }
      if (cancelled) return;
      setPhases((phaseData ?? []) as PhaseRow[]);
      setPlans(planRows);
      setInvoices((invoiceData ?? []) as InvoiceRow[]);
      setAppointments((apptData ?? []) as AppointmentRow[]);
      setJobs((jobData ?? []) as JobRow[]);
    })();
    return () => { cancelled = true; };
  }, [suggestedPatient]);

  useEffect(() => {
    if (!open || !patientQuery.trim()) { setHits([]); return; }
    const t = setTimeout(async () => {
      const { data } = await supabase
        .from('patients').select('id, patient_name')
        .is('archived_at', null)
        .ilike('patient_name', `%${patientQuery}%`)
        .limit(8);
      setHits((data ?? []) as PatientHit[]);
    }, 200);
    return () => clearTimeout(t);
  }, [open, patientQuery]);

  // Smart suggestion chips: deterministic
  const allLabels = useMemo(() => {
    const s = new Set<string>();
    for (const c of captures) for (const l of c.labels ?? []) s.add(l);
    return s;
  }, [captures]);
  const hasTeeth = captures.some((c) => Array.isArray(c.teeth) && (c.teeth as unknown[]).length > 0);
  const hasMedia = captures.some((c) => (c.quick_capture_attachments?.length ?? 0) > 0);

  const suggestions: { label: string; icon: typeof Stethoscope; dest: Destination }[] = [];
  if (suggestedPatient) {
    if (hasTeeth) suggestions.push({
      label: `Create finding for ${suggestedPatient.patient_name}`,
      icon: Stethoscope,
      dest: { kind: 'finding', patient_id: suggestedPatient.id, patient_name: suggestedPatient.patient_name },
    });
    if (hasMedia || allLabels.has('xray') || allLabels.has('intraoral') || allLabels.has('stl')) {
      suggestions.push({
        label: `Add to ${suggestedPatient.patient_name}'s assets`,
        icon: FolderOpen,
        dest: { kind: 'asset', patient_id: suggestedPatient.id, patient_name: suggestedPatient.patient_name },
      });
    }
  }
  suggestions.push({
    label: 'Start a new case request',
    icon: FilePlus,
    dest: { kind: 'case_request_new', patient_id: suggestedPatient?.id, patient_name: suggestedPatient?.patient_name },
  });

  const flipToAttached = async (target: { type: string; id: string; label?: string }) => {
    if (isAdHoc) {
      // Ad-hoc payloads have no quick_captures row to flip. Audit only.
      if (user) {
        await logAction({
          action: 'Ad-hoc Attach',
          target_type: target.type,
          target_id: target.id,
          target_name: target.label ?? target.id,
          user_id: user.id,
          user_name: user.email ?? '',
          details: `Attached ad-hoc payload to ${target.type}: ${target.label ?? target.id}`,
        });
      }
      return;
    }
    const ids = captures.map((c) => c.id);
    const { error } = await supabase
      .from('quick_captures')
      .update({ status: 'attached', attached_to: target } as never)
      .in('id', ids);
    if (error) throw error;
    // Audit log per attach (Pass 6)
    if (user) {
      await logAction({
        action: 'Quick Capture Attached',
        target_type: target.type,
        target_id: target.id,
        target_name: target.label ?? target.id,
        user_id: user.id,
        user_name: user.email ?? '',
        details: `Attached ${ids.length} capture(s) to ${target.type}: ${target.label ?? target.id}`,
      });
    }
  };

  const aggregateAttachments = () =>
    captures.flatMap((c) => (c.quick_capture_attachments ?? []).map((a) => ({
      url: a.file_url, name: a.file_name ?? 'capture', type: a.file_type ?? '', size: a.file_size ?? null,
    })));

  const aggregateText = () =>
    captures.map((c) => c.body_text).filter(Boolean).join('\n\n');

  /**
   * Re-prefix already-uploaded capture media with the real project name.
   * Storage paths stay untouched (no re-upload) — only display names change,
   * on both the capture attachment rows and the underlying asset rows.
   */
  const reprefixCaptureMedia = async (patientName: string) => {
    const updates: { url: string; nextName: string }[] = [];
    for (const c of captures) {
      const series = (c.labels ?? []).find((l) => ['pre', 'post', 'mid', 'ortho', 'xray', 'scan'].includes(l)) ?? null;
      for (const a of c.quick_capture_attachments ?? []) {
        const nextName = reprefixFileName(a.file_name ?? 'capture', patientName, series);
        if (nextName && nextName !== a.file_name) updates.push({ url: a.file_url, nextName });
        await supabase.from('quick_capture_attachments').update({ file_name: nextName }).eq('id', a.id);
      }
    }
    for (const u of updates) {
      await supabase.from('assets').update({ original_name: u.nextName }).eq('file_url', u.url).is('case_id', null);
    }
    return updates;
  };

  const performAttach = async (dest: Destination) => {
    if (!user) return;
    setBusy(true);
    try {
      if (dest.kind === 'asset') {
        const allAtts = captures.flatMap((c) => (c.quick_capture_attachments ?? []).map((a) => ({ ...a, capture: c })));
        if (!allAtts.length && !captures.some((c) => c.body_text)) {
          toast.error('There is nothing here to attach as a file.');
          setBusy(false); return;
        }
        const rows = allAtts.map((a) => {
          const series = (a.capture.labels ?? []).find((l) => ['pre', 'post', 'mid', 'ortho', 'xray', 'scan'].includes(l)) ?? null;
          return {
            case_id: dest.patient_id,
            file_url: a.file_url,
            file_type: a.file_type ?? '',
            file_size: a.file_size ?? null,
            original_name: reprefixFileName(a.file_name ?? 'capture', dest.patient_name, series),
            category: (a.file_type ?? '').startsWith('image/') ? 'Image' : 'Document',
            tags: Array.from(new Set(['quick-capture', ...(a.capture.labels ?? [])])),
          };
        });
        if (rows.length) {
          const { error } = await supabase.from('assets').insert(rows);
          if (error) throw error;
        }
        await reprefixCaptureMedia(dest.patient_name);
        await flipToAttached({ type: 'asset', id: dest.patient_id, label: dest.patient_name });
        toast.success(`Attached to ${dest.patient_name}`);
        onAttached(); onOpenChange(false);
        navigate(`/patient/${dest.patient_id}`);
        return;
      }

      if (dest.kind === 'finding') {
        const teethSet = new Set<string>();
        const texts: string[] = [];
        for (const c of captures) {
          if (Array.isArray(c.teeth)) {
            for (const sel of c.teeth as { teeth?: string[] }[]) for (const t of sel.teeth ?? []) teethSet.add(t);
          }
          if (c.body_text) texts.push(c.body_text);
        }
        const attachmentList = aggregateAttachments();
        const { data: finding, error } = await supabase
          .from('clinical_findings')
          .insert({
            patient_id: dest.patient_id, provider_id: user.id,
            finding_description: texts.join('\n\n') || null,
            tooth_numbers: Array.from(teethSet),
            attachments: attachmentList as never,
            status: 'active', severity: 'moderate',
          } as never)
          .select('id').single();
        if (error) throw error;
        await flipToAttached({ type: 'finding', id: (finding as { id: string }).id, label: dest.patient_name });
        toast.success(`Created finding for ${dest.patient_name}`);
        onAttached(); onOpenChange(false);
        navigate(`/patient/${dest.patient_id}`);
        return;
      }

      if (dest.kind === 'case_request_new') {
        const attList = aggregateAttachments();
        const notes = aggregateText();
        const { data: cr, error } = await supabase
          .from('case_requests')
          .insert({
            user_id: user.id,
            patient_id: dest.patient_id ?? null,
            patient_name: dest.patient_name ?? 'Untitled patient',
            request_type: 'general', notes,
            attachments: attList as never, status: 'draft',
          } as never)
          .select('id').single();
        if (error) throw error;
        const crId = (cr as { id: string }).id;
        await flipToAttached({ type: 'case_request', id: crId, label: dest.patient_name ?? 'New request' });
        toast.success('Draft case request created');
        onAttached(); onOpenChange(false);
        navigate(`/case-submission/${crId}`);
        return;
      }

      if (dest.kind === 'plan_section') {
        // Append a 'note' section with body text + attachments JSON
        const text = aggregateText();
        const attList = aggregateAttachments();
        // Find next sort_order
        const { data: secs } = await supabase
          .from('plan_sections').select('sort_order').eq('plan_id', dest.plan_id)
          .order('sort_order', { ascending: false }).limit(1);
        const nextOrder = ((secs?.[0]?.sort_order as number | undefined) ?? 0) + 1;
        const { error } = await supabase.from('plan_sections').insert({
          plan_id: dest.plan_id,
          section_type: 'text',
          caption: text ? text.split('\n')[0].slice(0, 80) : 'Quick capture',
          data_json: { body: text, attachments: attList, source: 'quick_capture' } as never,
          sort_order: nextOrder,
        } as never);
        if (error) throw error;
        await flipToAttached({ type: 'plan_section', id: dest.plan_id, label: dest.plan_name });
        toast.success(`Added section to "${dest.plan_name}"`);
        onAttached(); onOpenChange(false);
        navigate(`/patient/${dest.patient_id}`);
        return;
      }

      if (dest.kind === 'phase_note') {
        const text = aggregateText() || 'Quick capture attached';
        const attList = aggregateAttachments();
        const { data: comm, error } = await supabase.from('communications').insert({
          sender_id: user.id, sender_name: user.email ?? null,
          case_id: dest.patient_id,
          subject: `Phase note · ${dest.phase_name}`,
          message: text, content: text,
          attachments: attList as never,
          related_id: dest.phase_id, related_type: 'phase',
          type: 'note',
        } as never).select('id').single();
        if (error) throw error;
        if (comm?.id) {
          try {
            const { notifyCommunicationActivity } = await import('@/lib/communication-activity.functions');
            await notifyCommunicationActivity({ data: { communicationId: comm.id } });
          } catch { toast.info('Note saved, but some alerts could not be sent.'); }
        }
        await flipToAttached({ type: 'phase_note', id: dest.phase_id, label: dest.phase_name });
        toast.success(`Note added to "${dest.phase_name}"`);
        onAttached(); onOpenChange(false);
        navigate(`/patient/${dest.patient_id}`);
        return;
      }

      if (dest.kind === 'communication') {
        const text = aggregateText() || 'Quick capture attached';
        const attList = aggregateAttachments();
        const { data: comm, error } = await supabase.from('communications').insert({
          sender_id: user.id, sender_name: user.email ?? null,
          case_id: dest.patient_id,
          subject: 'Quick capture',
          message: text, content: text,
          attachments: attList as never,
          related_id: dest.patient_id, related_type: 'patient',
          type: 'note',
        } as never).select('id').single();
        if (error) throw error;
        if (comm?.id) {
          try {
            const { notifyCommunicationActivity } = await import('@/lib/communication-activity.functions');
            await notifyCommunicationActivity({ data: { communicationId: comm.id } });
          } catch { toast.info('Post saved, but some alerts could not be sent.'); }
        }
        await flipToAttached({ type: 'communication', id: (comm as { id: string }).id, label: dest.patient_name });
        toast.success(`Posted to ${dest.patient_name}'s timeline`);
        onAttached(); onOpenChange(false);
        navigate(`/patient/${dest.patient_id}`);
        return;
      }

      if (dest.kind === 'clinical_note') {
        const text = aggregateText();
        const attList = aggregateAttachments();
        const { data: note, error } = await supabase
          .from('clinical_notes')
          .insert({
            patient_id: dest.patient_id,
            provider_id: user.id,
            note_type: 'quick_capture',
            objective: text || 'Quick capture attached',
          } as never)
          .select('id').single();
        if (error) throw error;
        // Media travels with the note so images stay viewable on the patient.
        if (attList.length) {
          const { error: aErr } = await supabase.from('assets').insert(attList.map((a) => ({
            case_id: dest.patient_id,
            file_url: a.url,
            file_type: a.type,
            file_size: a.size,
            original_name: reprefixFileName(a.name, dest.patient_name),
            category: a.type.startsWith('image/') ? 'Image' : 'Document',
            tags: ['quick-capture', 'clinical-note'],
          })));
          if (aErr) throw aErr;
        }
        await reprefixCaptureMedia(dest.patient_name);
        await flipToAttached({ type: 'clinical_note', id: (note as { id: string }).id, label: dest.patient_name });
        toast.success(`Clinical note created for ${dest.patient_name}`);
        onAttached(); onOpenChange(false);
        navigate(`/patient/${dest.patient_id}?tab=clinical`);
        return;
      }

      if (dest.kind === 'appointment') {
        const text = aggregateText() || 'Quick capture attached';
        const attList = aggregateAttachments();
        const { data: appt } = await supabase.from('appointments').select('notes').eq('id', dest.appointment_id).maybeSingle();
        const merged = [(appt?.notes as string | null) ?? '', `[Capture ${new Date().toLocaleString()}] ${text}`]
          .filter(Boolean).join('\n');
        const { error } = await supabase.from('appointments').update({ notes: merged } as never).eq('id', dest.appointment_id);
        if (error) throw error;
        if (attList.length) {
          const { error: aErr } = await supabase.from('assets').insert(attList.map((a) => ({
            case_id: dest.patient_id,
            file_url: a.url,
            file_type: a.type,
            file_size: a.size,
            original_name: a.name,
            category: a.type.startsWith('image/') ? 'Image' : 'Document',
            tags: ['quick-capture', 'visit'],
          })));
          if (aErr) throw aErr;
        }
        await flipToAttached({ type: 'appointment', id: dest.appointment_id, label: dest.appointment_label });
        toast.success(`Attached to visit ${dest.appointment_label}`);
        onAttached(); onOpenChange(false);
        navigate(`/visit/${dest.appointment_id}`);
        return;
      }

      if (dest.kind === 'production_job') {
        const text = aggregateText() || 'Quick capture attached';
        const attList = aggregateAttachments();
        const { data: job } = await supabase.from('production_jobs').select('notes').eq('id', dest.job_id).maybeSingle();
        const merged = [(job?.notes as string | null) ?? '', `[Capture ${new Date().toLocaleString()}] ${text}`]
          .filter(Boolean).join('\n');
        const { error } = await supabase.from('production_jobs').update({ notes: merged } as never).eq('id', dest.job_id);
        if (error) throw error;
        if (attList.length) {
          const { error: aErr } = await supabase.from('assets').insert(attList.map((a) => ({
            case_id: dest.patient_id,
            file_url: a.url,
            file_type: a.type,
            file_size: a.size,
            original_name: a.name,
            category: a.type.startsWith('image/') ? 'Image' : 'Document',
            tags: ['quick-capture', 'production'],
          })));
          if (aErr) throw aErr;
        }
        await flipToAttached({ type: 'production_job', id: dest.job_id, label: dest.job_label });
        toast.success(`Attached to job ${dest.job_label}`);
        onAttached(); onOpenChange(false);
        navigate(`/production/job/${dest.job_id}`);
        return;
      }

      if (dest.kind === 'invoice') {
        // Append attachments JSON onto the invoice's items array (last item) — non-destructive merge into a parallel attachments column via items
        const attList = aggregateAttachments();
        const text = aggregateText();
        // Read existing invoice items + presets_applied to merge attachments cleanly
        const { data: inv } = await supabase.from('invoices').select('items, presets_applied').eq('id', dest.invoice_id).maybeSingle();
        const presetsArr = Array.isArray(inv?.presets_applied) ? (inv!.presets_applied as unknown[]) : [];
        const newPresets = [...presetsArr, { type: 'quick_capture_attachment', text, attachments: attList, attached_at: new Date().toISOString() }];
        const { error } = await supabase.from('invoices').update({ presets_applied: newPresets as never } as never).eq('id', dest.invoice_id);
        if (error) throw error;
        await flipToAttached({ type: 'invoice', id: dest.invoice_id, label: dest.invoice_label });
        toast.success(`Attached to invoice ${dest.invoice_label}`);
        onAttached(); onOpenChange(false);
        navigate(`/billing/${dest.invoice_id}?view=true`);
        return;
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Attach failed';
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  };

  const pickPatient = (h: PatientHit) => {
    setSuggestedPatient(h); setHits([]); setPatientQuery(h.patient_name);
  };

  const selectedPlan = plans.find((p) => p.id === selectedPlanId);
  const selectedPhase = phases.find((p) => p.id === selectedPhaseId);
  const selectedInvoice = invoices.find((i) => i.id === selectedInvoiceId);
  const selectedAppointment = appointments.find((a) => a.id === selectedAppointmentId);
  const selectedJob = jobs.find((j) => j.id === selectedJobId);
  const apptLabel = (a: AppointmentRow) => `${a.appointment_date} ${String(a.start_time).slice(0, 5)}${a.type ? ` · ${a.type}` : ''}`;
  const jobLabel = (j: JobRow) => `${j.display_id || j.id.slice(0, 8)} · ${j.job_type}`;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Attach {isAdHoc ? 'selection' : (captures.length === 1 ? 'capture' : `${captures.length} captures`)} to…</DialogTitle>
          <DialogDescription>
            Pick a destination. Original media stays in your inbox for audit; status flips to &quot;attached&quot;.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="space-y-1">
            <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">Patient</span>
            {suggestedPatient ? (
              <div className="flex items-center gap-2 rounded-md border bg-muted/30 px-2 py-1.5 text-xs">
                <span className="font-medium flex-1 truncate">{suggestedPatient.patient_name}</span>
                <Button size="sm" variant="ghost" className="h-6 text-[10px]" onClick={() => { setSuggestedPatient(null); setPatientQuery(''); }}>change</Button>
              </div>
            ) : (
              <div className="relative">
                <Search className="absolute left-2 top-2 h-3 w-3 text-muted-foreground" />
                <Input value={patientQuery} onChange={(e) => setPatientQuery(e.target.value)} placeholder="Search patient…" className="pl-7 h-8 text-xs" />
                {hits.length > 0 && (
                  <div className="absolute z-10 mt-1 w-full rounded-md border bg-popover shadow-md max-h-48 overflow-auto">
                    {hits.map((h) => (
                      <button key={h.id} onClick={() => pickPatient(h)} className="block w-full text-left px-2 py-1.5 text-xs hover:bg-muted">
                        {h.patient_name}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {suggestions.length > 0 && (
            <div className="space-y-1">
              <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">Suggested</span>
              <div className="flex flex-wrap gap-1.5">
                {suggestions.map((s, i) => (
                  <Badge
                    key={i}
                    variant="outline"
                    className="cursor-pointer hover:bg-accent text-xs gap-1 px-2 py-1"
                    onClick={() => !busy && performAttach(s.dest)}
                  >
                    <s.icon className="h-3 w-3" />
                    {s.label}
                  </Badge>
                ))}
              </div>
            </div>
          )}

          <div className="space-y-1">
            <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">Where to add this</span>
            <ScrollArea className="max-h-72 rounded-md border">
              <div className="p-1 space-y-0.5">
                <Button
                  variant="ghost" className="w-full justify-start gap-2 h-8 text-xs" disabled={!suggestedPatient || busy}
                  onClick={() => suggestedPatient && performAttach({ kind: 'asset', patient_id: suggestedPatient.id, patient_name: suggestedPatient.patient_name })}
                >
                  <FolderOpen className="h-3.5 w-3.5" /> Add to patient files {suggestedPatient ? `(${suggestedPatient.patient_name})` : '— pick a patient'}
                </Button>
                <Button
                  variant="ghost" className="w-full justify-start gap-2 h-8 text-xs" disabled={!suggestedPatient || busy}
                  onClick={() => suggestedPatient && performAttach({ kind: 'finding', patient_id: suggestedPatient.id, patient_name: suggestedPatient.patient_name })}
                >
                  <Stethoscope className="h-3.5 w-3.5" /> Create Clinical Finding {suggestedPatient ? `for ${suggestedPatient.patient_name}` : ''}
                </Button>
                <Button
                  variant="ghost" className="w-full justify-start gap-2 h-8 text-xs" disabled={!suggestedPatient || busy}
                  onClick={() => suggestedPatient && performAttach({ kind: 'communication', patient_id: suggestedPatient.id, patient_name: suggestedPatient.patient_name })}
                >
                  <MessageSquare className="h-3.5 w-3.5" /> Post to project timeline
                </Button>
                <Button
                  variant="ghost" className="w-full justify-start gap-2 h-8 text-xs" disabled={!suggestedPatient || busy}
                  onClick={() => suggestedPatient && performAttach({ kind: 'clinical_note', patient_id: suggestedPatient.id, patient_name: suggestedPatient.patient_name })}
                >
                  <NotebookPen className="h-3.5 w-3.5" /> Create Clinical Note {suggestedPatient ? `for ${suggestedPatient.patient_name}` : ''}
                </Button>

                {/* Appointment / visit picker */}
                {suggestedPatient && appointments.length > 0 && (
                  <div className="flex items-center gap-1 px-1">
                    <CalendarClock className="h-3.5 w-3.5 text-muted-foreground" />
                    <SearchableSelect
                      value={selectedAppointmentId}
                      onValueChange={setSelectedAppointmentId}
                      options={appointments.map((a) => ({ value: a.id, label: apptLabel(a) }))}
                      placeholder="Attach to visit…"
                      searchPlaceholder="Search visits…"
                      className="h-7 text-xs flex-1"
                    />
                    <Button
                      size="sm" variant="outline" className="h-7 text-[10px]" disabled={!selectedAppointment || busy}
                      onClick={() => selectedAppointment && suggestedPatient && performAttach({
                        kind: 'appointment', patient_id: suggestedPatient.id, patient_name: suggestedPatient.patient_name,
                        appointment_id: selectedAppointment.id, appointment_label: apptLabel(selectedAppointment),
                      })}
                    >Attach</Button>
                  </div>
                )}

                {/* Production job picker */}
                {suggestedPatient && jobs.length > 0 && (
                  <div className="flex items-center gap-1 px-1">
                    <Factory className="h-3.5 w-3.5 text-muted-foreground" />
                    <SearchableSelect
                      value={selectedJobId}
                      onValueChange={setSelectedJobId}
                      options={jobs.map((j) => ({ value: j.id, label: jobLabel(j) }))}
                      placeholder="Attach to production job…"
                      searchPlaceholder="Search jobs…"
                      className="h-7 text-xs flex-1"
                    />
                    <Button
                      size="sm" variant="outline" className="h-7 text-[10px]" disabled={!selectedJob || busy}
                      onClick={() => selectedJob && suggestedPatient && performAttach({
                        kind: 'production_job', patient_id: suggestedPatient.id, patient_name: suggestedPatient.patient_name,
                        job_id: selectedJob.id, job_label: jobLabel(selectedJob),
                      })}
                    >Attach</Button>
                  </div>
                )}

                {/* Plan section picker */}
                {suggestedPatient && plans.length > 0 && (
                  <div className="flex items-center gap-1 px-1">
                    <FileText className="h-3.5 w-3.5 text-muted-foreground" />
                    <SearchableSelect
                      value={selectedPlanId}
                      onValueChange={setSelectedPlanId}
                      options={plans.map((p) => ({ value: p.id, label: p.plan_name }))}
                      placeholder="Append to plan…"
                      searchPlaceholder="Search plans…"
                      className="h-7 text-xs flex-1"
                    />
                    <Button
                      size="sm" variant="outline" className="h-7 text-[10px]" disabled={!selectedPlan || busy}
                      onClick={() => selectedPlan && suggestedPatient && performAttach({
                        kind: 'plan_section', patient_id: suggestedPatient.id, patient_name: suggestedPatient.patient_name,
                        plan_id: selectedPlan.id, plan_name: selectedPlan.plan_name,
                      })}
                    >Add</Button>
                  </div>
                )}

                {/* Phase note picker */}
                {suggestedPatient && phases.length > 0 && (
                  <div className="flex items-center gap-1 px-1">
                    <Layers className="h-3.5 w-3.5 text-muted-foreground" />
                    <SearchableSelect
                      value={selectedPhaseId}
                      onValueChange={setSelectedPhaseId}
                      options={phases.map((p) => ({ value: p.id, label: p.phase_name }))}
                      placeholder="Add phase note…"
                      searchPlaceholder="Search phases…"
                      className="h-7 text-xs flex-1"
                    />
                    <Button
                      size="sm" variant="outline" className="h-7 text-[10px]" disabled={!selectedPhase || busy}
                      onClick={() => selectedPhase && suggestedPatient && performAttach({
                        kind: 'phase_note', patient_id: suggestedPatient.id, patient_name: suggestedPatient.patient_name,
                        phase_id: selectedPhase.id, phase_name: selectedPhase.phase_name,
                      })}
                    >Add</Button>
                  </div>
                )}

                {/* Invoice picker */}
                {suggestedPatient && invoices.length > 0 && (
                  <div className="flex items-center gap-1 px-1">
                    <Receipt className="h-3.5 w-3.5 text-muted-foreground" />
                    <SearchableSelect
                      value={selectedInvoiceId}
                      onValueChange={setSelectedInvoiceId}
                      options={invoices.map((i) => ({ value: i.id, label: i.invoice_number || i.display_id || i.id.slice(0, 8) }))}
                      placeholder="Attach to invoice…"
                      searchPlaceholder="Search invoices…"
                      className="h-7 text-xs flex-1"
                    />
                    <Button
                      size="sm" variant="outline" className="h-7 text-[10px]" disabled={!selectedInvoice || busy}
                      onClick={() => selectedInvoice && suggestedPatient && performAttach({
                        kind: 'invoice', patient_id: suggestedPatient.id, patient_name: suggestedPatient.patient_name,
                        invoice_id: selectedInvoice.id, invoice_label: selectedInvoice.invoice_number || selectedInvoice.display_id || selectedInvoice.id.slice(0, 8),
                      })}
                    >Attach</Button>
                  </div>
                )}

                <Button
                  variant="ghost" className="w-full justify-start gap-2 h-8 text-xs" disabled={busy}
                  onClick={() => performAttach({ kind: 'case_request_new', patient_id: suggestedPatient?.id, patient_name: suggestedPatient?.patient_name })}
                >
                  <ClipboardList className="h-3.5 w-3.5" /> New Case Request {suggestedPatient ? `(${suggestedPatient.patient_name})` : '(unassigned)'}
                </Button>
              </div>
            </ScrollArea>
          </div>
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={busy}>Cancel</Button>
        </div>
        {busy && <div className="absolute inset-0 bg-background/40 flex items-center justify-center"><Loader2 className="h-5 w-5 animate-spin" /></div>}
      </DialogContent>
    </Dialog>
  );
}
