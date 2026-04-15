import { useState, useEffect } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { Calendar, FileText, ClipboardList, Stethoscope, Receipt, Bell, CheckCircle, CalendarPlus, Clock } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { toast } from 'sonner';
import { format, differenceInMinutes, addDays } from 'date-fns';
import { sendNotification } from '@/lib/notifications';

interface SlotInfo {
  slot_start: string;
  slot_end: string;
  is_available: boolean;
}

export default function PatientPortal() {
  const { user } = useAuth();
  const [appointments, setAppointments] = useState<any[]>([]);
  const [treatmentPlans, setTreatmentPlans] = useState<any[]>([]);
  const [consents, setConsents] = useState<any[]>([]);
  const [procedures, setProcedures] = useState<any[]>([]);
  const [invoices, setInvoices] = useState<any[]>([]);
  const [notifications, setNotifications] = useState<any[]>([]);
  const [patientIds, setPatientIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);

  // Slot booking state
  const [providers, setProviders] = useState<{ user_id: string; display_name: string }[]>([]);
  const [selectedProvider, setSelectedProvider] = useState('');
  const [selectedDate, setSelectedDate] = useState(format(addDays(new Date(), 1), 'yyyy-MM-dd'));
  const [slots, setSlots] = useState<SlotInfo[]>([]);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [selectedSlot, setSelectedSlot] = useState<string | null>(null);
  const [bookingType, setBookingType] = useState('consultation');
  const [bookingSaving, setBookingSaving] = useState(false);

  useEffect(() => {
    if (user) loadData();
  }, [user]);

  const loadData = async () => {
    const { data: assignments } = await supabase.from('user_assignments')
      .select('assignment_value').eq('user_id', user!.id).eq('assignment_type', 'patient');

    const pIds = (assignments || []).map(a => a.assignment_value);
    setPatientIds(pIds);

    // Load providers (doctors)
    const { data: doctorRoles } = await supabase.from('user_roles').select('user_id').in('role', ['doctor', 'admin']);
    if (doctorRoles) {
      const uids = doctorRoles.map(r => r.user_id);
      const { data: profs } = await supabase.from('profiles_public').select('user_id, display_name').in('user_id', uids);
      setProviders((profs || []).map(p => ({ user_id: p.user_id, display_name: p.display_name || 'Doctor' })));
    }

    if (pIds.length === 0) { setLoading(false); return; }

    const [appts, plans, consentsRes, procs, invoicesRes, notifsRes] = await Promise.all([
      supabase.from('appointments').select('*').in('patient_id', pIds).eq('is_deleted', false).order('appointment_date', { ascending: false }),
      supabase.from('treatment_plan_options').select('*').in('patient_id', pIds).neq('status', 'draft').eq('is_deleted', false),
      supabase.from('patient_consents').select('*').in('patient_id', pIds).eq('is_deleted', false).order('created_at', { ascending: false }),
      supabase.from('procedure_records').select('*').in('patient_id', pIds).eq('is_deleted', false).order('created_at', { ascending: false }),
      supabase.from('invoices').select('*').in('patient_id', pIds).eq('is_deleted', false).order('created_at', { ascending: false }),
      supabase.from('notifications').select('*').eq('user_id', user!.id).order('created_at', { ascending: false }).limit(20),
    ]);

    setAppointments(appts.data || []);
    setTreatmentPlans(plans.data || []);
    setProcedures(procs.data || []);
    setInvoices(invoicesRes.data || []);
    setNotifications(notifsRes.data || []);

    const consentData = consentsRes.data || [];
    if (consentData.length > 0) {
      const templateIds = [...new Set(consentData.map(c => c.template_id).filter(Boolean))];
      const { data: templateNames } = await supabase.from('consent_templates').select('id, name').in('id', templateIds);
      const tMap: Record<string, string> = {};
      (templateNames || []).forEach(t => { tMap[t.id] = t.name; });
      setConsents(consentData.map(c => ({ ...c, template_name: tMap[c.template_id] || 'Consent Form' })));
    } else {
      setConsents([]);
    }

    setLoading(false);
  };

  const loadSlots = async () => {
    if (!selectedProvider || !selectedDate) return;
    setSlotsLoading(true);
    const { data, error } = await supabase.rpc('get_available_slots', {
      _provider_id: selectedProvider,
      _date: selectedDate,
    });
    if (error) { toast.error('Failed to load availability'); console.error(error); }
    setSlots((data as SlotInfo[]) || []);
    setSelectedSlot(null);
    setSlotsLoading(false);
  };

  useEffect(() => {
    if (selectedProvider && selectedDate) loadSlots();
  }, [selectedProvider, selectedDate]);

  const requestAppointment = async () => {
    if (!user || !selectedSlot || !selectedProvider || patientIds.length === 0) return;
    setBookingSaving(true);

    const providerName = providers.find(p => p.user_id === selectedProvider)?.display_name || null;

    const { error } = await supabase.from('appointments').insert({
      patient_id: patientIds[0],
      provider_id: selectedProvider,
      provider_name: providerName,
      appointment_date: selectedDate,
      start_time: selectedSlot,
      duration_minutes: 30,
      type: bookingType,
      status: 'pending_confirmation',
      created_by: user.id,
    });

    if (error) {
      toast.error('Failed to request appointment');
      console.error(error);
    } else {
      toast.success('Appointment requested! You will be notified once confirmed.');

      // Notify provider
      sendNotification({
        userId: selectedProvider,
        eventType: 'appointment_requested',
        placeholders: {
          patient_name: 'Patient',
          date: selectedDate,
          time: selectedSlot,
          type: bookingType,
        },
        link: '/appointments',
      });

      setSelectedSlot(null);
      loadSlots();
      loadData();
    }
    setBookingSaving(false);
  };

  const handleCheckIn = async (appointmentId: string) => {
    const { error } = await supabase.from('appointments').update({
      checked_in_at: new Date().toISOString(),
      checked_in_by: user!.id,
      status: 'checked_in',
    }).eq('id', appointmentId);
    if (error) { toast.error('Check-in failed'); return; }
    toast.success('Checked in successfully!');
    loadData();
  };

  const handleSignConsent = async (consentId: string) => {
    const consent = consents.find(c => c.id === consentId);
    const { error } = await supabase.from('patient_consents').update({
      status: 'signed',
      signed_at: new Date().toISOString(),
    }).eq('id', consentId);
    if (error) { toast.error('Failed to sign consent'); return; }
    toast.success('Consent signed successfully');
    if (consent && patientIds.length > 0) {
      sendNotification({
        eventType: 'consent_signed',
        placeholders: { patient_name: 'Patient', consent_name: consent.template_name || 'Consent Form' },
        link: `/patient/${patientIds[0]}`,
        patientId: patientIds[0],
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
    toast.success(`Plan ${action}`);
    loadData();
  };

  const markNotifRead = async (id: string) => {
    await supabase.from('notifications').update({ is_read: true }).eq('id', id);
    setNotifications(prev => prev.map(n => n.id === id ? { ...n, is_read: true } : n));
  };

  const canCheckIn = (appt: any) => {
    if (!['scheduled', 'confirmed'].includes(appt.status) || appt.checked_in_at) return false;
    const apptTime = new Date(`${appt.appointment_date}T${appt.start_time}`);
    const diff = differenceInMinutes(apptTime, new Date());
    return diff <= 30 && diff >= -60;
  };

  const unreadCount = notifications.filter(n => !n.is_read).length;
  const unsignedConsents = consents.filter(c => c.status === 'draft');
  const pendingPlans = treatmentPlans.filter(p => p.status === 'finalized' || p.status === 'published');
  const outstandingInvoices = invoices.filter(i => ['sent', 'partially_paid'].includes(i.status));

  if (loading) return <div className="min-h-screen flex items-center justify-center"><div className="animate-pulse text-muted-foreground">Loading your portal...</div></div>;

  return (
    <div className="space-y-4 p-1">
      <div>
        <h1 className="text-xl font-bold">My Health Portal</h1>
        <p className="text-sm text-muted-foreground">Your appointments, plans, records and documents</p>
      </div>

      {(unsignedConsents.length > 0 || pendingPlans.length > 0 || outstandingInvoices.length > 0) && (
        <Card className="border-destructive/50 bg-destructive/5">
          <CardContent className="p-3">
            <p className="text-xs font-semibold text-destructive mb-1">⚠️ Action Required</p>
            <div className="flex flex-wrap gap-2">
              {unsignedConsents.length > 0 && <Badge variant="outline" className="text-[10px] border-destructive/50">{unsignedConsents.length} consent(s) to sign</Badge>}
              {pendingPlans.length > 0 && <Badge variant="outline" className="text-[10px] border-destructive/50">{pendingPlans.length} plan(s) to review</Badge>}
              {outstandingInvoices.length > 0 && <Badge variant="outline" className="text-[10px] border-destructive/50">{outstandingInvoices.length} unpaid invoice(s)</Badge>}
            </div>
          </CardContent>
        </Card>
      )}

      <Tabs defaultValue="appointments">
        <TabsList className="h-auto flex-wrap gap-1">
          <TabsTrigger value="appointments" className="text-xs gap-1 h-8"><Calendar className="w-3 h-3" /> Appointments</TabsTrigger>
          <TabsTrigger value="book" className="text-xs gap-1 h-8"><CalendarPlus className="w-3 h-3" /> Book Slot</TabsTrigger>
          <TabsTrigger value="plans" className="text-xs gap-1 h-8"><ClipboardList className="w-3 h-3" /> Plans</TabsTrigger>
          <TabsTrigger value="procedures" className="text-xs gap-1 h-8"><Stethoscope className="w-3 h-3" /> Procedures</TabsTrigger>
          <TabsTrigger value="consents" className="text-xs gap-1 h-8"><FileText className="w-3 h-3" /> Consents</TabsTrigger>
          <TabsTrigger value="invoices" className="text-xs gap-1 h-8"><Receipt className="w-3 h-3" /> Invoices</TabsTrigger>
          <TabsTrigger value="notifications" className="text-xs gap-1 h-8 relative">
            <Bell className="w-3 h-3" /> Alerts
            {unreadCount > 0 && <span className="absolute -top-1 -right-1 w-3.5 h-3.5 rounded-full bg-destructive text-[8px] text-destructive-foreground flex items-center justify-center">{unreadCount}</span>}
          </TabsTrigger>
        </TabsList>

        {/* Appointments */}
        <TabsContent value="appointments" className="space-y-2">
          {appointments.length === 0 && <Card className="p-8 text-center"><p className="text-muted-foreground text-sm">No appointments</p></Card>}
          {appointments.map(a => (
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
                    {canCheckIn(a) && (
                      <Button size="sm" className="h-9 text-xs gap-1 min-w-[100px]" onClick={() => handleCheckIn(a.id)}>
                        <CheckCircle className="w-3 h-3" /> Check In
                      </Button>
                    )}
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </TabsContent>

        {/* Book Slot */}
        <TabsContent value="book" className="space-y-4">
          <Card>
            <CardContent className="p-4 space-y-4">
              <h3 className="text-sm font-semibold">Request an Appointment</h3>
              
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs">Provider</Label>
                  <Select value={selectedProvider} onValueChange={setSelectedProvider}>
                    <SelectTrigger className="h-10"><SelectValue placeholder="Select doctor..." /></SelectTrigger>
                    <SelectContent>
                      {providers.map(p => (
                        <SelectItem key={p.user_id} value={p.user_id}>{p.display_name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Date</Label>
                  <Input
                    type="date"
                    className="h-10"
                    value={selectedDate}
                    min={format(addDays(new Date(), 1), 'yyyy-MM-dd')}
                    onChange={e => setSelectedDate(e.target.value)}
                  />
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

              {/* Slot grid */}
              {selectedProvider && selectedDate && (
                <div className="space-y-2">
                  <p className="text-xs font-medium text-muted-foreground">Available Slots</p>
                  {slotsLoading ? (
                    <p className="text-xs text-muted-foreground text-center py-4">Loading availability...</p>
                  ) : slots.length === 0 ? (
                    <p className="text-xs text-muted-foreground text-center py-4">No slots available</p>
                  ) : (
                    <div className="grid grid-cols-4 sm:grid-cols-6 gap-2">
                      {slots.map(slot => (
                        <Button
                          key={slot.slot_start}
                          variant={selectedSlot === slot.slot_start ? 'default' : slot.is_available ? 'outline' : 'ghost'}
                          size="sm"
                          className={`h-10 text-xs ${!slot.is_available ? 'opacity-40 cursor-not-allowed line-through' : ''} ${selectedSlot === slot.slot_start ? '' : ''}`}
                          disabled={!slot.is_available}
                          onClick={() => setSelectedSlot(slot.slot_start)}
                        >
                          <Clock className="w-3 h-3 mr-1" />
                          {slot.slot_start.substring(0, 5)}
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
                      <Button className="h-10 gap-1" onClick={requestAppointment} disabled={bookingSaving}>
                        <CalendarPlus className="w-4 h-4" />
                        {bookingSaving ? 'Requesting...' : 'Request Appointment'}
                      </Button>
                    </div>
                  )}
                </div>
              )}

              {!selectedProvider && (
                <p className="text-xs text-muted-foreground text-center py-6">Select a provider and date to see available slots</p>
              )}
            </CardContent>
          </Card>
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
                    {p.total_estimate && <p className="text-xs font-medium mt-1">Estimate: ₹{p.total_estimate?.toLocaleString()}</p>}
                  </div>
                  <Badge variant={p.status === 'approved' ? 'default' : 'outline'} className="text-xs capitalize">{p.status}</Badge>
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
                    <Badge variant="outline" className="text-xs capitalize">{proc.status}</Badge>
                    {proc.fee > 0 && <span className="text-xs font-medium">₹{proc.fee.toLocaleString()}</span>}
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
                      <Badge variant={c.status === 'signed' ? 'default' : 'secondary'} className="text-[9px]">{c.status}</Badge>
                      {c.signed_at && <span className="text-[10px] text-muted-foreground">{format(new Date(c.signed_at), 'dd/MM/yyyy HH:mm')}</span>}
                    </div>
                  </div>
                  {c.status === 'draft' && (
                    <Button size="sm" className="h-9 text-xs gap-1" onClick={() => handleSignConsent(c.id)}>
                      <CheckCircle className="w-3 h-3" /> I Agree & Sign
                    </Button>
                  )}
                </div>
                {c.generated_html && c.status === 'draft' && (
                  <div className="prose prose-sm max-w-none border rounded p-3 bg-muted/30 max-h-48 overflow-y-auto text-xs" dangerouslySetInnerHTML={{ __html: c.generated_html }} />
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
                    <p className="text-sm font-bold">₹{(inv.amount_usd || 0).toLocaleString()}</p>
                    <Badge variant={inv.status === 'paid' ? 'default' : 'outline'} className="text-[9px] capitalize">{inv.status}</Badge>
                    {inv.balance_due > 0 && <p className="text-[10px] text-destructive">Balance: ₹{inv.balance_due.toLocaleString()}</p>}
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </TabsContent>

        {/* Notifications */}
        <TabsContent value="notifications" className="space-y-2">
          {notifications.length === 0 && <Card className="p-8 text-center"><p className="text-muted-foreground text-sm">No notifications</p></Card>}
          {notifications.map(n => (
            <Card key={n.id} className={`cursor-pointer transition-colors ${!n.is_read ? 'border-primary/30 bg-primary/5' : ''}`} onClick={() => markNotifRead(n.id)}>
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
    </div>
  );
}
