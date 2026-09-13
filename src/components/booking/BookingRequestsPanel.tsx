/**
 * BookingRequestsPanel — pending booking requests inbox for staff.
 * - Lists pending booking_requests visible to the current user (RLS-enforced).
 * - Approve → calls `booking-request-decide` edge fn (creates appointment).
 * - Reject → updates with reason.
 * - For lead_capture links (no patient_id) the user picks a patient first.
 * - Realtime: refreshes on booking_requests changes.
 */
import { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Check, X, Loader2, CalendarClock, User as UserIcon } from 'lucide-react';
import { format } from 'date-fns';
import { toast } from 'sonner';
import { bookingRequestDecide } from '@/lib/booking-request-decide.functions';
import { ReadFailure } from '@/components/ui/read-failure';
import { readErrorMessage } from '@/lib/read-error';

interface RequestRow {
  id: string;
  link_id: string;
  requester_name: string;
  requester_phone: string | null;
  requester_email: string | null;
  requested_start: string;
  requested_end: string;
  notes: string | null;
  status: string;
  created_at: string;
  link?: { provider_user_id: string; patient_id: string | null; scope: string } | null;
}

interface Patient { id: string; patient_name: string }

export default function BookingRequestsPanel({ onChange }: { onChange?: () => void }) {
  const [rows, setRows] = useState<RequestRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rejectFor, setRejectFor] = useState<RequestRow | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [pickPatientFor, setPickPatientFor] = useState<RequestRow | null>(null);
  const [patientId, setPatientId] = useState('');
  const [patientSearch, setPatientSearch] = useState('');
  const [patients, setPatients] = useState<Patient[]>([]);
  const [readError, setReadError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from('booking_requests')
      .select('id, link_id, requester_name, requester_phone, requester_email, requested_start, requested_end, notes, status, created_at, link:booking_links!inner(provider_user_id, patient_id, scope)')
      .eq('status', 'pending')
      .order('requested_start', { ascending: true })
      .limit(100);
    // A dropped read here reads as "no pending requests" — the opposite of the truth.
    if (error) setReadError(readErrorMessage(error));
    else { setReadError(null); setRows((data as any) || []); }
    setLoading(false);
  };

  useEffect(() => {
    load();
    supabase.from('patients').select('id, patient_name').order('patient_name').limit(500)
      .then(({ data }) => setPatients(data || []));
    const ch = supabase.channel('booking-requests-panel')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'booking_requests' }, () => load())
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, []);

  const approve = async (r: RequestRow, withPatient?: string) => {
    const effectivePatient = withPatient || r.link?.patient_id || null;
    if (!effectivePatient) {
      setPickPatientFor(r);
      return;
    }
    setBusyId(r.id);
    try {
      await bookingRequestDecide({ data: { request_id: r.id, decision: 'approved', patient_id: effectivePatient } });
      setBusyId(null);
      toast.success('Booking confirmed — appointment created');
      setPickPatientFor(null);
      setPatientId('');
      onChange?.();
      load();
    } catch (e: any) {
      setBusyId(null);
      toast.error(e?.message || 'Could not approve');
    }
  };

  const reject = async () => {
    if (!rejectFor) return;
    setBusyId(rejectFor.id);
    try {
      await bookingRequestDecide({ data: { request_id: rejectFor.id, decision: 'rejected', decision_note: rejectReason || null } });
      setBusyId(null);
      toast.success('Request rejected');
      setRejectFor(null);
      setRejectReason('');
      onChange?.();
      load();
    } catch (e: any) {
      setBusyId(null);
      toast.error(e?.message || 'Could not reject');
    }
  };

  const filteredPatients = useMemo(() => {
    const q = patientSearch.trim().toLowerCase();
    if (!q) return patients.slice(0, 30);
    return patients.filter(p => p.patient_name.toLowerCase().includes(q)).slice(0, 30);
  }, [patientSearch, patients]);

  if (loading) {
    return (
      <Card>
        <CardContent className="py-6 flex items-center justify-center text-muted-foreground">
          <Loader2 className="w-4 h-4 animate-spin mr-2" /> Loading booking requests…
        </CardContent>
      </Card>
    );
  }
  if (readError) {
    return <ReadFailure what="pending booking requests" detail={readError} onRetry={() => load()} />;
  }
  if (rows.length === 0) return null;

  return (
    <>
      <Card className="border-warning/30">
        <CardHeader className="pb-2">
          <CardTitle className="text-base flex items-center gap-2">
            <CalendarClock className="w-4 h-4 text-warning" />
            Pending booking requests
            <Badge variant="secondary">{rows.length}</Badge>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {rows.map(r => (
            <div key={r.id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 rounded-md border bg-card">
              <div className="space-y-1 text-sm min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <UserIcon className="w-3.5 h-3.5 text-muted-foreground" />
                  <span className="font-medium">{r.requester_name}</span>
                  <Badge variant="outline" className="text-[10px]">{r.link?.scope || 'public'}</Badge>
                  {!r.link?.patient_id && <Badge variant="outline" className="text-[10px]">Pick patient</Badge>}
                </div>
                <div className="text-xs text-muted-foreground">
                  {format(new Date(r.requested_start), 'EEE d MMM, HH:mm')}
                  {r.requester_phone ? ` · ${r.requester_phone}` : ''}
                  {r.requester_email ? ` · ${r.requester_email}` : ''}
                </div>
                {r.notes && <div className="text-xs italic text-muted-foreground line-clamp-2">"{r.notes}"</div>}
              </div>
              <div className="flex gap-2 shrink-0">
                <Button size="sm" variant="outline" onClick={() => { setRejectFor(r); setRejectReason(''); }}
                  disabled={busyId === r.id}>
                  <X className="w-3.5 h-3.5 mr-1" /> Reject
                </Button>
                <Button size="sm" onClick={() => approve(r)} disabled={busyId === r.id}>
                  {busyId === r.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5 mr-1" />}
                  Approve
                </Button>
              </div>
            </div>
          ))}
        </CardContent>
      </Card>

      <Dialog open={!!rejectFor} onOpenChange={(o) => !o && setRejectFor(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle>Reject booking request</DialogTitle></DialogHeader>
          <Label className="text-xs">Reason (sent to requester audit)</Label>
          <Textarea value={rejectReason} onChange={e => setRejectReason(e.target.value)} rows={3} />
          <DialogFooter>
            <Button variant="outline" onClick={() => setRejectFor(null)}>Cancel</Button>
            <Button variant="destructive" onClick={reject} disabled={busyId === rejectFor?.id}>
              {busyId === rejectFor?.id ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Reject'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!pickPatientFor} onOpenChange={(o) => !o && setPickPatientFor(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>Link to patient before confirming</DialogTitle></DialogHeader>
          <p className="text-xs text-muted-foreground">
            This request came from a public/lead link. Pick the patient (or create one first from CRM) so we can create the appointment.
          </p>
          <Input placeholder="Search patient…" value={patientSearch} onChange={e => setPatientSearch(e.target.value)} />
          <div className="max-h-60 overflow-y-auto border rounded">
            {filteredPatients.map(p => (
              <button key={p.id} onClick={() => setPatientId(p.id)}
                className={`w-full text-left px-3 py-2 text-sm hover:bg-muted ${patientId === p.id ? 'bg-muted' : ''}`}>
                {p.patient_name}
              </button>
            ))}
            {filteredPatients.length === 0 && (
              <p className="px-3 py-3 text-xs text-muted-foreground">No patients found.</p>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPickPatientFor(null)}>Cancel</Button>
            <Button disabled={!patientId} onClick={() => pickPatientFor && approve(pickPatientFor, patientId)}>
              Confirm appointment
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
