import { useState, useEffect, lazy, Suspense } from 'react';
import { uploadAsset, linkAssetTo } from '@/services/assets';
import { friendlyUploadError, snapshotPickedFile } from '@/lib/upload-errors';
import PendingFilePreview from '@/components/PendingFilePreview';
import { ReadFailure } from '@/components/ui/read-failure';
import { firstReadError } from '@/lib/read-error';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { Calendar, FileText, ClipboardList, Stethoscope, Receipt, Bell, CheckCircle, CalendarPlus, Clock, Smile, Camera, Upload, Activity, MoreHorizontal } from 'lucide-react';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel,
  DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { useNotifications } from '@/hooks/useNotifications';
import { toast } from 'sonner';
import { format, differenceInMinutes, addDays } from 'date-fns';
import { sendNotification } from '@/lib/notifications';
import { SignedImage, SignedLink } from '@/components/SignedImage';
import PatientJourneyTimeline from '@/components/portal/PatientJourneyTimeline';
import NextStepsCard from '@/components/portal/NextStepsCard';
import PortalNotificationsFlyout from '@/components/portal/PortalNotificationsFlyout';
import AppointmentRescheduleDialog from '@/components/portal/AppointmentRescheduleDialog';
import { sanitizeHtml } from '@/lib/sanitize';
import PortalConsentSignDialog from '@/components/portal/PortalConsentSignDialog';

// Heavy widget — only mount when user opens its tab.
const PatientAlignersTab = lazy(() => import('@/components/aligner/PatientAlignersTab'));

interface SlotInfo { slot_start: string; slot_end: string; is_available: boolean; }

const TabFallback = () => (
  <div className="p-6 space-y-2">
    <div className="h-6 w-40 bg-muted animate-pulse rounded" />
    <div className="h-32 bg-muted animate-pulse rounded" />
  </div>
);

