import { useState, useEffect, useMemo, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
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
import { Calendar, Clock, Plus, ChevronLeft, ChevronRight, Search, User, UserCheck, PlayCircle, CheckCircle } from 'lucide-react';
import { useIsMobile } from '@/hooks/use-mobile';
import { useNavigate } from 'react-router-dom';
import { supabase } from '@/integrations/supabase/client';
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
import ShareBookingLinkDialog from '@/components/booking/ShareBookingLinkDialog';
import { Link2 } from 'lucide-react';
import BookingRequestsPanel from '@/components/booking/BookingRequestsPanel';
import BlackoutsManager from '@/components/booking/BlackoutsManager';
import AppointmentChangeRequestsPanel from '@/components/appointments/AppointmentChangeRequestsPanel';
import SlaChip from '@/components/appointments/SlaChip';
import ChangeRequestBadge from '@/components/appointments/ChangeRequestBadge';
import WeekTimeGrid from '@/components/appointments/WeekTimeGrid';
import AppointmentDetailDialog from '@/components/appointments/AppointmentDetailDialog';
import ConfirmRescheduleDialog, { type ReschedulePayload } from '@/components/appointments/ConfirmRescheduleDialog';

interface Appointment {
  id: string;
  patient_id: string;
  provider_id: string;
  provider_name: string | null;
  appointment_date: string;
  start_time: string;
  end_time: string | null;
  duration_minutes: number;
  type: string;
  status: string;
  room: string | null;
  notes: string | null;
  checked_in_at: string | null;
  checked_in_by: string | null;
}

const HOURS = Array.from({ length: 12 }, (_, i) => i + 8);
const TYPES = ['consultation', 'procedure', 'followup', 'emergency', 'checkup'];
const STATUSES = ['pending_confirmation', 'scheduled', 'confirmed', 'checked_in', 'in_progress', 'completed', 'cancelled', 'no_show', 'rejected'];

const STATUS_COLORS: Record<string, string> = {
  pending_confirmation: 'bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-400',
  scheduled: 'bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-400',
  confirmed: 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400',
  checked_in: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-400',
  in_progress: 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-400',
  completed: 'bg-primary/10 text-primary',
  cancelled: 'bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-400',
  rejected: 'bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-400',
  no_show: 'bg-muted text-muted-foreground',
};

export default function AppointmentCalendar() {
  const { user } = useAuth();
  const { effectiveUserId } = useEffectiveUser();
  const { isAdmin, isDoctor } = useRole();
  const { can } = usePermissions();
  const canCreateAppt = can('appointments', 'create') || can('appointments', 'edit') || isAdmin || isDoctor;
  const canEditAppt = can('appointments', 'edit') || isAdmin || isDoctor;
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const isMobile = useIsMobile();
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [patients, setPatients] = useState<{ id: string; patient_name: string }[]>([]);
  const [profiles, setProfiles] = useState<Record<string, string>>({});
  const [currentDate, setCurrentDate] = useState(new Date());
  const [viewMode, setViewMode] = useState<'day' | 'week' | 'month'>('week');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [search, setSearch] = useState(searchParams.get('q') || '');
  useEffect(() => { setSearch(searchParams.get('q') || ''); }, [searchParams]);
  
  const [shareV2Open, setShareV2Open] = useState(false);

  // Doctors list for check-in assignment
  const [doctors, setDoctors] = useState<{ user_id: string; display_name: string }[]>([]);

  // Check-in dialog state
  const [checkInDialogOpen, setCheckInDialogOpen] = useState(false);
  const [checkInAppt, setCheckInAppt] = useState<Appointment | null>(null);
  const [checkInDoctorId, setCheckInDoctorId] = useState('');
  const [checkInDoctorSearch, setCheckInDoctorSearch] = useState('');
  const [checkInSaving, setCheckInSaving] = useState(false);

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

  useEffect(() => { loadData(); }, [currentDate, viewMode]);

  // Realtime subscription for live updates
  useEffect(() => {
    const channel = supabase
      .channel('appointments-realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'appointments' }, () => {
        loadData();
      })
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [currentDate, viewMode]);

  const loadData = async () => {
    const start = viewMode === 'month' ? startOfMonth(currentDate) : viewMode === 'week' ? startOfWeek(currentDate, { weekStartsOn: 1 }) : currentDate;
    const end = viewMode === 'month' ? endOfMonth(currentDate) : viewMode === 'week' ? addDays(start, 6) : currentDate;

    const [apptRes, ptsRes, profsRes, doctorRolesRes] = await Promise.all([
      supabase.from('appointments').select('*')
        .gte('appointment_date', format(start, 'yyyy-MM-dd'))
        .lte('appointment_date', format(end, 'yyyy-MM-dd'))
        .eq('is_deleted', false)
        .order('start_time'),
      supabase.from('patients').select('id, patient_name').order('patient_name'),
      supabase.from('profiles_public').select('user_id, display_name'),
      supabase.from('user_roles').select('user_id').in('role', ['doctor', 'admin']),
    ]);

    setAppointments(apptRes.data || []);
    setPatients(ptsRes.data || []);

    const map: Record<string, string> = {};
    profsRes.data?.forEach(p => { map[p.user_id] = p.display_name || 'Unknown'; });
    setProfiles(map);

    // Build doctors list
    const doctorUserIds = [...new Set((doctorRolesRes.data || []).map(r => r.user_id))];
    const doctorList = doctorUserIds.map(uid => ({
      user_id: uid,
      display_name: map[uid] || 'Unknown',
    }));
    setDoctors(doctorList);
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

    if (error) { toast.error('Failed to create appointment'); }
    else {
      toast.success('Appointment created');
      setDialogOpen(false);
      const patientName = getPatientName(formPatientId);

      // Notify assigned doctor
      if (providerId !== user.id) {
        sendNotification({
          userId: providerId,
          eventType: 'appointment_created',
          placeholders: { patient_name: patientName, date: formDate, time: formStartTime, type: formType },
          link: '/appointments',
        });
      }

      // Notify patient
      sendNotification({
        eventType: 'appointment_created',
        placeholders: { patient_name: patientName, date: formDate, time: formStartTime, type: formType },
        link: '/patient-portal',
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
    const updates: any = { status, updated_at: new Date().toISOString() };
    await supabase.from('appointments').update(updates).eq('id', id);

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

  // Drag-to-reschedule: drag an appointment card onto another day column
  // (week view) to move it to that date while preserving its time.
  const [draggingApptId, setDraggingApptId] = useState<string | null>(null);
  const [dropTargetDate, setDropTargetDate] = useState<string | null>(null);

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
        link: '/patient-portal',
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

  const filteredAppointments = search
    ? appointments.filter(a => getPatientName(a.patient_id).toLowerCase().includes(search.toLowerCase()))
    : appointments;

  // Cancel-with-reason wiring
  const [cancelTarget, setCancelTarget] = useState<string | null>(null);

  return (
    <div className="space-y-4">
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
            onValueChange={(v) => { if (v) setViewMode(v as 'day' | 'week' | 'month'); }}
            size="sm"
            variant="outline"
            className="h-8"
          >
            <ToggleGroupItem value="day" className="h-8 px-3 text-xs">Day</ToggleGroupItem>
            <ToggleGroupItem value="week" className="h-8 px-3 text-xs">Week</ToggleGroupItem>
            <ToggleGroupItem value="month" className="h-8 px-3 text-xs">Month</ToggleGroupItem>
          </ToggleGroup>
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

      {/* Navigation */}
      <div className="flex items-center justify-between">
        <Button variant="outline" size="sm" onClick={() => setCurrentDate(addDays(currentDate, viewMode === 'month' ? -30 : viewMode === 'week' ? -7 : -1))}>
          <ChevronLeft className="w-4 h-4" />
        </Button>
        <Button variant="ghost" size="sm" onClick={() => setCurrentDate(new Date())}>Today</Button>
        <Button variant="outline" size="sm" onClick={() => setCurrentDate(addDays(currentDate, viewMode === 'month' ? 30 : viewMode === 'week' ? 7 : 1))}>
          <ChevronRight className="w-4 h-4" />
        </Button>
      </div>

      {/* Doctor Waiting Room */}
      {isDoctor && effectiveUserId && (() => {
        const today = format(new Date(), 'yyyy-MM-dd');
        const waitingNow = filteredAppointments.filter(a => a.status === 'checked_in' && a.appointment_date === today && a.provider_id === effectiveUserId);
        if (waitingNow.length === 0) return null;
        return (
          <Card className="border-emerald-500/50 shadow-emerald-500/10 shadow-lg">
            <CardHeader className="pb-2">
              <CardTitle className="text-sm flex items-center gap-2">
                <UserCheck className="w-4 h-4 text-emerald-500" /> Waiting Room
                <Badge className="bg-emerald-500 text-white">{waitingNow.length}</Badge>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {waitingNow.map(appt => (
                <div key={appt.id} className="flex items-center justify-between p-3 rounded-lg bg-emerald-50 dark:bg-emerald-900/10 border border-emerald-200 dark:border-emerald-800/30">
                  <div className="flex items-center gap-2">
                    <div className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                    <div>
                      <p className="text-sm font-medium cursor-pointer hover:text-primary hover:underline" onClick={() => navigate(`/patient/${appt.patient_id}`)}>{getPatientName(appt.patient_id)}</p>
                      <p className="text-xs text-muted-foreground">{appt.type} • {appt.room ? `Room ${appt.room}` : 'No room'}</p>
                    </div>
                  </div>
                  <Button size="sm" className="gap-1" onClick={() => {
                    supabase.from('appointments').update({ status: 'in_progress' }).eq('id', appt.id).then(() => {
                      toast.success('Consultation started');
                      navigate(`/patient/${appt.patient_id}`);
                    });
                  }}>
                    <PlayCircle className="w-3 h-3" /> Start
                  </Button>
                </div>
              ))}
            </CardContent>
          </Card>
        );
      })()}

      {/* Month View */}
      {viewMode === 'month' && (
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
                  onClick={() => { setCurrentDate(day); setViewMode('day'); }}>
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
      {viewMode !== 'month' && (
      <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${weekDays.length}, 1fr)` }}>
        {weekDays.map(day => (
          <div key={day.toISOString()} className="space-y-1">
            <div className={`text-center p-2 rounded-lg text-xs font-medium ${isSameDay(day, new Date()) ? 'bg-primary text-primary-foreground' : 'bg-muted'}`}>
              <div>{format(day, 'EEE')}</div>
              <div className="text-lg font-bold">{format(day, 'd')}</div>
            </div>
            <div
              className={`space-y-1 min-h-[200px] rounded-md transition-colors ${
                dropTargetDate === format(day, 'yyyy-MM-dd') && draggingApptId
                  ? 'bg-primary/10 ring-2 ring-primary/40'
                  : ''
              }`}
              onDragOver={(e) => {
                if (!draggingApptId || !canEditAppt) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = 'move';
                const iso = format(day, 'yyyy-MM-dd');
                if (dropTargetDate !== iso) setDropTargetDate(iso);
              }}
              onDragLeave={() => setDropTargetDate(null)}
              onDrop={(e) => {
                e.preventDefault();
                const id = e.dataTransfer.getData('text/plain') || draggingApptId;
                setDropTargetDate(null);
                setDraggingApptId(null);
                if (id) rescheduleAppointment(id, format(day, 'yyyy-MM-dd'));
              }}
            >
              {filteredAppointments
                .filter(a => isSameDay(parseISO(a.appointment_date), day))
                .map(appt => (
                  <Card
                    key={appt.id}
                    draggable={canEditAppt}
                    onDragStart={(e) => {
                      if (!canEditAppt) return;
                      setDraggingApptId(appt.id);
                      e.dataTransfer.setData('text/plain', appt.id);
                      e.dataTransfer.effectAllowed = 'move';
                    }}
                    onDragEnd={() => { setDraggingApptId(null); setDropTargetDate(null); }}
                    className={`p-2 hover:shadow-md transition-shadow ${canEditAppt ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'} ${draggingApptId === appt.id ? 'opacity-50' : ''}`}
                  >
                    <div className="text-xs space-y-1">
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-mono text-[10px]">{appt.start_time?.substring(0, 5)}</span>
                        <div className="flex items-center gap-1">
                          <ChangeRequestBadge appointmentId={appt.id} />
                          <SlaChip appointmentDate={appt.appointment_date} startTime={appt.start_time} status={appt.status} />
                          <Badge className={`text-[9px] ${STATUS_COLORS[appt.status] || ''}`}>{appt.status}</Badge>
                        </div>
                      </div>
                      <p className="font-medium truncate cursor-pointer hover:text-primary hover:underline" onClick={(e) => { e.stopPropagation(); navigate(`/patient/${appt.patient_id}`); }}>{getPatientName(appt.patient_id)}</p>
                      <div className="flex items-center gap-1 flex-wrap">
                        <Badge variant="outline" className="text-[9px]">{appt.type}</Badge>
                        {appt.room && <span className="text-[10px] text-muted-foreground">Room: {appt.room}</span>}
                      </div>
                      {appt.provider_name && <p className="text-[9px] text-muted-foreground flex items-center gap-0.5"><User className="w-2.5 h-2.5" />{appt.provider_name}</p>}
                      {appt.checked_in_at && <div className="text-[9px] text-emerald-600 font-medium">✓ Checked In {format(new Date(appt.checked_in_at), 'HH:mm')}</div>}
                      <div className="flex gap-1 mt-1 flex-wrap">
                        {appt.status === 'pending_confirmation' && (
                          <>
                            <Button size="sm" variant="outline" className="h-5 text-[9px] px-1.5 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-900/20 dark:text-emerald-400" onClick={() => updateStatus(appt.id, 'scheduled')}>✓ Confirm</Button>
                            <Button size="sm" variant="ghost" className="h-5 text-[9px] px-1.5 text-destructive" onClick={() => updateStatus(appt.id, 'rejected')}>✗ Reject</Button>
                          </>
                        )}
                        {appt.status === 'scheduled' && (
                          <>
                            <Button size="sm" variant="outline" className="h-5 text-[9px] px-1.5" onClick={() => updateStatus(appt.id, 'confirmed')}>Confirm</Button>
                            <Button size="sm" variant="outline" className="h-5 text-[9px] px-1.5 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-900/20 dark:text-emerald-400" onClick={() => openCheckInDialog(appt)}>
                              <UserCheck className="w-3 h-3 mr-0.5" /> Check In
                            </Button>
                          </>
                        )}
                        {appt.status === 'confirmed' && (
                          <Button size="sm" variant="outline" className="h-5 text-[9px] px-1.5 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-900/20 dark:text-emerald-400" onClick={() => openCheckInDialog(appt)}>
                            <UserCheck className="w-3 h-3 mr-0.5" /> Check In
                          </Button>
                        )}
                        {appt.status === 'checked_in' && (
                          <Button size="sm" variant="outline" className="h-5 text-[9px] px-1.5" onClick={() => updateStatus(appt.id, 'in_progress')}>Start</Button>
                        )}
                        {appt.status === 'in_progress' && (
                          <Button size="sm" variant="outline" className="h-5 text-[9px] px-1.5" onClick={() => updateStatus(appt.id, 'completed')}>Complete</Button>
                        )}
                        {['scheduled', 'confirmed', 'pending_confirmation'].includes(appt.status) && (
                          <Button size="sm" variant="ghost" className="h-5 text-[9px] px-1.5 text-destructive" onClick={() => setCancelTarget(appt.id)}>Cancel</Button>
                        )}
                      </div>
                    </div>
                  </Card>
                ))}
            </div>
          </div>
        ))}
      </div>
      )}

      {/* Pending Requests */}
      {(() => {
        const pendingRequests = filteredAppointments.filter(a => a.status === 'pending_confirmation');
        if (pendingRequests.length === 0) return null;
        return (
          <Card className="border-amber-500/50 shadow-amber-500/10 shadow-lg">
            <CardHeader className="pb-2">
              <CardTitle className="text-sm flex items-center gap-2">
                <Clock className="w-4 h-4 text-amber-500" /> Pending Appointment Requests
                <Badge className="bg-amber-500 text-white">{pendingRequests.length}</Badge>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {pendingRequests.map(a => (
                <div key={a.id} className="flex items-center justify-between p-3 rounded-lg bg-amber-50 dark:bg-amber-900/10 border border-amber-200 dark:border-amber-800/30">
                  <div>
                    <p className="text-sm font-medium cursor-pointer hover:text-primary hover:underline" onClick={() => navigate(`/patient/${a.patient_id}`)}>{getPatientName(a.patient_id)}</p>
                    <p className="text-xs text-muted-foreground">{format(parseISO(a.appointment_date), 'dd/MM/yyyy')} at {a.start_time?.substring(0, 5)} • {a.type}{a.provider_name ? ` • ${a.provider_name}` : ''}</p>
                  </div>
                  <div className="flex gap-1">
                    <Button size="sm" className="h-7 text-xs gap-1" onClick={() => updateStatus(a.id, 'scheduled')}>
                      <CheckCircle className="w-3 h-3" /> Confirm
                    </Button>
                    <Button size="sm" variant="outline" className="h-7 text-xs text-destructive" onClick={() => updateStatus(a.id, 'rejected')}>
                      Reject
                    </Button>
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
                  <Badge className={STATUS_COLORS[a.status] || ''}>{a.status === 'pending_confirmation' ? 'pending' : a.status}</Badge>
                  {a.status === 'pending_confirmation' && (
                    <>
                      <Button size="sm" variant="outline" className="h-6 text-[9px] gap-1" onClick={() => updateStatus(a.id, 'scheduled')}>
                        <CheckCircle className="w-3 h-3" /> Confirm
                      </Button>
                      <Button size="sm" variant="ghost" className="h-6 text-[9px] text-destructive" onClick={() => updateStatus(a.id, 'rejected')}>Reject</Button>
                    </>
                  )}
                  {['scheduled', 'confirmed'].includes(a.status) && (
                    <Button size="sm" variant="outline" className="h-6 text-[9px] gap-1" onClick={() => openCheckInDialog(a)}>
                      <UserCheck className="w-3 h-3" /> Check In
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
        <DialogContent className="sm:max-w-sm">
          <DialogHeader><DialogTitle className="text-sm">Patient Check-In</DialogTitle></DialogHeader>
          {checkInAppt && (
            <div className="space-y-3">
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
                  <p className="text-[10px] text-amber-600">⚠ Doctor will be reassigned from {profiles[checkInAppt.provider_id] || 'Unknown'}</p>
                )}
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="ghost" size="sm" onClick={() => setCheckInDialogOpen(false)}>Cancel</Button>
            <Button size="sm" onClick={confirmCheckIn} disabled={checkInSaving || !checkInDoctorId} className="gap-1">
              <UserCheck className="w-3 h-3" />
              {checkInSaving ? 'Checking in...' : 'Confirm Check-In'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Create Dialog */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>New Appointment</DialogTitle></DialogHeader>
          <div className="space-y-3">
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
                  {filteredPatients.length > 0 && (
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
          <DialogFooter>
            <Button variant="ghost" size="sm" onClick={() => setDialogOpen(false)}>Cancel</Button>
            <Button size="sm" onClick={createAppointment} disabled={saving || !formPatientId}>
              {saving ? 'Creating...' : 'Create'}
            </Button>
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

      {/* Legacy BookingLinkDialog removed in favour of ShareBookingLinkDialog (booking_links). */}
      <ShareBookingLinkDialog
        open={shareV2Open}
        onOpenChange={setShareV2Open}
        providerId={effectiveUserId || user?.id || ''}
        providerName={user?.email || undefined}
        defaultScope="clinic_share"
      />
    </div>
  );
}

