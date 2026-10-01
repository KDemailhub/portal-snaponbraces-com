import { useState, useEffect, useMemo, useCallback } from 'react';
import { useOrgRole } from '@/hooks/useOrgRole';
import { SubmitButton } from '@/components/ui/submit-button';
import { useSubmitGuard } from '@/lib/submit-guard';
import { useSearchParams } from '@/lib/router-compat';
import PageHeader from '@/components/layout/PageHeader';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { Calendar, Clock, Plus, ChevronLeft, ChevronRight, Search, UserCheck, PlayCircle, CheckCircle } from 'lucide-react';
import { useIsMobile } from '@/hooks/use-mobile';
import { useNavigate } from '@/lib/router-compat';
import { supabase } from '@/integrations/supabase/client';
import { guardedTransition } from '@/lib/guarded-transition';
import { useAuth } from '@/hooks/useAuth';
import { useEffectiveUser } from '@/hooks/useEffectiveUser';
import { useRole } from '@/hooks/useRole';
import { usePermissions } from '@/hooks/usePermissions';
import { toast } from 'sonner';
import { format, addDays, startOfWeek, isSameDay, parseISO, startOfMonth, endOfMonth, eachDayOfInterval, addMonths, getDay } from 'date-fns';
import { sendNotification } from '@/lib/notifications';
import { logAction } from '@/lib/audit';
import ReasonDialog from '@/components/ReasonDialog';
import { logStateChange } from '@/lib/state-change';
import { ExportMenu } from '@/components/ExportMenu';
import { useOfflineSnapshot } from '@/hooks/useOfflineSnapshot';
import { fetchAppointmentsRangePayload } from '@/lib/offline-warmup-fetchers';
import AsOfStamp from '@/components/AsOfStamp';
import ShareBookingLinkDialog from '@/components/booking/ShareBookingLinkDialog';
import { Link2 } from 'lucide-react';
import BookingRequestsPanel from '@/components/booking/BookingRequestsPanel';
import BlackoutsManager from '@/components/booking/BlackoutsManager';
import AppointmentChangeRequestsPanel from '@/components/appointments/AppointmentChangeRequestsPanel';
import WeekTimeGrid from '@/components/appointments/WeekTimeGrid';
import AppointmentDetailDialog from '@/components/appointments/AppointmentDetailDialog';
import ConfirmRescheduleDialog, { type ReschedulePayload } from '@/components/appointments/ConfirmRescheduleDialog';
import QuickProcedureDialog from '@/components/clinical/QuickProcedureDialog';
import { Stethoscope } from 'lucide-react';

interface Appointment {
  id: string;
  patient_id: string;
  provider_id: string;
  provider_name: string | null;
  appointment_date: string;
  start_time: string;
  end_time: string | null;
  duration_minutes: number | null;
  type: string | null;
  status: string | null;
  room: string | null;
  notes: string | null;
  checked_in_at: string | null;
  checked_in_by: string | null;
}

const HOURS = Array.from({ length: 12 }, (_, i) => i + 8);
const TYPES = ['consultation', 'procedure', 'followup', 'emergency', 'checkup'];
const STATUSES = ['pending_confirmation', 'scheduled', 'confirmed', 'checked_in', 'in_progress', 'completed', 'cancelled', 'no_show', 'rejected'];

const STATUS_COLORS: Record<string, string> = {
  pending_confirmation: 'bg-warning/10 text-warning',
  scheduled: 'bg-info/10 text-info',
  confirmed: 'bg-success/10 text-success',
  checked_in: 'bg-success/10 text-success',
  in_progress: 'bg-warning/10 text-warning',
  completed: 'bg-primary/10 text-primary',
  cancelled: 'bg-destructive/10 text-destructive',
  rejected: 'bg-destructive/10 text-destructive',
  no_show: 'bg-muted text-muted-foreground',
};

