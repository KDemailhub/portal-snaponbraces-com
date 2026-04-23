/**
 * Patient-facing reschedule dialog — cancels the existing appointment with
 * reason "rescheduled by patient" and creates a new pending_confirmation
 * request for the same provider/type at a new date+time.
 *
 * RLS already permits a patient to insert and update their own appointments.
 * The bus emits appointment.cancelled + new pending appointment is visible to staff.
 */
import { useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { toast } from 'sonner';
import { format, addDays } from 'date-fns';

interface Appt {
  id: string;
  patient_id: string;
  provider_id: string;
  provider_name: string | null;
  type: string;
  duration_minutes: number;
  appointment_date: string;
  start_time: string;
}

export default function AppointmentRescheduleDialog({
  appt,
  open,
  onOpenChange,
  onDone,
}: {
  appt: Appt | null;
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onDone?: () => void;
}) {
  const { user } = useAuth();
  const [date, setDate] = useState(format(addDays(new Date(), 1), 'yyyy-MM-dd'));
  const [time, setTime] = useState('09:00');
  const [saving, setSaving] = useState(false);

  if (!appt) return null;

  const submit = async () => {
    if (!user) return;
    setSaving(true);
    try {
      // 1. Cancel original
      const { error: cancelErr } = await supabase.from('appointments').update({
        status: 'cancelled',
        notes: `Rescheduled by patient`,
        updated_at: new Date().toISOString(),
      }).eq('id', appt.id);
      if (cancelErr) throw cancelErr;

      // 2. Create new pending request
      const { error: insErr } = await supabase.from('appointments').insert({
        patient_id: appt.patient_id,
        provider_id: appt.provider_id,
        provider_name: appt.provider_name,
        appointment_date: date,
        start_time: time,
        duration_minutes: appt.duration_minutes,
        type: appt.type,
        status: 'pending_confirmation',
        notes: `Rescheduled from ${appt.appointment_date} ${appt.start_time}`,
        created_by: user.id,
      });
      if (insErr) throw insErr;

      toast.success('Reschedule requested — your care team will confirm.');
      onOpenChange(false);
      onDone?.();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Reschedule failed';
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Reschedule appointment</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <p className="text-xs text-muted-foreground">
            Current: {appt.appointment_date} at {appt.start_time?.substring(0, 5)}
            {appt.provider_name ? ` with Dr. ${appt.provider_name}` : ''}
          </p>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-xs">New date</Label>
              <Input type="date" value={date} min={format(addDays(new Date(), 1), 'yyyy-MM-dd')} onChange={(e) => setDate(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">New time</Label>
              <Input type="time" value={time} onChange={(e) => setTime(e.target.value)} />
            </div>
          </div>
          <p className="text-[11px] text-muted-foreground">
            Your existing appointment will be cancelled and a new request will be sent for confirmation.
          </p>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={saving}>Cancel</Button>
          <Button onClick={submit} disabled={saving}>{saving ? 'Submitting…' : 'Request reschedule'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
