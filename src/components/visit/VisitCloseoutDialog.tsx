/**
 * VisitCloseoutDialog — the close-out ritual for a visit.
 *
 * Marks the appointment completed, fires the existing `appointment.completed`
 * notification, then offers the three follow-ups: book the next appointment,
 * set a reminder task, or email the visit summary to the patient. Nothing here
 * introduces new tables or event types — it composes existing services.
 */
import { useState } from 'react';
import { useNavigate } from '@/lib/router-compat';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { CalendarPlus, BellRing, Mail, CheckCircle, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { sendNotification } from '@/lib/notifications';
import { insertTask } from '@/services/patients';
import { useServerFn } from '@tanstack/react-start';
import { sendTransactionalEmail } from '@/lib/send-transactional-email.functions';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  appointmentId: string;
  patientId: string;
  patientName: string;
  patientEmail?: string | null;
  primaryUserId?: string | null;
  procedureSummary: string[];
  /** Called after the appointment is marked completed. */
  onCompleted?: () => void;
}

export default function VisitCloseoutDialog({
  open, onOpenChange, appointmentId, patientId, patientName,
  patientEmail, primaryUserId, procedureSummary, onCompleted,
}: Props) {
  const navigate = useNavigate();
  const { user } = useAuth();
  const sendTransactionalEmailFn = useServerFn(sendTransactionalEmail);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [reminder, setReminder] = useState('');
  const [reminderDate, setReminderDate] = useState('');

  const summaryText = procedureSummary.length
    ? `Procedures recorded: ${procedureSummary.join(', ')}.`
    : 'No procedures were recorded for this visit.';

  const finish = async () => {
    setBusy(true);
    try {
      const { error } = await supabase
        .from('appointments')
        .update({ status: 'completed' })
        .eq('id', appointmentId);
      if (error) throw error;
      if (primaryUserId && user && primaryUserId !== user.id) {
        sendNotification({
          userId: primaryUserId,
          eventType: 'appointment.completed',
          placeholders: { patient_name: patientName, title: 'Visit completed', body: summaryText },
          link: `/visit/${appointmentId}`,
        });
      }
      setDone(true);
      onCompleted?.();
      toast.success('Appointment marked done');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not complete the visit');
    } finally {
      setBusy(false);
    }
  };

  const addReminder = async () => {
    if (!reminder.trim() || !user) { toast.error('Describe the reminder first'); return; }
    setBusy(true);
    try {
      const { error } = await insertTask({
        patient_id: patientId,
        title: reminder.trim(),
        status: 'pending',
        due_date: reminderDate || null,
        assigned_to: user.id,
        created_by: user.id,
      } as never);
      if (error) throw error;
      setReminder('');
      toast.success('Reminder added');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not add reminder');
    } finally {
      setBusy(false);
    }
  };

  const emailSummary = async () => {
    if (!patientEmail) { toast.error('No email on file for this project'); return; }
    setBusy(true);
    try {
      await sendTransactionalEmailFn({
        data: {
          templateName: 'event-update',
          recipientEmail: patientEmail,
          idempotencyKey: `visit-summary-${appointmentId}`,
          templateData: {
            title: 'Your visit summary',
            body: summaryText,
            event_type: 'appointment.completed',
            patient_name: patientName,
          },
        },
      });
      toast.success('Visit summary emailed');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not send the summary');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) { setDone(false); } onOpenChange(o); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-sm">
            {done ? 'Appointment done' : `Finish visit · ${patientName}`}
          </DialogTitle>
        </DialogHeader>

        {!done ? (
          <div className="space-y-2 text-xs text-muted-foreground">
            <p>{summaryText}</p>
            <p>Marking this visit done notifies the project owner and closes the appointment.</p>
          </div>
        ) : (
          <div className="space-y-4">
            <Button variant="outline" size="sm" className="w-full justify-start gap-2"
              onClick={() => { onOpenChange(false); navigate(`/appointments?patientId=${patientId}&new=1`); }}>
              <CalendarPlus className="w-3.5 h-3.5" /> Book next appointment
            </Button>

            <div className="space-y-1 rounded-md border p-2">
              <Label className="text-[10px] text-muted-foreground">Reminder</Label>
              <Input className="h-8 text-xs" placeholder="e.g. Review healing in 2 weeks"
                value={reminder} onChange={(e) => setReminder(e.target.value)} />
              <Input type="date" className="h-8 text-xs"
                value={reminderDate} onChange={(e) => setReminderDate(e.target.value)} />
              <Button variant="outline" size="sm" className="w-full gap-2 mt-1" disabled={busy} onClick={addReminder}>
                <BellRing className="w-3.5 h-3.5" /> Add reminder
              </Button>
            </div>

            <Button variant="outline" size="sm" className="w-full justify-start gap-2" disabled={busy || !patientEmail}
              onClick={emailSummary}>
              <Mail className="w-3.5 h-3.5" /> Email visit summary{patientEmail ? '' : ' (no email on file)'}
            </Button>
          </div>
        )}

        <DialogFooter className="gap-1">
          <Button variant="ghost" size="sm" onClick={() => onOpenChange(false)} disabled={busy}>
            {done ? 'Skip' : 'Cancel'}
          </Button>
          {!done && (
            <Button size="sm" className="gap-1" onClick={finish} disabled={busy}>
              {busy ? <Loader2 className="w-3 h-3 animate-spin" /> : <CheckCircle className="w-3 h-3" />}
              Mark done
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}