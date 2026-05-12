/**
 * RequestAppointmentChangeDialog — formal change-request flow used by patients
 * (companion link), doctors, coordinators and customer agents.
 *
 * Inserts a row into appointment_change_requests (status=pending). The
 * staff-side decider approves/rejects from the inbox, which is the single
 * source of truth for reschedules going forward.
 *
 * Pass `requesterKind='patient_companion'` from the public companion link
 * (it does NOT require auth — the page-level token is the auth boundary).
 * For staff use cases, default `requesterKind='staff'`.
 */
import { useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Loader2, CalendarClock } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { format, addDays } from 'date-fns';

interface Appt {
  id: string;
  appointment_date: string;
  start_time: string;
  duration_minutes?: number | null;
  provider_name?: string | null;
}

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  appointment: Appt | null;
  requesterKind?: 'staff' | 'patient_companion' | 'doctor';
  defaultType?: 'reschedule' | 'cancel';
  onSubmitted?: () => void;
  /** Required when requesterKind='patient_companion' — companion share token */
  companionToken?: string;
  /** Optional PIN forwarded to the token-gated edge function */
  companionPin?: string | null;
}

export default function RequestAppointmentChangeDialog({
  open, onOpenChange, appointment, requesterKind = 'staff', defaultType = 'reschedule', onSubmitted,
  companionToken, companionPin,
}: Props) {
  const [type, setType] = useState<'reschedule' | 'cancel'>(defaultType);
  const [date, setDate] = useState(format(addDays(new Date(), 1), 'yyyy-MM-dd'));
  const [time, setTime] = useState('09:00');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  if (!appointment) return null;

  const submit = async () => {
    if (!reason.trim()) {
      toast.error('Please provide a brief reason');
      return;
    }
    setBusy(true);
    try {
      let proposed_start: string | null = null;
      let proposed_end: string | null = null;
      if (type === 'reschedule') {
        const start = new Date(`${date}T${time}:00`);
        proposed_start = start.toISOString();
        const dur = appointment.duration_minutes || 30;
        proposed_end = new Date(start.getTime() + dur * 60_000).toISOString();
      }

      if (requesterKind === 'patient_companion') {
        if (!companionToken) throw new Error('Missing companion token');
        const { data, error } = await supabase.functions.invoke('appointment-companion-request', {
          body: {
            token: companionToken,
            pin: companionPin || null,
            appointment_id: appointment.id,
            request_type: type,
            proposed_start,
            reason: reason.trim(),
          },
        });
        if (error || (data as any)?.error) {
          throw new Error((data as any)?.error || error?.message || 'Failed');
        }
      } else {
        const { data: u } = await supabase.auth.getUser();
        const requested_by = u?.user?.id ?? null;
        const { error } = await supabase.from('appointment_change_requests').insert({
          appointment_id: appointment.id,
          request_type: type,
          proposed_start,
          proposed_end,
          reason: reason.trim(),
          requester_kind: requesterKind,
          requested_by,
        });
        if (error) throw error;
      }

      toast.success(
        type === 'cancel'
          ? 'Cancellation requested — your team will confirm shortly.'
          : 'Reschedule requested — your team will confirm shortly.',
      );
      setReason('');
      onOpenChange(false);
      onSubmitted?.();
    } catch (e: any) {
      toast.error(e?.message || 'Could not submit request');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <CalendarClock className="w-4 h-4" /> Request a change
          </DialogTitle>
          <DialogDescription className="text-xs">
            Current appointment: <strong>{appointment.appointment_date}</strong> at <strong>{appointment.start_time?.slice(0, 5)}</strong>
            {appointment.provider_name ? <> with <strong>{appointment.provider_name}</strong></> : null}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="flex gap-2">
            <Button
              type="button"
              variant={type === 'reschedule' ? 'default' : 'outline'}
              size="sm"
              className="flex-1"
              onClick={() => setType('reschedule')}
            >
              Reschedule
            </Button>
            <Button
              type="button"
              variant={type === 'cancel' ? 'default' : 'outline'}
              size="sm"
              className="flex-1"
              onClick={() => setType('cancel')}
            >
              Cancel
            </Button>
          </div>

          {type === 'reschedule' && (
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <Label className="text-xs">Preferred date</Label>
                <Input
                  type="date"
                  value={date}
                  min={format(addDays(new Date(), 0), 'yyyy-MM-dd')}
                  onChange={e => setDate(e.target.value)}
                  className="h-9"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Preferred time</Label>
                <Input type="time" value={time} onChange={e => setTime(e.target.value)} className="h-9" />
              </div>
            </div>
          )}

          <div className="space-y-1">
            <Label className="text-xs">Reason *</Label>
            <Textarea
              value={reason}
              onChange={e => setReason(e.target.value)}
              rows={3}
              placeholder={type === 'cancel' ? 'Why do you need to cancel?' : 'Why do you need to reschedule?'}
            />
          </div>

          <p className="text-[11px] text-muted-foreground">
            Your existing appointment stays in place until your care team approves the change.
          </p>
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={busy}>Close</Button>
          <Button onClick={submit} disabled={busy}>
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Submit request'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
