/**
 * ConfirmRescheduleDialog — alert dialog that gates drag-to-reschedule.
 * Shown after a drop so the user can confirm before the appointment is
 * actually moved. Keeps the calendar in optimistic state until confirm/cancel.
 */
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { format, parseISO } from 'date-fns';

export interface ReschedulePayload {
  apptId: string;
  patientName: string;
  oldDate: string;
  oldTime: string;
  newDate: string;
  newTime: string;
}

interface Props {
  payload: ReschedulePayload | null;
  onCancel: () => void;
  onConfirm: (p: ReschedulePayload) => void;
}

const fmt = (d: string, t: string) => {
  try { return `${format(parseISO(d), 'EEE d MMM')} at ${(t || '').slice(0, 5)}`; }
  catch { return `${d} ${t}`; }
};

export default function ConfirmRescheduleDialog({ payload, onCancel, onConfirm }: Props) {
  const open = !!payload;
  return (
    <AlertDialog open={open} onOpenChange={(o) => { if (!o) onCancel(); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Reschedule appointment?</AlertDialogTitle>
          <AlertDialogDescription>
            {payload && (
              <>
                Move <span className="font-medium text-foreground">{payload.patientName}</span> from{' '}
                <span className="font-medium text-foreground">{fmt(payload.oldDate, payload.oldTime)}</span> to{' '}
                <span className="font-medium text-foreground">{fmt(payload.newDate, payload.newTime)}</span>?
                <br />
                <span className="text-xs">The patient and provider will be notified.</span>
              </>
            )}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel onClick={onCancel}>Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={() => payload && onConfirm(payload)}>Confirm move</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}