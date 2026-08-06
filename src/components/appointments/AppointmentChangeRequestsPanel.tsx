/**
 * AppointmentChangeRequestsPanel — staff-side decision surface for
 * appointment_change_requests (reschedule / cancel) submitted by patients,
 * doctors, or staff.
 *
 * Actions per request:
 *  - Approve  → calls appointment-change-decide (mutates the appointment)
 *  - Reject   → closes request with reason (no appointment change)
 *  - Leave as is → closes request with note "Left as is"
 *  - Propose new → counter-offers a different slot (request stays open)
 *
 * Realtime: subscribes to appointment_change_requests and refreshes.
 * Auto-scrolls to a target row when ?request_id=... is in the URL.
 */
import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from '@/lib/router-compat';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { CalendarClock, Check, X, Loader2, MessageSquareReply, PauseCircle } from 'lucide-react';
import { format, addDays } from 'date-fns';
import { toast } from 'sonner';
import { appointmentChangeDecide } from '@/lib/appointment-change-decide.functions';

interface CRRow {
  id: string;
  appointment_id: string;
  request_type: 'reschedule' | 'cancel';
  proposed_start: string | null;
  proposed_end: string | null;
  counter_start: string | null;
  counter_end: string | null;
  reason: string;
  status: string;
  requester_kind: string;
  created_at: string;
  appointment?: {
    appointment_date: string;
    start_time: string;
    duration_minutes: number;
    patient_id: string;
    provider_id: string;
  } | null;
  patient_name?: string | null;
}

const REQUESTER_LABEL: Record<string, string> = {
  staff: 'Staff',
  patient_companion: 'Patient',
  doctor: 'Doctor',
};