export default function AppointmentCalendar() {
  const { user } = useAuth();
  const { effectiveUserId } = useEffectiveUser();
  const { isAdmin, isDoctor } = useRole();
  const { can } = usePermissions();
  const canCreateAppt = can('appointments', 'create') || can('appointments', 'edit') || isAdmin || isDoctor;
  const canEditAppt = can('appointments', 'edit') || isAdmin || isDoctor;
  // Quick-procedure access mirrors the clinical-edit gate used by
  // QuickProcedureDialog so the entry buttons only render for users who can
  // actually save a procedure_record.
  const canQuickProc = isAdmin || isDoctor || can('clinical', 'edit', 'procedures') || can('clinical', 'edit') || can('clinical', 'create');
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const isMobile = useIsMobile();
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [patients, setPatients] = useState<{ id: string; patient_name: string }[]>([]);
  const [profiles, setProfiles] = useState<Record<string, string>>({});
  const [currentDate, setCurrentDate] = useState(new Date());
  const [viewMode, setViewMode] = useState<'day' | 'week' | 'month' | 'list'>('week');
  // Range for list view — past/upcoming N months relative to today.
  const [listRange, setListRange] = useState<'past_1m' | 'past_2m' | 'past_3m' | 'upcoming_1m' | 'upcoming_2m' | 'upcoming_3m' | 'custom'>('upcoming_1m');
  // Custom range bounds (only used when listRange === 'custom').
  const [customStart, setCustomStart] = useState(format(addMonths(new Date(), -1), 'yyyy-MM-dd'));
  const [customEnd, setCustomEnd] = useState(format(addMonths(new Date(), 1), 'yyyy-MM-dd'));
  const [dialogOpen, setDialogOpen] = useState(false);
  const [search, setSearch] = useState(searchParams.get('q') || '');
  useEffect(() => { setSearch(searchParams.get('q') || ''); }, [searchParams]);
  
  const [shareV2Open, setShareV2Open] = useState(false);

  // Doctors list for check-in assignment
  const [doctors, setDoctors] = useState<{ user_id: string; display_name: string }[]>([]);
  const [providerFilter, setProviderFilter] = useState<string>(searchParams.get('provider') || 'all');

  // Offline read snapshot for the plain week view (allow-listed kind).
  const [usingOfflineCopy, setUsingOfflineCopy] = useState(false);
  const offline = useOfflineSnapshot<{
    weekStart: string;
    appointments: Appointment[];
    patients: { id: string; patient_name: string }[];
    profiles: Record<string, string>;
    doctors: { user_id: string; display_name: string }[];
  }>('appointments-week', format(startOfWeek(currentDate, { weekStartsOn: 1 }), 'yyyy-MM-dd'));

  // Check-in dialog state
  const [checkInDialogOpen, setCheckInDialogOpen] = useState(false);
  const [checkInAppt, setCheckInAppt] = useState<Appointment | null>(null);
  const [checkInDoctorId, setCheckInDoctorId] = useState('');
  const [checkInDoctorSearch, setCheckInDoctorSearch] = useState('');
  const [checkInSaving, setCheckInSaving] = useState(false);

  // Quick-procedure express-lane (walk-in flow): captures + forwards to reception
  // without entering the full Clinical Workflow panel.
  const [quickProcAppt, setQuickProcAppt] = useState<Appointment | null>(null);

  // New appointment form
  const [formPatientId, setFormPatientId] = useState('');
  const [formPatientSearch, setFormPatientSearch] = useState('');
  const [formProviderId, setFormProviderId] = useState('');
  const [formProviderSearch, setFormProviderSearch] = useState('');
  const [formDate, setFormDate] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [formStartTime, setFormStartTime] = useState('09:00');
  const [formDuration, setFormDuration] = useState('30');
  const [formType, setFormType] = useState('consultation');
  const [formRoom, setFormRoom] = useState('');
  const [formNotes, setFormNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const createGuard = useSubmitGuard();
  const checkInGuard = useSubmitGuard();
  const statusGuard = useSubmitGuard();

  useEffect(() => { loadData(); }, [currentDate, viewMode, listRange, customStart, customEnd, search]);

  // Realtime subscription for live updates — debounced to collapse bursts.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const channel = supabase
      .channel('appointments-realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'appointments' }, () => {
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => loadData(), 500);
      })
      .subscribe();
    return () => {
      if (timer) clearTimeout(timer);
      supabase.removeChannel(channel);
    };
  }, [currentDate, viewMode, listRange, customStart, customEnd, search]);

  const loadData = async () => {
    const wkStart = format(startOfWeek(currentDate, { weekStartsOn: 1 }), 'yyyy-MM-dd');
    let start: Date;
    let end: Date;
    // Live-search overrides the visible-range cap so partial/full name matches
    // surface from anywhere in the timeline (past + future).
    if (search.trim().length >= 2) {
      start = addMonths(new Date(), -24);
      end = addMonths(new Date(), 24);
    } else if (viewMode === 'list') {
      const today = new Date();
      if (listRange === 'custom') {
        start = parseISO(customStart); end = parseISO(customEnd);
      } else {
        const months = listRange.endsWith('_3m') ? 3 : listRange.endsWith('_2m') ? 2 : 1;
        if (listRange.startsWith('past')) { start = addMonths(today, -months); end = today; }
        else { start = today; end = addMonths(today, months); }
      }
    } else if (viewMode === 'month') {
      start = startOfMonth(currentDate); end = endOfMonth(currentDate);
    } else if (viewMode === 'week') {
      start = startOfWeek(currentDate, { weekStartsOn: 1 }); end = addDays(start, 6);
    } else {
      start = currentDate; end = currentDate;
    }

    // Offline snapshot: only the plain week view is cached (allow-listed kind
    // 'appointments-week'). Searches and custom ranges are never persisted.
    const cacheable = viewMode === 'week' && search.trim().length < 2;
    // The range payload comes from the shared fetcher, so the visit-driven save
    // and the sign-in warm-up persist identical week snapshots.
    let range;
    try {
      range = await fetchAppointmentsRangePayload(start, end);
    } catch {
      // Fetch failed (typically offline) — replay the last week snapshot and
      // let the AsOfStamp tell the reader how old it is.
      if (cacheable && offline.cached) {
        setAppointments(offline.cached.appointments as any[]);
        setPatients(offline.cached.patients as any[]);
        setProfiles(offline.cached.profiles as Record<string, string>);
        setDoctors(offline.cached.doctors as any[]);
        setUsingOfflineCopy(true);
        return;
      }
      return;
    }
    setUsingOfflineCopy(false);
    setAppointments(range.appointments);
    setPatients(range.patients);
    setProfiles(range.profiles);
    setDoctors(range.doctors);

    if (cacheable) {
      offline.remember({ weekStart: wkStart, ...range });
    }
  };

  // Filtered lists for searchable comboboxes
  const filteredPatients = formPatientSearch.length >= 1
    ? patients.filter(p => p.patient_name.toLowerCase().includes(formPatientSearch.toLowerCase())).slice(0, 20)
    : patients.slice(0, 20);

  const filteredDoctorsForForm = formProviderSearch.length >= 1
    ? doctors.filter(d => d.display_name.toLowerCase().includes(formProviderSearch.toLowerCase()))
    : doctors;

  const filteredDoctorsForCheckIn = checkInDoctorSearch.length >= 1
    ? doctors.filter(d => d.display_name.toLowerCase().includes(checkInDoctorSearch.toLowerCase()))
    : doctors;

  const weekDays = useMemo(() => {
    if (viewMode === 'month') return [];
    const start = viewMode === 'week' ? startOfWeek(currentDate, { weekStartsOn: 1 }) : currentDate;
    return Array.from({ length: viewMode === 'week' ? 7 : 1 }, (_, i) => addDays(start, i));
  }, [currentDate, viewMode]);

  const monthDays = useMemo(() => {
    if (viewMode !== 'month') return [];
    const start = startOfMonth(currentDate);
    const end = endOfMonth(currentDate);
    return eachDayOfInterval({ start, end });
  }, [currentDate, viewMode]);

  const createAppointment = async () => {
    if (!user || !formPatientId) return;
    setSaving(true);
    const providerId = formProviderId || user.id;
    const providerName = profiles[providerId] || null;
    const { data, error } = await supabase.from('appointments').insert({
      patient_id: formPatientId,
      provider_id: providerId,
      provider_name: providerName,
      appointment_date: formDate,
      start_time: formStartTime,
      duration_minutes: parseInt(formDuration),
      type: formType,
      room: formRoom || null,
      notes: formNotes || null,
      created_by: user.id,
    }).select().single();

    // A refused write returns no row. Without this check the dialog closed on a
    // silent refusal and the appointment was never created.
    if (error || !data) {
      toast.error(
        error?.message
          ? `Could not create the appointment — ${error.message}`
          : 'Could not create the appointment — you may not have access to this project.',
      );
      setSaving(false);
      return;
    }
    {
      toast.success('Appointment created');
      setDialogOpen(false);
      const patientName = getPatientName(formPatientId);

      // Notify assigned doctor
      if (providerId !== user.id) {
        sendNotification({
          userId: providerId,
          eventType: 'appointment_created',
          placeholders: { patient_name: patientName, date: format(parseISO(formDate), 'dd/MM/yyyy'), time: formStartTime.slice(0, 5), type: formType, duration: formDuration },
          link: `/patient/${formPatientId}?tab=appointments`,
        });
      }

      // Notify patient
      sendNotification({
        eventType: 'appointment_created',
        placeholders: { patient_name: patientName, date: format(parseISO(formDate), 'dd/MM/yyyy'), time: formStartTime.slice(0, 5), type: formType, duration: formDuration },
        link: `/patient/${formPatientId}?tab=appointments`,
        patientId: formPatientId,
      });

      loadData();
    }
    setSaving(false);
  };

  const openCheckInDialog = (appt: Appointment) => {
    setCheckInAppt(appt);
    setCheckInDoctorId(appt.provider_id);
    setCheckInDialogOpen(true);
  };

  const confirmCheckIn = async () => {
    if (!checkInAppt || !user) return;
    setCheckInSaving(true);

    const doctorChanged = checkInDoctorId !== checkInAppt.provider_id;
    const providerName = profiles[checkInDoctorId] || null;

    const updates: any = {
      status: 'checked_in',
      checked_in_at: new Date().toISOString(),
      checked_in_by: user.id,
      updated_at: new Date().toISOString(),
    };

    if (doctorChanged) {
      updates.provider_id = checkInDoctorId;
      updates.provider_name = providerName;
    }

    const { error } = await supabase.from('appointments').update(updates).eq('id', checkInAppt.id);
    if (error) { toast.error('Check-in failed'); setCheckInSaving(false); return; }

    const patientName = getPatientName(checkInAppt.patient_id);

    // Audit log only — provider notification fans out via the
    // appointment.checked_in domain event reaction (notify_provider_checked_in).
    logAction({
      action: 'check_in',
      target_type: 'appointment',
      target_id: checkInAppt.id,
      target_name: patientName,
      user_id: user.id,
      user_name: profiles[user.id] || user.email || '',
      details: `Patient checked in${doctorChanged ? `, doctor reassigned to ${providerName}` : ''}`,
    });

    toast.success(`Checked in — ${providerName || 'Doctor'} notified`);
    setCheckInDialogOpen(false);
    setCheckInAppt(null);
    setCheckInSaving(false);
    loadData();
  };

  const updateStatus = async (id: string, status: string, reason?: string) => {
    const appt = appointments.find(a => a.id === id);
    // Source-state guarded: a repeated or stale click matches zero rows, so the
    // state-change log / notification fan-out below cannot fire twice.
    const t = await guardedTransition({ table: 'appointments', id, from: appt?.status, to: status });
    if (!t.ok) {
      toast.error(t.message || 'Could not update the appointment');
      loadData();
      return;
    }

    if (appt && user) {
      const patientName = getPatientName(appt.patient_id);

      // Unified state-change log: posts to patient timeline + audit + team notifications
      if (['cancelled', 'rejected', 'no_show'].includes(status)) {
        try {
          await logStateChange({
            entity_type: 'appointment',
            entity_id: id,
            patient_id: appt.patient_id,
            action: status,
            reason: reason || `Appointment marked ${status}`,
            old_value: appt.status,
            new_value: status,
            recipients: [appt.provider_id].filter(Boolean) as string[],
            link: '/appointments',
          });
        } catch { /* non-blocking */ }
      }

      // Note: in-app notifications for cancel/confirm/reject are fanned out by
      // the domain-event bus (appointment.cancelled / appointment.confirmed
      // reactions). We keep only the user-facing toast here.
      if (status === 'cancelled') {
        toast.success('Appointment cancelled');
      }
      if (status === 'scheduled' && appt.status === 'pending_confirmation') {
        toast.success('Appointment confirmed — patient notified');
      }
      if (status === 'rejected') {
        toast.success('Appointment rejected — patient notified');
      }
    }

    loadData();
  };

  const getPatientName = (id: string) => patients.find(p => p.id === id)?.patient_name || 'Unknown';

  // Drag-to-reschedule is handled inside WeekTimeGrid; the parent only
  // surfaces the confirmation dialog via reschedulePayload below.

  // Time-grid interaction state (Week/Day view).
  const [detailAppt, setDetailAppt] = useState<Appointment | null>(null);
  const [reschedulePayload, setReschedulePayload] = useState<ReschedulePayload | null>(null);
  const [mobileDayIdx, setMobileDayIdx] = useState(0);
  // Keep mobile day chip in sync with current navigation
  useEffect(() => { setMobileDayIdx(0); }, [currentDate, viewMode]);

  const rescheduleAppointment = async (id: string, newDateIso: string, newTime?: string) => {
    const appt = appointments.find(a => a.id === id);
    if (!appt) return;
    const targetTime = newTime || appt.start_time;
    if (appt.appointment_date === newDateIso && appt.start_time === targetTime) return;
    if (!canEditAppt) { toast.error('You do not have permission to reschedule'); return; }
    const oldDate = appt.appointment_date;
    const oldTime = appt.start_time;

    // Optimistic update
    setAppointments(prev => prev.map(a => a.id === id ? { ...a, appointment_date: newDateIso, start_time: targetTime } : a));

    const { error } = await supabase.from('appointments')
      .update({ appointment_date: newDateIso, start_time: targetTime, updated_at: new Date().toISOString() })
      .eq('id', id);

    if (error) {
      setAppointments(prev => prev.map(a => a.id === id ? { ...a, appointment_date: oldDate, start_time: oldTime } : a));
      toast.error('Failed to reschedule');
      return;
    }

    try {
      await logStateChange({
        entity_type: 'appointment',
        entity_id: id,
        patient_id: appt.patient_id,
        action: 'rescheduled',
        reason: `Rescheduled from ${oldDate} ${oldTime} to ${newDateIso} ${targetTime}`,
        old_value: oldDate,
        new_value: newDateIso,
        recipients: [appt.provider_id].filter(Boolean) as string[],
        link: '/appointments',
      });
    } catch { /* non-blocking */ }

    // Notify patient of reschedule
    try {
      sendNotification({
        eventType: 'appointment_rescheduled',
        placeholders: {
          patient_name: getPatientName(appt.patient_id),
          old_date: oldDate,
          new_date: newDateIso,
          time: targetTime,
        },
        link: '/home',
        patientId: appt.patient_id,
      });
    } catch { /* non-blocking */ }

    toast.success(`Moved to ${format(parseISO(newDateIso), 'dd/MM/yyyy')} ${targetTime.slice(0,5)}`, {
      action: {
        label: 'Undo',
        onClick: async () => {
          setAppointments(prev => prev.map(a => a.id === id ? { ...a, appointment_date: oldDate, start_time: oldTime } : a));
          await supabase.from('appointments')
            .update({ appointment_date: oldDate, start_time: oldTime, updated_at: new Date().toISOString() })
            .eq('id', id);
        },
      },
    });
  };

  // Drop handler invoked by WeekTimeGrid; surfaces a confirmation alert
  // before persisting the move so accidental drags don't disrupt schedules.
  const handleGridDrop = (id: string, newDate: string, newTime: string) => {
    const appt = appointments.find(a => a.id === id);
    if (!appt) return;
    if (appt.appointment_date === newDate && appt.start_time?.slice(0, 5) === newTime) return;
    setReschedulePayload({
      apptId: id,
      patientName: getPatientName(appt.patient_id),
      oldDate: appt.appointment_date,
      oldTime: appt.start_time,
      newDate,
      newTime,
    });
  };

  // Deep links from a project (ledger / relational chips) pass ?patientId= so
  // the calendar opens scoped to that project's visits.
  const patientIdParam = searchParams.get('patientId');
  // Doctor scoping: a doctor (non-admin) sees only their own calendar;
  // reception and admins see every calendar and may narrow to one doctor.
  // Clinic owners/admins (org leads) are doctors too but see every clinic calendar.
  const { isAnyOrgLead } = useOrgRole();
  const doctorOnly = isDoctor && !isAdmin && !isAnyOrgLead;
  const effectiveProviderFilter = doctorOnly ? (effectiveUserId || user?.id || '') : providerFilter;
  const scopedAppointments = appointments.filter(a =>
    (!patientIdParam || a.patient_id === patientIdParam) &&
    (effectiveProviderFilter === 'all' || !effectiveProviderFilter || a.provider_id === effectiveProviderFilter)
  );
  const filteredAppointments = search
    ? scopedAppointments.filter(a => getPatientName(a.patient_id).toLowerCase().includes(search.toLowerCase()))
    : scopedAppointments;

  // Live search forces a flat list of matches across the (widened) window
  // regardless of the chosen view mode, so users can track past visits without
  // first switching to List.
  const searchActive = search.trim().length >= 2;
  const showList = viewMode === 'list' || searchActive;

  // Cancel-with-reason wiring
  const [cancelTarget, setCancelTarget] = useState<string | null>(null);

  return (
    <div className="space-y-4">
      {usingOfflineCopy && (
        <AsOfStamp asOf={offline.asOf} note="Booking and editing are unavailable until you reconnect." />
      )}
      <PageHeader
        breadcrumbs={[{ label: 'Home', to: '/home' }, { label: 'Schedule' }, { label: 'Appointments' }]}
        title="Appointments"
        description={format(currentDate, 'MMMM yyyy')}
        actions={
          <>
          <div className="relative">
            <Search className="absolute left-2 top-2 h-3.5 w-3.5 text-muted-foreground" />
            <Input className="pl-8 h-8 w-48 text-xs" placeholder="Search patients..." value={search} onChange={e => setSearch(e.target.value)} />
          </div>
          <ToggleGroup
            type="single"
            value={viewMode}
            onValueChange={(v) => { if (v) setViewMode(v as 'day' | 'week' | 'month' | 'list'); }}
            size="sm"
            variant="outline"
            className="h-8"
          >
            <ToggleGroupItem value="day" className="h-8 px-3 text-xs">Day</ToggleGroupItem>
            <ToggleGroupItem value="week" className="h-8 px-3 text-xs">Week</ToggleGroupItem>
            <ToggleGroupItem value="month" className="h-8 px-3 text-xs">Month</ToggleGroupItem>
            <ToggleGroupItem value="list" className="h-8 px-3 text-xs">List</ToggleGroupItem>
          </ToggleGroup>
          {viewMode === 'list' && (
            <>
            <Select value={listRange} onValueChange={(v) => setListRange(v as typeof listRange)}>
              <SelectTrigger className="h-8 w-40 text-xs"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="upcoming_1m">Upcoming · 1 month</SelectItem>
                <SelectItem value="upcoming_2m">Upcoming · 2 months</SelectItem>
                <SelectItem value="upcoming_3m">Upcoming · 3 months</SelectItem>
                <SelectItem value="past_1m">Past · 1 month</SelectItem>
                <SelectItem value="past_2m">Past · 2 months</SelectItem>
                <SelectItem value="past_3m">Past · 3 months</SelectItem>
                <SelectItem value="custom">Custom range…</SelectItem>
              </SelectContent>
            </Select>
            {listRange === 'custom' && (
              <div className="flex items-center gap-1">
                <Input type="date" className="h-8 w-36 text-xs" value={customStart} onChange={e => setCustomStart(e.target.value)} />
                <span className="text-xs text-muted-foreground">→</span>
                <Input type="date" className="h-8 w-36 text-xs" value={customEnd} onChange={e => setCustomEnd(e.target.value)} />
              </div>
            )}
            </>
          )}
          {!doctorOnly && doctors.length > 0 && (
            <select
              aria-label="Doctor calendar"
              className="h-8 rounded-md border border-input bg-background px-2 text-xs"
              value={providerFilter}
              onChange={e => setProviderFilter(e.target.value)}
            >
              <option value="all">All doctors</option>
              {doctors.map(d => <option key={d.user_id} value={d.user_id}>{d.display_name}</option>)}
            </select>
          )}
          <ExportMenu
            title="Appointments"
            rows={filteredAppointments.map(a => ({ ...a, patient_name: getPatientName(a.patient_id) }))}
            columns={[
              { key: 'appointment_date', label: 'Date' },
              { key: 'start_time', label: 'Start' },
              { key: 'patient_name', label: 'Patient' },
              { key: 'provider_name', label: 'Provider' },
              { key: 'type', label: 'Type' },
              { key: 'status', label: 'Status' },
              { key: 'duration_minutes', label: 'Duration (min)' },
              { key: 'room', label: 'Room' },
            ]}
          />
          {canCreateAppt && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => setShareV2Open(true)}
              className="gap-1"
              title="Generate a public link patients/leads use to request a slot. Requests land in your Inbox as pending."
            >
              <Link2 className="w-3 h-3" /> Share booking link
            </Button>
          )}
          {canCreateAppt && (
            <Button size="sm" onClick={() => setDialogOpen(true)} className="gap-1">
              <Plus className="w-3 h-3" /> New
            </Button>
          )}
          </>
        }
      />

      {/* Pending booking requests (RLS auto-filters to provider/coordinator/admin) */}
      <BookingRequestsPanel onChange={loadData} />

      {/* Pending change requests on confirmed appointments */}
      <AppointmentChangeRequestsPanel onChange={loadData} />

      {/* Blackouts (only providers and admins) */}
      {(isAdmin || isDoctor) && <BlackoutsManager />}

      {/* Navigation (hidden in list view — range selector drives the window) */}
      {!showList && (
      <div className="flex items-center justify-between">
        <Button variant="outline" size="sm" onClick={() => setCurrentDate(addDays(currentDate, viewMode === 'month' ? -30 : viewMode === 'week' ? -7 : -1))}>
          <ChevronLeft className="w-4 h-4" />
        </Button>
        <Button variant="ghost" size="sm" onClick={() => setCurrentDate(new Date())}>Today</Button>
        <Button variant="outline" size="sm" onClick={() => setCurrentDate(addDays(currentDate, viewMode === 'month' ? 30 : viewMode === 'week' ? 7 : 1))}>
          <ChevronRight className="w-4 h-4" />
        </Button>
      </div>
      )}

      {/* List View — flat sortable list across a multi-month window */}
      {showList && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm flex items-center justify-between">
              <span>{searchActive ? `Search results · "${search}"` : 'Appointments'} ({filteredAppointments.length})</span>
              <span className="text-[10px] font-normal text-muted-foreground">
                {searchActive
                  ? '±24 months'
                  : listRange === 'custom'
                    ? `${customStart} → ${customEnd}`
                    : listRange.replace('_', ' · ')}
              </span>
            </CardTitle>
          </CardHeader>
          <CardContent>
            {filteredAppointments.length === 0 ? (
              <p className="text-xs text-muted-foreground text-center py-6">
                {searchActive ? 'No matching appointments' : 'No appointments in this range'}
              </p>
            ) : (
              <div className="space-y-1">
                {[...filteredAppointments]
                  .sort((a, b) => {
                    const ka = `${a.appointment_date} ${a.start_time}`;
                    const kb = `${b.appointment_date} ${b.start_time}`;
                    return (searchActive || listRange.startsWith('past')) ? kb.localeCompare(ka) : ka.localeCompare(kb);
                  })
                  .map(a => (
                    <div key={a.id} className="flex items-center justify-between p-2 border rounded text-xs hover:bg-muted/40">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="font-mono w-28 shrink-0">
                          <div>{format(parseISO(a.appointment_date), 'dd/MM/yyyy')}</div>
                          <div className="text-muted-foreground">{a.start_time?.substring(0, 5)}</div>
                        </div>
                        <div className="min-w-0">
                          <p className="font-medium truncate cursor-pointer hover:text-primary hover:underline" onClick={() => navigate(`/patient/${a.patient_id}`)}>
                            {getPatientName(a.patient_id)}
                          </p>
                          <p className="text-muted-foreground capitalize truncate">
                            {a.type} • {a.duration_minutes}min{a.provider_name ? ` • ${a.provider_name}` : ''}{a.room ? ` • R${a.room}` : ''}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <Badge className={STATUS_COLORS[a.status ?? ''] || ''}>{a.status === 'pending_confirmation' ? 'pending' : a.status}</Badge>
                        {['scheduled', 'confirmed'].includes(a.status ?? '') && isSameDay(parseISO(a.appointment_date), new Date()) && (
                          <Button size="sm" variant="outline" className="h-6 text-[9px] gap-1" onClick={() => openCheckInDialog(a)}>
                            <UserCheck className="w-3 h-3" /> Check In
                          </Button>
                        )}
                        <Button size="sm" className="h-6 text-[9px] gap-1" onClick={() => navigate(`/visit/${a.id}`)} title="Open visit workspace">
                          <Stethoscope className="w-3 h-3" /> Open visit
                        </Button>
                        <Button size="sm" variant="outline" className="h-6 text-[9px] gap-1" onClick={() => setDetailAppt(a)} title="Open details">
                          Details
                        </Button>
                        {canQuickProc && (
                          <Button size="sm" variant="outline" className="h-6 text-[9px] gap-1" onClick={() => setQuickProcAppt(a)} title="Walk-in / single procedure">
                            <Stethoscope className="w-3 h-3" /> Quick proc
                          </Button>
                        )}
                      </div>
                    </div>
                  ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Doctor Waiting Room */}
      {isDoctor && effectiveUserId && (() => {
        const today = format(new Date(), 'yyyy-MM-dd');
        const waitingNow = filteredAppointments.filter(a => a.status === 'checked_in' && a.appointment_date === today && a.provider_id === effectiveUserId);
        if (waitingNow.length === 0) return null;
        return (
          <Card className="border-success/30 shadow-emerald-500/10 shadow-lg">
            <CardHeader className="pb-2">
              <CardTitle className="text-sm flex items-center gap-2">
                <UserCheck className="w-4 h-4 text-success" /> Waiting Room
                <Badge className="bg-success text-white">{waitingNow.length}</Badge>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {waitingNow.map(appt => (
                <div key={appt.id} className="flex items-center justify-between p-3 rounded-lg bg-success/10 border border-success/30">
                  <div className="flex items-center gap-2">
                    <div className="w-2 h-2 rounded-full bg-success animate-pulse" />
                    <div>
                      <p className="text-sm font-medium cursor-pointer hover:text-primary hover:underline" onClick={() => navigate(`/patient/${appt.patient_id}`)}>{getPatientName(appt.patient_id)}</p>
                      <p className="text-xs text-muted-foreground">{appt.type} • {appt.room ? `Room ${appt.room}` : 'No room'}</p>
                    </div>
                  </div>
                  <div className="flex gap-1">
                    {canQuickProc && (
                      <Button size="sm" variant="outline" className="gap-1" onClick={() => setQuickProcAppt(appt)} title="Walk-in / single procedure">
                        <Stethoscope className="w-3 h-3" /> Quick proc
                      </Button>
                    )}
                    <Button size="sm" className="gap-1" onClick={() => {
                      supabase.from('appointments').update({ status: 'in_progress' }).eq('id', appt.id).then(() => {
                        toast.success('Consultation started');
                        navigate(`/patient/${appt.patient_id}`);
                      });
                    }}>
                      <PlayCircle className="w-3 h-3" /> Start
                    </Button>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        );
      })()}

      {/* Month View */}
      {!showList && viewMode === 'month' && (
        <div>
          <div className="grid grid-cols-7 gap-1 mb-1">
            {['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(d => (
              <div key={d} className="text-center text-[10px] font-medium text-muted-foreground py-1">{d}</div>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-1">
            {Array.from({ length: (getDay(monthDays[0]) + 6) % 7 }).map((_, i) => <div key={`empty-${i}`} className="h-20" />)}
            {monthDays.map(day => {
              const dayAppts = filteredAppointments.filter(a => isSameDay(parseISO(a.appointment_date), day));
              return (
                <div key={day.toISOString()} className={`h-20 border rounded p-1 text-xs cursor-pointer hover:bg-muted/50 ${isSameDay(day, new Date()) ? 'border-primary bg-primary/5' : ''}`}
                  onClick={() => { setCurrentDate(day); setViewMode('day'); }}
                  onDoubleClick={(e) => {
                    if (!canCreateAppt) return;
                    e.stopPropagation();
                    setFormDate(format(day, 'yyyy-MM-dd'));
                    setFormStartTime('09:00');
                    setFormPatientId('');
                    setFormPatientSearch('');
                    setDialogOpen(true);
                  }}>
                  <span className={`text-[10px] font-medium ${isSameDay(day, new Date()) ? 'text-primary' : ''}`}>{format(day, 'd')}</span>
                  {dayAppts.length > 0 && (
                    <div className="mt-0.5 space-y-0.5">
                      {dayAppts.slice(0, 2).map(a => (
                        <div key={a.id} className="text-[8px] truncate bg-primary/10 rounded px-1">{a.start_time?.substring(0,5)} {getPatientName(a.patient_id).split(' ')[0]}</div>
                      ))}
                      {dayAppts.length > 2 && <div className="text-[8px] text-muted-foreground">+{dayAppts.length - 2} more</div>}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Day/Week Calendar Grid */}
      {!showList && (viewMode === 'day' || viewMode === 'week') && (
        <div className="space-y-2">
          {/* Mobile day chips — switch which day is visible in the time grid */}
          {isMobile && viewMode === 'week' && (
            <div className="flex gap-1 overflow-x-auto pb-1 -mx-1 px-1">
              {weekDays.map((d, i) => {
                const today = isSameDay(d, new Date());
                const active = i === mobileDayIdx;
                return (
                  <button
                    key={d.toISOString()}
                    type="button"
                    onClick={() => setMobileDayIdx(i)}
                    className={`flex-shrink-0 px-3 py-1.5 rounded-md text-xs font-medium border transition-colors ${
                      active ? 'bg-primary text-primary-foreground border-primary'
                             : today ? 'border-primary text-primary' : 'border-border text-foreground'
                    }`}
                  >
                    <div className="leading-none">{format(d, 'EEE')}</div>
                    <div className="text-base font-bold leading-tight">{format(d, 'd')}</div>
                  </button>
                );
              })}
            </div>
          )}
          <WeekTimeGrid
            days={weekDays}
            appointments={filteredAppointments as unknown as import('@/components/appointments/AppointmentDetailDialog').AppointmentLike[]}
            getPatientName={getPatientName}
            canEdit={canEditAppt}
            onApptClick={(a) => setDetailAppt(a as Appointment)}
            onDropReschedule={handleGridDrop}
            onCellDoubleClick={canCreateAppt ? (dateIso, hhmm) => {
              // Prefill the existing "New Appointment" dialog with the clicked slot.
              // Patient/provider selectors remain editable so this is a default,
              // not a lock.
              setFormDate(dateIso);
              setFormStartTime(hhmm);
              setFormPatientId('');
              setFormPatientSearch('');
              setDialogOpen(true);
            } : undefined}
            mobileSelectedDay={isMobile && viewMode === 'week' ? weekDays[mobileDayIdx] : null}
          />
        </div>
      )}

      {/* Pending Requests */}
      {(() => {
        const pendingRequests = filteredAppointments.filter(a => a.status === 'pending_confirmation');
        if (pendingRequests.length === 0) return null;
        return (
          <Card className="border-warning/30 shadow-amber-500/10 shadow-lg">
            <CardHeader className="pb-2">
              <CardTitle className="text-sm flex items-center gap-2">
                <Clock className="w-4 h-4 text-warning" /> Pending Appointment Requests
                <Badge className="bg-warning text-white">{pendingRequests.length}</Badge>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {pendingRequests.map(a => (
                <div key={a.id} className="flex items-center justify-between p-3 rounded-lg bg-warning/10 border border-warning/30">
                  <div>
                    <p className="text-sm font-medium cursor-pointer hover:text-primary hover:underline" onClick={() => navigate(`/patient/${a.patient_id}`)}>{getPatientName(a.patient_id)}</p>
                    <p className="text-xs text-muted-foreground">{format(parseISO(a.appointment_date), 'dd/MM/yyyy')} at {a.start_time?.substring(0, 5)} • {a.type}{a.provider_name ? ` • ${a.provider_name}` : ''}</p>
                  </div>
                  <div className="flex gap-1">
                    <SubmitButton size="sm" className="h-7 text-xs gap-1" busy={statusGuard.busy} stage={statusGuard.stage} busyLabel="Confirming…" onClick={() => statusGuard.run(async () => { await updateStatus(a.id, 'scheduled'); })}>
                      <CheckCircle className="w-3 h-3" /> Confirm
                    </SubmitButton>
                    <SubmitButton size="sm" variant="outline" className="h-7 text-xs text-destructive" busy={statusGuard.busy} stage={statusGuard.stage} busyLabel="Rejecting…" onClick={() => statusGuard.run(async () => { await updateStatus(a.id, 'rejected'); })}>
                      Reject
                    </SubmitButton>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        );
      })()}

      {/* Today's List */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm">Today's Appointments ({filteredAppointments.filter(a => isSameDay(parseISO(a.appointment_date), new Date())).length})</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="space-y-2">
            {filteredAppointments.filter(a => isSameDay(parseISO(a.appointment_date), new Date())).map(a => (
              <div key={a.id} className="flex items-center justify-between p-2 border rounded text-xs">
                <div className="flex items-center gap-3">
                  <span className="font-mono">{a.start_time?.substring(0, 5)}</span>
                  <div>
                    <p className="font-medium cursor-pointer hover:text-primary hover:underline" onClick={() => navigate(`/patient/${a.patient_id}`)}>{getPatientName(a.patient_id)}</p>
                    <p className="text-muted-foreground capitalize">{a.type} • {a.duration_minutes}min{a.provider_name ? ` • ${a.provider_name}` : ''}</p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Badge className={STATUS_COLORS[a.status ?? ''] || ''}>{a.status === 'pending_confirmation' ? 'pending' : a.status}</Badge>
                  {a.status === 'pending_confirmation' && (
                    <>
                      <SubmitButton size="sm" variant="outline" className="h-6 text-[9px] gap-1" busy={statusGuard.busy} stage={statusGuard.stage} busyLabel="Confirming…" onClick={() => statusGuard.run(async () => { await updateStatus(a.id, 'scheduled'); })}>
                        <CheckCircle className="w-3 h-3" /> Confirm
                      </SubmitButton>
                      <SubmitButton size="sm" variant="ghost" className="h-6 text-[9px] text-destructive" busy={statusGuard.busy} stage={statusGuard.stage} busyLabel="Rejecting…" onClick={() => statusGuard.run(async () => { await updateStatus(a.id, 'rejected'); })}>Reject</SubmitButton>
                    </>
                  )}
                  <Button size="sm" className="h-6 text-[9px] gap-1" onClick={() => navigate(`/visit/${a.id}`)} title="Open visit workspace">
                    <Stethoscope className="w-3 h-3" /> Open visit
                  </Button>
                  {['scheduled', 'confirmed'].includes(a.status ?? '') && (
                    <Button size="sm" variant="outline" className="h-6 text-[9px] gap-1" onClick={() => openCheckInDialog(a)}>
                      <UserCheck className="w-3 h-3" /> Check In
                    </Button>
                  )}
                  {canQuickProc && (
                    <Button size="sm" variant="outline" className="h-6 text-[9px] gap-1" onClick={() => setQuickProcAppt(a)} title="Walk-in / single procedure">
                      <Stethoscope className="w-3 h-3" /> Quick proc
                    </Button>
                  )}
                </div>
              </div>
            ))}
            {filteredAppointments.filter(a => isSameDay(parseISO(a.appointment_date), new Date())).length === 0 && (
              <p className="text-xs text-muted-foreground text-center py-4">No appointments today</p>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Check-in Dialog */}
      <Dialog open={checkInDialogOpen} onOpenChange={setCheckInDialogOpen}>
        <DialogContent className="flex max-h-[calc(100dvh-1rem)] flex-col overflow-hidden sm:max-w-sm">
          <DialogHeader><DialogTitle className="text-sm">Patient Check-In</DialogTitle></DialogHeader>
          {checkInAppt && (
            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto pr-1">
              <div className="p-3 rounded-lg bg-muted/50 space-y-1">
                <p className="text-sm font-medium">{getPatientName(checkInAppt.patient_id)}</p>
                <p className="text-xs text-muted-foreground">
                  {format(parseISO(checkInAppt.appointment_date), 'dd/MM/yyyy')} at {checkInAppt.start_time?.substring(0, 5)} • {checkInAppt.type}
                </p>
                {checkInAppt.room && <p className="text-xs text-muted-foreground">Room: {checkInAppt.room}</p>}
              </div>
              <div className="space-y-1 relative">
                <Label className="text-xs">Assign Doctor</Label>
                <div className="relative">
                  <Search className="absolute left-2 top-2 h-3 w-3 text-muted-foreground" />
                  <Input className="pl-7 h-8 text-xs" placeholder="Search doctors..." value={checkInDoctorSearch} onChange={e => { setCheckInDoctorSearch(e.target.value); }} />
                </div>
                {checkInDoctorId && (
                  <Badge className="text-xs">{profiles[checkInDoctorId] || 'Unknown'} {checkInDoctorId === checkInAppt.provider_id ? '(Current)' : '(Reassigned)'}</Badge>
                )}
                {filteredDoctorsForCheckIn.length > 0 && checkInDoctorSearch.length > 0 && (
                  <div className="absolute z-50 w-full mt-1 max-h-32 overflow-y-auto border rounded bg-popover shadow-md">
                    {filteredDoctorsForCheckIn.map(d => (
                      <button key={d.user_id} className="w-full text-left text-xs p-2 hover:bg-muted" onClick={() => { setCheckInDoctorId(d.user_id); setCheckInDoctorSearch(''); }}>
                        {d.display_name} {d.user_id === checkInAppt.provider_id ? '(Current)' : ''}
                      </button>
                    ))}
                  </div>
                )}
                {checkInDoctorId !== checkInAppt.provider_id && checkInDoctorId && (
                  <p className="text-[10px] text-warning">⚠ Doctor will be reassigned from {profiles[checkInAppt.provider_id] || 'Unknown'}</p>
                )}
              </div>
            </div>
          )}
          <DialogFooter className="shrink-0 border-t pt-3">
            <Button variant="ghost" size="sm" onClick={() => setCheckInDialogOpen(false)}>Cancel</Button>
            <SubmitButton size="sm" busy={checkInGuard.busy || checkInSaving} stage={checkInGuard.stage} disabled={!checkInDoctorId} className="gap-1"
              onClick={() => checkInGuard.run(async (setStage) => { setStage('Confirming check-in…'); await confirmCheckIn(); })}>
              <UserCheck className="w-3 h-3" />
              Confirm Check-In
            </SubmitButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Create Dialog */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="flex max-h-[calc(100dvh-1rem)] flex-col overflow-hidden sm:max-w-md">
          <DialogHeader><DialogTitle>New Appointment</DialogTitle></DialogHeader>
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto pr-1">
            <div className="space-y-1 relative">
              <Label className="text-xs">Patient</Label>
              {formPatientId ? (
                <div className="flex items-center gap-2">
                  <Badge className="text-xs">{getPatientName(formPatientId)}</Badge>
                  <Button variant="ghost" size="sm" className="h-5 text-[9px] px-1" onClick={() => { setFormPatientId(''); setFormPatientSearch(''); }}>Change</Button>
                </div>
              ) : (
                <>
                  <div className="relative">
                    <Search className="absolute left-2 top-2 h-3 w-3 text-muted-foreground" />
                    <Input className="pl-7 h-8 text-xs" placeholder="Search patients..." value={formPatientSearch} onChange={e => setFormPatientSearch(e.target.value)} autoFocus />
                  </div>
                  {/* Only open once something is typed — an always-open list
                      covers the fields underneath it (same defect as the
                      direct-message recipient picker). */}
                  {formPatientSearch.trim().length > 0 && filteredPatients.length > 0 && (
                    <div className="absolute z-50 w-full mt-1 max-h-40 overflow-y-auto border rounded bg-popover shadow-md">
                      {filteredPatients.map(p => (
                        <button key={p.id} className="w-full text-left text-xs p-2 hover:bg-muted" onClick={() => { setFormPatientId(p.id); setFormPatientSearch(''); }}>
                          {p.patient_name}
                        </button>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
            <div className="space-y-1 relative">
              <Label className="text-xs">Doctor</Label>
              {formProviderId ? (
                <div className="flex items-center gap-2">
                  <Badge variant="outline" className="text-xs">{profiles[formProviderId] || 'Unknown'}</Badge>
                  <Button variant="ghost" size="sm" className="h-5 text-[9px] px-1" onClick={() => { setFormProviderId(''); setFormProviderSearch(''); }}>Change</Button>
                </div>
              ) : (
                <>
                  <div className="relative">
                    <Search className="absolute left-2 top-2 h-3 w-3 text-muted-foreground" />
                    <Input className="pl-7 h-8 text-xs" placeholder="Search doctors..." value={formProviderSearch} onChange={e => setFormProviderSearch(e.target.value)} />
                  </div>
                  {filteredDoctorsForForm.length > 0 && formProviderSearch.length > 0 && (
                    <div className="absolute z-50 w-full mt-1 max-h-32 overflow-y-auto border rounded bg-popover shadow-md">
                      {filteredDoctorsForForm.map(d => (
                        <button key={d.user_id} className="w-full text-left text-xs p-2 hover:bg-muted" onClick={() => { setFormProviderId(d.user_id); setFormProviderSearch(''); }}>
                          {d.display_name}
                        </button>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div className="space-y-1">
                <Label className="text-xs">Date</Label>
                <Input type="date" className="h-8 text-xs" value={formDate} onChange={e => setFormDate(e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Time</Label>
                <Input type="time" className="h-8 text-xs" value={formStartTime} onChange={e => setFormStartTime(e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Duration</Label>
                <Select value={formDuration} onValueChange={setFormDuration}>
                  <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="15">15 min</SelectItem>
                    <SelectItem value="30">30 min</SelectItem>
                    <SelectItem value="45">45 min</SelectItem>
                    <SelectItem value="60">60 min</SelectItem>
                    <SelectItem value="90">90 min</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <Label className="text-xs">Type</Label>
                <Select value={formType} onValueChange={setFormType}>
                  <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {TYPES.map(t => <SelectItem key={t} value={t} className="capitalize">{t}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Room</Label>
                <Input className="h-8 text-xs" value={formRoom} onChange={e => setFormRoom(e.target.value)} placeholder="e.g. Room 1" />
              </div>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Notes</Label>
              <Textarea className="text-xs" rows={2} value={formNotes} onChange={e => setFormNotes(e.target.value)} />
            </div>
          </div>
          <DialogFooter className="shrink-0 border-t pt-3">
            <Button variant="ghost" size="sm" onClick={() => setDialogOpen(false)}>Cancel</Button>
            <SubmitButton size="sm" busy={createGuard.busy || saving} stage={createGuard.stage} disabled={!formPatientId}
              onClick={() => createGuard.run(async (setStage) => { setStage('Creating appointment…'); await createAppointment(); })}>
              Create
            </SubmitButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ReasonDialog
        open={!!cancelTarget}
        onOpenChange={(o) => !o && setCancelTarget(null)}
        title="Cancel appointment"
        description="A reason is required and will be visible in the patient timeline and audit log."
        presetReasons={['Patient request', 'Doctor unavailable', 'Clinic closed', 'Rescheduled', 'No-show risk']}
        confirmLabel="Cancel appointment"
        destructive
        onConfirm={async (reason) => {
          if (!cancelTarget) return;
          await updateStatus(cancelTarget, 'cancelled', reason);
          setCancelTarget(null);
        }}
      />

      <AppointmentDetailDialog
        appt={detailAppt as unknown as import('@/components/appointments/AppointmentDetailDialog').AppointmentLike | null}
        patientName={detailAppt ? getPatientName(detailAppt.patient_id) : ''}
        canEdit={canEditAppt}
        onClose={() => setDetailAppt(null)}
        onUpdateStatus={(id, status) => updateStatus(id, status)}
        onCheckIn={(a) => openCheckInDialog(a as Appointment)}
        onCancel={(id) => setCancelTarget(id)}
        canQuickProc={canQuickProc}
        onQuickProc={(a) => setQuickProcAppt(a as Appointment)}
      />

      <ConfirmRescheduleDialog
        payload={reschedulePayload}
        onCancel={() => setReschedulePayload(null)}
        onConfirm={async (p) => {
          setReschedulePayload(null);
          await rescheduleAppointment(p.apptId, p.newDate, p.newTime);
        }}
      />

      {/* Legacy BookingLinkDialog removed in favour of ShareBookingLinkDialog (booking_links). */}
      <ShareBookingLinkDialog
        open={shareV2Open}
        onOpenChange={setShareV2Open}
        providerId={effectiveUserId || user?.id || ''}
        providerName={user?.email || undefined}
        defaultScope="clinic_share"
      />

      <QuickProcedureDialog
        open={!!quickProcAppt}
        onOpenChange={(o) => { if (!o) setQuickProcAppt(null); }}
        patientId={quickProcAppt?.patient_id || ''}
        patientName={quickProcAppt ? getPatientName(quickProcAppt.patient_id) : ''}
        appointmentId={quickProcAppt?.id}
      />
    </div>
  );
}