export default function PatientPortal() {
  const { user } = useAuth();
  const { notifications, unreadCount, markRead } = useNotifications();

  const [appointments, setAppointments] = useState<any[]>([]);
  const [treatmentPlans, setTreatmentPlans] = useState<any[]>([]);
  const [consents, setConsents] = useState<any[]>([]);
  const [procedures, setProcedures] = useState<any[]>([]);
  const [invoices, setInvoices] = useState<any[]>([]);
  const [receipts, setReceipts] = useState<any[]>([]);
  const [clinicalNotes, setClinicalNotes] = useState<any[]>([]);
  const [progressAssets, setProgressAssets] = useState<any[]>([]);
  const [patients, setPatients] = useState<{ id: string; patient_name: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [pendingProgressFile, setPendingProgressFile] = useState<File | null>(null);
  const [activeTab, setActiveTab] = useState('today');
  const [alignerDue, setAlignerDue] = useState<{ treatment_id: string; aligner_number: number; due_date: string } | null>(null);
  const [rescheduleAppt, setRescheduleAppt] = useState<any | null>(null);
  const [signingConsent, setSigningConsent] = useState<any | null>(null);

  // Slot booking
  const [providers, setProviders] = useState<{ user_id: string; display_name: string }[]>([]);
  const [selectedProvider, setSelectedProvider] = useState('');
  const [selectedDate, setSelectedDate] = useState(format(addDays(new Date(), 1), 'yyyy-MM-dd'));
  const [slots, setSlots] = useState<SlotInfo[]>([]);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [selectedSlot, setSelectedSlot] = useState<string | null>(null);
  const [bookingType, setBookingType] = useState('consultation');
  const [bookingSaving, setBookingSaving] = useState(false);

  useEffect(() => { if (user) loadData(); }, [user]);

  const loadData = async () => {
    setLoadError(null);
    const assignmentsRes = await supabase.from('user_assignments')
      .select('assignment_value').eq('user_id', user!.id).eq('assignment_type', 'patient')
      .or(`expires_at.is.null,expires_at.gt.${new Date().toISOString()}`);
    if (assignmentsRes.error) {
      setLoadError(firstReadError(assignmentsRes));
      setLoading(false);
      return;
    }
    const pIds = (assignmentsRes.data || []).map(a => a.assignment_value);

    if (pIds.length === 0) {
      setLoading(false);
      // Still load providers so the booking tab is functional even with no linked patient yet.
      const { data: doctorRoles } = await supabase.from('user_roles').select('user_id').in('role', ['doctor', 'admin']);
      if (doctorRoles) {
        const uids = doctorRoles.map(r => r.user_id);
        const { data: profs } = await supabase.from('profiles_public').select('user_id, display_name').in('user_id', uids);
        setProviders((profs || []).filter((p): p is { user_id: string; display_name: string | null } => !!p.user_id).map(p => ({ user_id: p.user_id, display_name: p.display_name || 'Doctor' })));
      }
      return;
    }

    const [
      patientsRes, appts, plans, consentsRes, procs, invoicesRes, notesRes, assetsRes, doctorRoles
    ] = await Promise.all([
      supabase.from('patients').select('id, patient_name').in('id', pIds),
      supabase.from('appointments').select('*').in('patient_id', pIds).eq('is_deleted', false).order('appointment_date', { ascending: false }),
      supabase.from('treatment_plan_options').select('*').in('patient_id', pIds).neq('status', 'draft').eq('is_deleted', false),
      supabase.from('patient_consents').select('*').in('patient_id', pIds).eq('is_deleted', false).order('created_at', { ascending: false }),
      supabase.from('procedure_records').select('*').in('patient_id', pIds).eq('is_deleted', false).order('created_at', { ascending: false }),
      supabase.from('invoices').select('*').in('patient_id', pIds).eq('is_deleted', false).order('created_at', { ascending: false }),
      supabase.from('clinical_notes').select('*').in('patient_id', pIds).eq('is_deleted', false).order('created_at', { ascending: false }).limit(20),
      supabase.from('assets').select('*').in('case_id', pIds).contains('tags', ['patient-upload']).eq('is_deleted', false).order('created_at', { ascending: false }),
      supabase.from('user_roles').select('user_id').in('role', ['doctor', 'admin']),
    ]);
    // Receipts belong to bills, not directly to a project.
    const invoiceIds = (invoicesRes.data || []).map((i: any) => i.id);
    const receiptsRes: any = invoiceIds.length === 0
      ? { data: [], error: null }
      : await supabase.from('receipts' as any).select('*').in('invoice_id', invoiceIds).eq('is_deleted', false).order('created_at', { ascending: false });

    // A patient must never be shown an empty portal because a read failed —
    // treatment, consent and money would silently look like "nothing here".
    const err = firstReadError(patientsRes, appts, plans, consentsRes, procs, invoicesRes, notesRes, assetsRes, receiptsRes);
    if (err) {
      setLoadError(err);
      setLoading(false);
      return;
    }

    setPatients(patientsRes.data || []);
    setAppointments(appts.data || []);
    setTreatmentPlans(plans.data || []);
    setProcedures(procs.data || []);
    setInvoices(invoicesRes.data || []);
    setReceipts(receiptsRes.data || []);
    setClinicalNotes(notesRes.data || []);
    setProgressAssets(assetsRes.data || []);

    // Soonest unconfirmed aligner change across this patient's treatments.
    const { data: treatments } = await supabase
      .from('aligner_treatments').select('id').in('patient_id', pIds);
    const tIds = (treatments || []).map(t => t.id);
    if (tIds.length > 0) {
      const { data: dueRow } = await supabase
        .from('aligner_changes')
        .select('treatment_id, aligner_number, due_date')
        .in('treatment_id', tIds)
        .is('confirmed_at', null)
        .order('due_date', { ascending: true })
        .limit(1)
        .maybeSingle();
      setAlignerDue(dueRow || null);
    } else setAlignerDue(null);

    if (doctorRoles.data) {
      const uids = doctorRoles.data.map(r => r.user_id);
      const { data: profs } = await supabase.from('profiles_public').select('user_id, display_name').in('user_id', uids);
      setProviders((profs || []).filter((p): p is { user_id: string; display_name: string | null } => !!p.user_id).map(p => ({ user_id: p.user_id, display_name: p.display_name || 'Doctor' })));
    }

    const consentData = consentsRes.data || [];
    if (consentData.length > 0) {
      const templateIds = [...new Set(consentData.map(c => c.template_id).filter(Boolean))];
      const { data: templateNames } = await supabase.from('consent_templates').select('id, name').in('id', templateIds);
      const tMap: Record<string, string> = {};
      (templateNames || []).forEach(t => { tMap[t.id] = t.name; });
      setConsents(consentData.map(c => ({ ...c, template_name: tMap[c.template_id] || 'Consent Form' })));
    } else setConsents([]);

    setLoading(false);
  };

  const loadSlots = async () => {
    if (!selectedProvider || !selectedDate) return;
    setSlotsLoading(true);
    const { data, error } = await supabase.rpc('get_available_slots', {
      _provider_id: selectedProvider, _date: selectedDate,
    });
    if (error) { toast.error('Failed to load availability'); console.error(error); }
    setSlots((data as SlotInfo[]) || []);
    setSelectedSlot(null);
    setSlotsLoading(false);
  };

  useEffect(() => { if (selectedProvider && selectedDate) loadSlots(); }, [selectedProvider, selectedDate]);

  const requestAppointment = async () => {
    if (!user || !selectedSlot || !selectedProvider || patients.length === 0) return;
    setBookingSaving(true);
    const providerName = providers.find(p => p.user_id === selectedProvider)?.display_name || null;
    const { error } = await supabase.from('appointments').insert({
      patient_id: patients[0].id,
      provider_id: selectedProvider,
      provider_name: providerName,
      appointment_date: selectedDate,
      start_time: selectedSlot,
      duration_minutes: 30,
      type: bookingType,
      status: 'pending_confirmation',
      created_by: user.id,
    });
    if (error) { toast.error('Failed to request appointment'); console.error(error); }
    else {
      toast.success('Appointment requested! You will be notified once confirmed.');
      // Notify the chosen provider AND broadcast to admin/coordinator/customer_agent
      // so the request never gets stuck waiting on a single inbox.
      const baseArgs = {
        eventType: 'appointment_requested',
        placeholders: { patient_name: patients[0].patient_name, date: selectedDate, time: selectedSlot, type: bookingType },
        link: '/appointments',
        patientId: patients[0].id,
      } as const;
      sendNotification({ ...baseArgs, userId: selectedProvider });
      try {
        const { data: staff } = await supabase
          .from('user_roles')
          .select('user_id')
          .in('role', ['admin', 'coordinator', 'customer_agent'] as never);
        const recipients = Array.from(new Set((staff || []).map((r: any) => r.user_id).filter((id: string) => id && id !== selectedProvider)));
        await Promise.all(recipients.map((uid) => sendNotification({ ...baseArgs, userId: uid })));
      } catch (e) { console.warn('staff broadcast failed', e); }
      setSelectedSlot(null); loadSlots(); loadData();
    }
    setBookingSaving(false);
  };

  const handleCheckIn = async (appointmentId: string) => {
    const { error } = await supabase.from('appointments').update({
      checked_in_at: new Date().toISOString(), checked_in_by: user!.id, status: 'checked_in',
    }).eq('id', appointmentId);
    if (error) { toast.error('Check-in failed'); return; }
    toast.success('Checked in successfully!'); loadData();
  };

  // Called after PortalConsentSignDialog stored the signature.
  const handleSignConsent = async (consentId: string) => {
    const consent = consents.find(c => c.id === consentId);
    if (consent && patients.length > 0) {
      sendNotification({
        eventType: 'consent_signed',
        placeholders: { patient_name: patients[0].patient_name, consent_name: consent.template_name || 'Consent Form' },
        link: `/patient/${patients[0].id}`, patientId: patients[0].id,
      });
    }
    loadData();
  };

  const handlePlanAction = async (planId: string, action: 'approved' | 'rejected') => {
    const { error } = await supabase.from('treatment_plan_options').update({
      status: action,
      ...(action === 'approved' ? { finalized_at: new Date().toISOString(), finalized_by: user!.id } : {}),
    }).eq('id', planId);
    if (error) { toast.error(`Failed to ${action === 'approved' ? 'approve' : 'reject'} plan`); return; }
    toast.success(`Plan ${action}`); loadData();
  };

  const chooseProgressFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try { setPendingProgressFile(await snapshotPickedFile(file)); }
    catch (err) { toast.error(friendlyUploadError(err, file.name)); }
  };

  const handleProgressUpload = async () => {
    const file = pendingProgressFile;
    if (!file || !user || patients.length === 0) return;
    setUploading(true);
    try {
      const up = await uploadAsset(file, {
        context: 'progress',
        caseId: patients[0].id,
        folder: `progress/${patients[0].id}`,
        tags: ['patient-upload', 'progress'],
        category: 'Progress Photo',
      });
      await linkAssetTo(up.asset_id, 'patient', patients[0].id);

      sendNotification({
        eventType: 'progress_photo_uploaded',
        placeholders: { patient_name: patients[0].patient_name, file_name: file.name },
        link: `/patient/${patients[0].id}`,
        patientId: patients[0].id,
      });

      toast.success('Photo uploaded — your care team has been notified');
      setPendingProgressFile(null);
      loadData();
    } catch (err: any) {
      toast.error(friendlyUploadError(err, file?.name));
    } finally { setUploading(false); }
  };

  const canCheckIn = (appt: any) => {
    if (!['scheduled', 'confirmed'].includes(appt.status) || appt.checked_in_at) return false;
    const apptTime = new Date(`${appt.appointment_date}T${appt.start_time}`);
    const diff = differenceInMinutes(apptTime, new Date());
    return diff <= 30 && diff >= -60;
  };

  const unsignedConsents = consents.filter(c => c.status === 'draft');
  const pendingPlans = treatmentPlans.filter(p => p.status === 'finalized' || p.status === 'published');
  const outstandingInvoices = invoices.filter(i => ['sent', 'partially_paid'].includes(i.status));

  if (loading) return <div className="min-h-screen flex items-center justify-center"><div className="animate-pulse text-muted-foreground">Loading your portal...</div></div>;
  if (loadError) return (
    <div className="min-h-screen flex items-center justify-center p-6">
      <ReadFailure
        what="your portal"
        detail={loadError}
        onRetry={() => { setLoading(true); loadData(); }}
        className="max-w-md"
      />
    </div>
  );

  const primaryPatient = patients[0];

  const handleConfirmAligner = async (treatmentId: string, alignerNumber: number) => {
    const { error } = await supabase.from('aligner_changes').update({
      confirmed_at: new Date().toISOString(),
      confirmed_via: 'patient_portal',
    }).eq('treatment_id', treatmentId).eq('aligner_number', alignerNumber).is('confirmed_at', null);
    if (error) { toast.error('Could not confirm — please try again'); return; }
    toast.success(`Aligner #${alignerNumber} confirmed. Thank you!`);
    loadData();
  };

  return (
    <div className="space-y-4 p-1 pb-24 md:pb-1">
      {/* Mobile bottom nav — thumb-reach navigation across the 4 main sections.
          Hidden ≥md where the top tab bar is comfortable. */}
      <nav
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-background/95 backdrop-blur-xs border-t border-border pb-[env(safe-area-inset-bottom)]"
        aria-label="Patient portal navigation"
      >
        <div className="grid grid-cols-4 gap-0">
          {[
            { id: 'today', label: 'Today', icon: Activity },
            { id: 'aligners', label: 'Aligners', icon: Smile, dot: !!alignerDue },
            { id: 'appointments', label: 'Care', icon: Calendar },
            { id: 'invoices', label: 'Billing', icon: Receipt },
          ].map(({ id, label, icon: Icon, dot }) => (
            <button
              key={id}
              type="button"
              onClick={() => { setActiveTab(id); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
              className={`relative flex flex-col items-center justify-center gap-0.5 py-2 text-[10px] font-medium transition-colors
                ${activeTab === id ? 'text-primary' : 'text-muted-foreground hover:text-foreground'}`}
            >
              <Icon className="w-5 h-5" />
              {label}
              {dot && <span className="absolute top-1.5 right-[28%] w-1.5 h-1.5 rounded-full bg-warning" aria-hidden />}
            </button>
          ))}
        </div>
      </nav>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold">My Health Portal</h1>
          {primaryPatient ? (
            <p className="text-sm text-muted-foreground">Welcome, <span className="font-medium text-foreground">{primaryPatient.patient_name}</span></p>
          ) : (
            <p className="text-sm text-muted-foreground">Your portal — your care team will link your records shortly.</p>
          )}
        </div>
        <PortalNotificationsFlyout />
      </div>

      <NextStepsCard
        appointments={appointments}
        consents={consents}
        invoices={invoices.map((i: any) => ({
          id: i.id, status: i.status, balance_due: i.balance_due,
          invoice_number: i.invoice_number, display_id: i.display_id,
        }))}
        alignerDue={alignerDue}
        onNavigateTab={(tab) => setActiveTab(tab)}
        onConfirmAligner={handleConfirmAligner}
        onReschedule={(apptId) => {
          const appt = appointments.find(a => a.id === apptId);
          if (appt) setRescheduleAppt(appt);
        }}
      />

      <Tabs value={activeTab} onValueChange={setActiveTab}>
        {/* Primary nav — mobile-first 4 pills + a "More" dropdown for the long tail.
            Aligners is promoted into the primary row so patients always see it. */}
        <TabsList className="h-auto w-full flex-wrap gap-1 justify-start bg-muted/40 p-1">
          <TabsTrigger value="today" className="text-xs gap-1 h-9 px-3"><Activity className="w-3.5 h-3.5" /> Today</TabsTrigger>
          <TabsTrigger value="aligners" className="text-xs gap-1 h-9 px-3 relative">
            <Smile className="w-3.5 h-3.5" /> Aligners
            {alignerDue && <span className="absolute -top-1 -right-1 w-2 h-2 rounded-full bg-warning" aria-hidden />}
          </TabsTrigger>
          <TabsTrigger value="appointments" className="text-xs gap-1 h-9 px-3"><Calendar className="w-3.5 h-3.5" /> Care</TabsTrigger>
          <TabsTrigger value="invoices" className="text-xs gap-1 h-9 px-3"><Receipt className="w-3.5 h-3.5" /> Billing</TabsTrigger>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="sm" className="text-xs gap-1 h-9 px-3 ml-auto">
                <MoreHorizontal className="w-3.5 h-3.5" /> More
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48">
              <DropdownMenuLabel className="text-[10px] uppercase tracking-wider text-muted-foreground">My Care</DropdownMenuLabel>
              <DropdownMenuItem onClick={() => setActiveTab('book')}><CalendarPlus className="w-3.5 h-3.5 mr-2" /> Book a slot</DropdownMenuItem>
              <DropdownMenuItem onClick={() => setActiveTab('plans')}><ClipboardList className="w-3.5 h-3.5 mr-2" /> Treatment plans</DropdownMenuItem>
              <DropdownMenuItem onClick={() => setActiveTab('procedures')}><Stethoscope className="w-3.5 h-3.5 mr-2" /> Procedures</DropdownMenuItem>
              <DropdownMenuItem onClick={() => setActiveTab('notes')}><FileText className="w-3.5 h-3.5 mr-2" /> Clinical notes</DropdownMenuItem>
              <DropdownMenuItem onClick={() => setActiveTab('progress')}><Camera className="w-3.5 h-3.5 mr-2" /> Progress photos</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuLabel className="text-[10px] uppercase tracking-wider text-muted-foreground">Docs & Money</DropdownMenuLabel>
              <DropdownMenuItem onClick={() => setActiveTab('consents')}><FileText className="w-3.5 h-3.5 mr-2" /> Consents</DropdownMenuItem>
              <DropdownMenuItem onClick={() => setActiveTab('receipts')}><Receipt className="w-3.5 h-3.5 mr-2" /> Receipts</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </TabsList>

        {/* Today — patient-friendly landing: journey timeline + active aligner card */}
        <TabsContent value="today" className="space-y-3">
          {/* Aligner mini-tracker (only when a treatment is active) */}
          {alignerDue && patients[0] && (
            <Card className="border-warning/50 bg-warning/5">
              <CardContent className="p-4 flex items-center gap-3">
                <div className="w-10 h-10 rounded-full bg-warning/20 flex items-center justify-center shrink-0">
                  <Smile className="w-5 h-5 text-warning-foreground" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium">Aligner #{alignerDue.aligner_number} change</p>
                  <p className="text-xs text-muted-foreground">Due {format(new Date(alignerDue.due_date), 'dd/MM/yyyy')}</p>
                </div>
                <Button size="sm" className="h-8" onClick={() => setActiveTab('aligners')}>Track</Button>
              </CardContent>
            </Card>
          )}
          <PatientJourneyTimeline
            patientIds={patients.map(p => p.id)}
            onNavigateTab={(tab) => {
              const map: Record<string, string> = { plans: 'plans', consents: 'consents', invoices: 'invoices', aligners: 'aligners', appointments: 'appointments', progress: 'progress' };
              setActiveTab(map[tab] || 'appointments');
            }}
          />
        </TabsContent>

        {/* Appointments */}
        <TabsContent value="appointments" className="space-y-2">
          {appointments.length === 0 && <Card className="p-8 text-center"><p className="text-muted-foreground text-sm">No appointments</p></Card>}
          {appointments.map(a => {
            const canReschedule = ['pending_confirmation', 'scheduled', 'confirmed'].includes(a.status) && !a.checked_in_at;
            return (
              <Card key={a.id}>
                <CardContent className="p-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-sm font-medium">{format(new Date(a.appointment_date), 'dd/MM/yyyy')} at {a.start_time?.substring(0, 5)}</p>
                      <p className="text-xs text-muted-foreground capitalize">{a.type} • {a.duration_minutes}min</p>
                      {a.provider_name && <p className="text-xs text-muted-foreground">Dr. {a.provider_name}</p>}
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge variant="outline" className="text-xs capitalize">
                        {a.checked_in_at ? 'checked in' : a.status === 'pending_confirmation' ? 'pending' : a.status}
                      </Badge>
                      {canReschedule && (
                        <Button size="sm" variant="outline" className="h-9 text-xs" onClick={() => setRescheduleAppt(a)}>
                          Reschedule
                        </Button>
                      )}
                      {canCheckIn(a) && (
                        <Button size="sm" className="h-9 text-xs gap-1 min-w-[100px]" onClick={() => handleCheckIn(a.id)}>
                          <CheckCircle className="w-3 h-3" /> Check In
                        </Button>
                      )}
                    </div>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </TabsContent>

        {/* Book Slot */}
        <TabsContent value="book" className="space-y-4">
          <Card>
            <CardContent className="p-4 space-y-4">
              <h3 className="text-sm font-semibold">Request an Appointment</h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs">Provider</Label>
                  <SearchableSelect
                    value={selectedProvider}
                    onValueChange={setSelectedProvider}
                    className="h-10"
                    placeholder="Select doctor..."
                    searchPlaceholder="Search doctors…"
                    options={providers.map(p => ({ value: p.user_id, label: p.display_name }))}
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Date</Label>
                  <Input type="date" className="h-10" value={selectedDate}
                    min={format(addDays(new Date(), 1), 'yyyy-MM-dd')}
                    onChange={e => setSelectedDate(e.target.value)} />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Type</Label>
                  <Select value={bookingType} onValueChange={setBookingType}>
                    <SelectTrigger className="h-10"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="consultation">Consultation</SelectItem>
                      <SelectItem value="followup">Follow-up</SelectItem>
                      <SelectItem value="checkup">Checkup</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
              {selectedProvider && selectedDate && (
                <div className="space-y-2">
                  <p className="text-xs font-medium text-muted-foreground">Available Slots</p>
                  {slotsLoading ? <p className="text-xs text-muted-foreground text-center py-4">Loading availability...</p>
                    : slots.length === 0 ? <p className="text-xs text-muted-foreground text-center py-4">No slots available</p>
                    : (
                      <div className="grid grid-cols-4 sm:grid-cols-6 gap-2">
                        {slots.map(slot => (
                          <Button key={slot.slot_start}
                            variant={selectedSlot === slot.slot_start ? 'default' : slot.is_available ? 'outline' : 'ghost'}
                            size="sm"
                            className={`h-10 text-xs ${!slot.is_available ? 'opacity-40 cursor-not-allowed line-through' : ''}`}
                            disabled={!slot.is_available}
                            onClick={() => setSelectedSlot(slot.slot_start)}>
                            <Clock className="w-3 h-3 mr-1" />{slot.slot_start.substring(0, 5)}
                          </Button>
                        ))}
                      </div>
                    )}
                  {selectedSlot && (
                    <div className="flex items-center gap-3 pt-2 border-t">
                      <div className="flex-1">
                        <p className="text-sm">
                          <span className="font-medium">{format(new Date(selectedDate), 'dd MMM yyyy')}</span> at{' '}
                          <span className="font-bold">{selectedSlot.substring(0, 5)}</span> with{' '}
                          <span className="font-medium">{providers.find(p => p.user_id === selectedProvider)?.display_name}</span>
                        </p>
                      </div>
                      <Button className="h-10 gap-1" onClick={requestAppointment} disabled={bookingSaving || patients.length === 0}>
                        <CalendarPlus className="w-4 h-4" />
                        {bookingSaving ? 'Requesting...' : 'Request Appointment'}
                      </Button>
                    </div>
                  )}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* Aligners — lazy-loaded */}
        <TabsContent value="aligners">
          {patients.length === 0 ? (
            <Card className="p-8 text-center"><p className="text-muted-foreground text-sm">No aligner treatments — your care team will set this up.</p></Card>
          ) : (
            <div className="space-y-6">
              {patients.map(p => (
                <Suspense key={p.id} fallback={<TabFallback />}>
                  <PatientAlignersTab patientId={p.id} patientName={p.patient_name} canManage={false} />
                </Suspense>
              ))}
            </div>
          )}
        </TabsContent>

        {/* Treatment Plans */}
        <TabsContent value="plans" className="space-y-2">
          {treatmentPlans.length === 0 && <Card className="p-8 text-center"><p className="text-muted-foreground text-sm">No treatment plans available</p></Card>}
          {treatmentPlans.map(p => (
            <Card key={p.id}>
              <CardContent className="p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm font-medium">{p.option_name}</p>
                    {p.description && <p className="text-xs text-muted-foreground">{p.description}</p>}
                    {p.total_estimate && <p className="text-xs font-medium mt-1">Estimate: ${p.total_estimate?.toLocaleString()}</p>}
                  </div>
                  <Badge variant={p.status === 'approved' ? 'default' : 'outline'} className="text-xs capitalize">{String(p.status ?? '').replace(/_/g, ' ')}</Badge>
                </div>
                <div className="flex gap-1 flex-wrap">
                  {((p.procedures as any[]) || []).map((proc: any, i: number) => (
                    <Badge key={i} variant="secondary" className="text-[9px]">{proc.procedure_name}</Badge>
                  ))}
                </div>
                {(p.status === 'finalized' || p.status === 'published') && (
                  <div className="flex gap-2 pt-1">
                    <Button size="sm" className="h-9 text-xs gap-1" onClick={() => handlePlanAction(p.id, 'approved')}>
                      <CheckCircle className="w-3 h-3" /> Approve
                    </Button>
                    <Button size="sm" variant="outline" className="h-9 text-xs" onClick={() => handlePlanAction(p.id, 'rejected')}>
                      Decline
                    </Button>
                  </div>
                )}
              </CardContent>
            </Card>
          ))}
        </TabsContent>

        {/* Clinical Notes — patient-friendly summary */}
        <TabsContent value="notes" className="space-y-2">
          {clinicalNotes.length === 0 && <Card className="p-8 text-center"><p className="text-muted-foreground text-sm">No visit notes yet</p></Card>}
          {clinicalNotes.map(n => (
            <Card key={n.id}>
              <CardContent className="p-4 space-y-1">
                <div className="flex items-center justify-between">
                  <p className="text-sm font-medium capitalize">{n.note_type || 'Visit'} note</p>
                  <span className="text-[10px] text-muted-foreground">{format(new Date(n.created_at), 'dd/MM/yyyy HH:mm')}</span>
                </div>
                {n.subjective && <p className="text-xs"><span className="font-medium">Reported: </span>{n.subjective}</p>}
                {n.assessment && <p className="text-xs"><span className="font-medium">Assessment: </span>{n.assessment}</p>}
                {n.plan_text && <p className="text-xs"><span className="font-medium">Next steps: </span>{n.plan_text}</p>}
              </CardContent>
            </Card>
          ))}
        </TabsContent>

        {/* Procedures */}
        <TabsContent value="procedures" className="space-y-2">
          {procedures.length === 0 && <Card className="p-8 text-center"><p className="text-muted-foreground text-sm">No procedures</p></Card>}
          {procedures.map(proc => (
            <Card key={proc.id}>
              <CardContent className="p-4">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm font-medium">{proc.procedure_name}</p>
                    {proc.tooth_numbers?.length > 0 && <p className="text-xs text-muted-foreground">Teeth: {proc.tooth_numbers.join(', ')}</p>}
                    <span className="text-[10px] text-muted-foreground">{format(new Date(proc.created_at), 'dd/MM/yyyy HH:mm')}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant="outline" className="text-xs capitalize">{String(proc.status ?? '').replace(/_/g, ' ')}</Badge>
                    {proc.fee > 0 && <span className="text-xs font-medium">${proc.fee.toLocaleString()}</span>}
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </TabsContent>

        {/* Consents */}
        <TabsContent value="consents" className="space-y-2">
          {consents.length === 0 && <Card className="p-8 text-center"><p className="text-muted-foreground text-sm">No consent forms</p></Card>}
          {consents.map(c => (
            <Card key={c.id}>
              <CardContent className="p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm font-medium">{c.template_name}</p>
                    <div className="flex items-center gap-2 mt-1">
                      <Badge variant={c.status === 'signed' ? 'default' : 'secondary'} className="text-[9px] capitalize">{String(c.status ?? '').replace(/_/g, ' ')}</Badge>
                      {c.signed_at && <span className="text-[10px] text-muted-foreground">{format(new Date(c.signed_at), 'dd/MM/yyyy HH:mm')}</span>}
                    </div>
                  </div>
                  {c.status === 'draft' && (
                    <Button size="sm" className="h-9 text-xs gap-1" onClick={() => setSigningConsent(c)}>
                      <CheckCircle className="w-3 h-3" /> I Agree & Sign
                    </Button>
                  )}
                </div>
                {c.generated_html && c.status === 'draft' && (
                  <div className="prose prose-sm max-w-none border rounded p-3 bg-muted/30 max-h-48 overflow-y-auto text-xs" dangerouslySetInnerHTML={{ __html: sanitizeHtml(c.generated_html) }} />
                )}
              </CardContent>
            </Card>
          ))}
        </TabsContent>

        {/* Invoices */}
        <TabsContent value="invoices" className="space-y-2">
          {invoices.length === 0 && <Card className="p-8 text-center"><p className="text-muted-foreground text-sm">No invoices</p></Card>}
          {invoices.map(inv => (
            <Card key={inv.id}>
              <CardContent className="p-4">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm font-medium">{inv.invoice_number || inv.display_id || 'Invoice'}</p>
                    <p className="text-xs text-muted-foreground">{format(new Date(inv.created_at), 'dd/MM/yyyy')}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-sm font-bold">${(inv.amount_usd || 0).toLocaleString()}</p>
                    <Badge variant={inv.status === 'paid' ? 'default' : 'outline'} className="text-[9px] capitalize">{String(inv.status ?? '').replace(/_/g, ' ')}</Badge>
                    {inv.balance_due > 0 && <p className="text-[10px] text-destructive">Balance: ${inv.balance_due.toLocaleString()}</p>}
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </TabsContent>

        {/* Receipts */}
        <TabsContent value="receipts" className="space-y-2">
          {receipts.length === 0 && <Card className="p-8 text-center"><p className="text-muted-foreground text-sm">No payment receipts yet</p></Card>}
          {receipts.map(r => (
            <Card key={r.id}>
              <CardContent className="p-4">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm font-medium">{r.receipt_number || r.display_id || 'Receipt'}</p>
                    <p className="text-xs text-muted-foreground">
                      {format(new Date(r.payment_date || r.created_at), 'dd/MM/yyyy')}
                      {r.payment_method && ` • ${r.payment_method}`}
                    </p>
                  </div>
                  <p className="text-sm font-bold">${(r.amount || 0).toLocaleString()}</p>
                </div>
              </CardContent>
            </Card>
          ))}
        </TabsContent>

        {/* Progress photos */}
        <TabsContent value="progress" className="space-y-3">
          <Card>
            <CardContent className="p-4 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-medium">Share progress photos</p>
                  <p className="text-xs text-muted-foreground">Choose and preview a picture, then share it with your care team.</p>
                </div>
                <label className="cursor-pointer shrink-0">
                  <input type="file" accept="image/*" className="hidden" onChange={chooseProgressFile} disabled={uploading || patients.length === 0} />
                  <span className="inline-flex items-center gap-1 px-3 h-9 text-xs rounded-md border hover:bg-accent">
                    <Upload className="w-3 h-3" /> Choose photo
                  </span>
                </label>
              </div>
              {pendingProgressFile && (
                <div className="flex flex-wrap items-center gap-2 rounded-md border p-2">
                  <PendingFilePreview file={pendingProgressFile} className="max-w-[16rem] text-xs" />
                  <Button size="sm" className="ml-auto" onClick={handleProgressUpload} disabled={uploading}>
                    {uploading ? 'Sharing…' : 'Share photo'}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setPendingProgressFile(null)} disabled={uploading}>Remove</Button>
                </div>
              )}
            </CardContent>
          </Card>
          {progressAssets.length === 0 ? (
            <Card className="p-8 text-center"><p className="text-muted-foreground text-sm">No progress photos uploaded yet</p></Card>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
              {progressAssets.map(a => (
                <SignedLink key={a.id} href={a.file_url} target="_blank" rel="noreferrer" className="block group">
                  <div className="aspect-square rounded-md overflow-hidden bg-muted">
                    <SignedImage src={a.file_url} alt={a.original_name || 'Progress'} loading="lazy"
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform" />
                  </div>
                  <p className="text-[10px] text-muted-foreground mt-1 truncate">{format(new Date(a.created_at), 'dd/MM/yyyy HH:mm')}</p>
                </SignedLink>
              ))}
            </div>
          )}
        </TabsContent>

        {/* Notifications — uses shared context */}
        <TabsContent value="notifications" className="space-y-2">
          {notifications.length === 0 && <Card className="p-8 text-center"><p className="text-muted-foreground text-sm">No notifications</p></Card>}
          {notifications.map(n => (
            <Card key={n.id} className={`cursor-pointer transition-colors ${!n.is_read ? 'border-primary/30 bg-primary/5' : ''}`} onClick={() => markRead(n.id)}>
              <CardContent className="p-4">
                <div className="flex items-center justify-between">
                  <div>
                    <p className={`text-sm ${!n.is_read ? 'font-semibold' : 'font-medium'}`}>{n.title}</p>
                    {n.body && <p className="text-xs text-muted-foreground">{n.body}</p>}
                    <span className="text-[10px] text-muted-foreground">{format(new Date(n.created_at), 'dd/MM/yyyy HH:mm')}</span>
                  </div>
                  {!n.is_read && <div className="w-2 h-2 rounded-full bg-primary" />}
                </div>
              </CardContent>
            </Card>
          ))}
        </TabsContent>
      </Tabs>

      {signingConsent && (
        <PortalConsentSignDialog
          open={!!signingConsent}
          onOpenChange={(v) => { if (!v) setSigningConsent(null); }}
          consentId={signingConsent.id}
          templateName={signingConsent.template_name || "Consent form"}
          defaultName={patients[0]?.patient_name || ""}
          onSigned={() => handleSignConsent(signingConsent.id)}
        />
      )}
      <AppointmentRescheduleDialog
        appt={rescheduleAppt}
        open={!!rescheduleAppt}
        onOpenChange={(v) => { if (!v) setRescheduleAppt(null); }}
        onDone={() => { setRescheduleAppt(null); loadData(); }}
      />
    </div>
  );
}