export default function AppointmentChangeRequestsPanel({ onChange, patientId }: { onChange?: () => void; patientId?: string }) {
  const [searchParams] = useSearchParams();
  const focusId = searchParams.get('request_id');
  const focusAppointmentId = searchParams.get('appointment_id');
  const [rows, setRows] = useState<CRRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rejectFor, setRejectFor] = useState<CRRow | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [counterFor, setCounterFor] = useState<CRRow | null>(null);
  const [counterDate, setCounterDate] = useState(format(addDays(new Date(), 1), 'yyyy-MM-dd'));
  const [counterTime, setCounterTime] = useState('09:00');
  const [counterNote, setCounterNote] = useState('');

  const load = async () => {
    setLoading(true);
    const baseSelect =
      'id, appointment_id, request_type, proposed_start, proposed_end, counter_start, counter_end, reason, status, requester_kind, created_at, appointment:appointments!inner(appointment_date, start_time, duration_minutes, patient_id, provider_id)';
    const builder: any = supabase
      .from('appointment_change_requests')
      .select(baseSelect)
      .in('status', ['pending', 'counter_proposed'])
      .order('created_at', { ascending: false })
      .limit(100);
    const finalBuilder = patientId ? builder.eq('appointments.patient_id', patientId) : builder;
    const { data } = await finalBuilder;
    const list = (data as any[]) || [];
    if (patientId) {
      // Defensive client-side filter in case the embedded filter is dropped.
      for (let i = list.length - 1; i >= 0; i--) {
        if (list[i]?.appointment?.patient_id !== patientId) list.splice(i, 1);
      }
    }
    // Batch patient names
    const patientIds = Array.from(new Set(list.map((r) => r.appointment?.patient_id).filter(Boolean)));
    let nameMap = new Map<string, string>();
    if (patientIds.length) {
      const { data: pats } = await supabase.from('patients').select('id, patient_name').in('id', patientIds);
      nameMap = new Map((pats || []).map((p: any) => [p.id, p.patient_name]));
    }
    setRows(list.map((r) => ({ ...r, patient_name: r.appointment?.patient_id ? nameMap.get(r.appointment.patient_id) ?? null : null })));
    setLoading(false);
  };

  useEffect(() => {
    load();
    const ch = supabase
      .channel(`acr-panel-${patientId ?? 'all'}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'appointment_change_requests' }, () => load())
      .subscribe();
    return () => { supabase.removeChannel(ch); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [patientId]);

  useEffect(() => {
    if (!focusId && !focusAppointmentId) return;
    const t = setTimeout(() => {
      let targetId: string | null = focusId;
      if (!targetId && focusAppointmentId) {
        const match = rows.find((r) => r.appointment_id === focusAppointmentId);
        targetId = match?.id ?? null;
      }
      if (!targetId) return;
      const el = document.getElementById(`acr-${targetId}`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        el.classList.add('ring-2', 'ring-primary');
        setTimeout(() => el.classList.remove('ring-2', 'ring-primary'), 2500);
      }
    }, 400);
    return () => clearTimeout(t);
  }, [focusId, focusAppointmentId, rows.length]);

  const decide = async (
    r: CRRow,
    decision: 'approved' | 'rejected' | 'leave_as_is' | 'propose_new',
    extras: { decision_note?: string | null; proposed_start?: string; proposed_end?: string } = {},
  ) => {
    setBusyId(r.id);
    try {
      await appointmentChangeDecide({ data: { request_id: r.id, decision, ...extras } });
      setBusyId(null);
    } catch (e: any) {
      setBusyId(null);
      toast.error(e?.message || 'Could not save decision');
      return false;
    }
    const msg =
      decision === 'approved'
        ? r.request_type === 'cancel'
          ? 'Appointment cancelled'
          : 'Appointment rescheduled'
        : decision === 'rejected'
        ? 'Request rejected'
        : decision === 'leave_as_is'
        ? 'Marked as left-as-is'
        : 'Counter-proposal sent';
    toast.success(msg);
    onChange?.();
    load();
    return true;
  };

  const approve = (r: CRRow) => decide(r, 'approved');
  const leave = (r: CRRow) => decide(r, 'leave_as_is');

  const submitReject = async () => {
    if (!rejectFor) return;
    const ok = await decide(rejectFor, 'rejected', { decision_note: rejectReason || null });
    if (ok) { setRejectFor(null); setRejectReason(''); }
  };

  const submitCounter = async () => {
    if (!counterFor) return;
    const start = new Date(`${counterDate}T${counterTime}:00`);
    const dur = counterFor.appointment?.duration_minutes || 30;
    const end = new Date(start.getTime() + dur * 60_000);
    const ok = await decide(counterFor, 'propose_new', {
      proposed_start: start.toISOString(),
      proposed_end: end.toISOString(),
      decision_note: counterNote || null,
    });
    if (ok) { setCounterFor(null); setCounterNote(''); }
  };

  const sortedRows = useMemo(() => {
    if (!focusId) return rows;
    return [...rows].sort((a, b) => (a.id === focusId ? -1 : b.id === focusId ? 1 : 0));
  }, [rows, focusId]);

  if (loading) {
    return (
      <Card>
        <CardContent className="py-6 flex items-center justify-center text-muted-foreground">
          <Loader2 className="w-4 h-4 animate-spin mr-2" /> Loading change requests…
        </CardContent>
      </Card>
    );
  }
  if (rows.length === 0) return null;

  return (
    <>
      <Card className="border-blue-300/50 dark:border-blue-700/30">
        <CardHeader className="pb-2">
          <CardTitle className="text-base flex items-center gap-2">
            <CalendarClock className="w-4 h-4 text-blue-600" />
            Pending appointment change requests
            <Badge variant="secondary">{rows.length}</Badge>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {sortedRows.map((r) => {
            const proposed = r.counter_start || r.proposed_start;
            return (
              <div
                key={r.id}
                id={`acr-${r.id}`}
                className="flex flex-col gap-2 p-3 rounded-md border bg-card transition-shadow"
              >
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <Badge variant={r.request_type === 'cancel' ? 'destructive' : 'secondary'} className="capitalize">
                    {r.request_type}
                  </Badge>
                  <Badge variant="outline" className="text-[10px]">
                    {REQUESTER_LABEL[r.requester_kind] || r.requester_kind}
                  </Badge>
                  {r.status === 'counter_proposed' && (
                    <Badge variant="outline" className="text-[10px] border-amber-400 text-amber-700">
                      counter sent
                    </Badge>
                  )}
                  <span className="font-medium truncate">{r.patient_name || 'Patient'}</span>
                </div>
                <div className="text-xs text-muted-foreground space-y-0.5">
                  <div>
                    <span className="opacity-70">Current:</span>{' '}
                    {r.appointment ? `${r.appointment.appointment_date} ${r.appointment.start_time?.slice(0, 5)}` : '—'}
                  </div>
                  {r.request_type === 'reschedule' && proposed && (
                    <div>
                      <span className="opacity-70">Proposed:</span>{' '}
                      {format(new Date(proposed), 'EEE d MMM, HH:mm')}
                    </div>
                  )}
                  {r.reason && <div className="italic line-clamp-2">"{r.reason}"</div>}
                </div>
                <div className="flex flex-wrap gap-2 pt-1">
                  <Button size="sm" onClick={() => approve(r)} disabled={busyId === r.id || (r.request_type === 'reschedule' && !proposed)}>
                    {busyId === r.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5 mr-1" />}
                    Approve
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => { setCounterFor(r); setCounterNote(''); }} disabled={busyId === r.id}>
                    <MessageSquareReply className="w-3.5 h-3.5 mr-1" /> Propose new
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => { setRejectFor(r); setRejectReason(''); }} disabled={busyId === r.id}>
                    <X className="w-3.5 h-3.5 mr-1" /> Reject
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => leave(r)} disabled={busyId === r.id}>
                    <PauseCircle className="w-3.5 h-3.5 mr-1" /> Leave as is
                  </Button>
                </div>
              </div>
            );
          })}
        </CardContent>
      </Card>

      <Dialog open={!!rejectFor} onOpenChange={(o) => !o && setRejectFor(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle>Reject change request</DialogTitle></DialogHeader>
          <Label className="text-xs">Reason (visible in audit / notification)</Label>
          <Textarea value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} rows={3} />
          <DialogFooter>
            <Button variant="outline" onClick={() => setRejectFor(null)}>Cancel</Button>
            <Button variant="destructive" onClick={submitReject} disabled={busyId === rejectFor?.id}>
              {busyId === rejectFor?.id ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Reject'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!counterFor} onOpenChange={(o) => !o && setCounterFor(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>Propose a different time</DialogTitle></DialogHeader>
          <p className="text-xs text-muted-foreground">
            The requester will see your counter-offer and can accept or decline. The original appointment stays in place until accepted.
          </p>
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <Label className="text-xs">Date</Label>
              <Input type="date" value={counterDate} onChange={(e) => setCounterDate(e.target.value)} className="h-9" />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Time</Label>
              <Input type="time" value={counterTime} onChange={(e) => setCounterTime(e.target.value)} className="h-9" />
            </div>
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Note (optional)</Label>
            <Textarea value={counterNote} onChange={(e) => setCounterNote(e.target.value)} rows={2} />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCounterFor(null)}>Cancel</Button>
            <Button onClick={submitCounter} disabled={busyId === counterFor?.id}>
              {busyId === counterFor?.id ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Send counter-proposal'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
