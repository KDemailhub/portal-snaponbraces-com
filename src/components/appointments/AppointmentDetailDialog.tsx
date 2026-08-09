/**
 * AppointmentDetailDialog — opens when a block is clicked in the calendar.
 * Surfaces full appointment context plus the lifecycle actions appropriate
 * for the current status (confirm, reject, check-in, start, complete,
 * cancel, reschedule, view patient). Cancel uses a reason dialog routed via
 * the parent's `onCancel` handler so the reason is captured for audit.
 */
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { format, parseISO } from 'date-fns';
import { CalendarClock, MapPin, User, UserCheck, PlayCircle, CheckCircle, X, FileText, ExternalLink, Stethoscope, Activity } from 'lucide-react';
import { useNavigate } from '@/lib/router-compat';
import ChangeRequestBadge from './ChangeRequestBadge';
import SlaChip from './SlaChip';

export interface AppointmentLike {
  id: string;
  patient_id: string;
  provider_id: string;
  provider_name: string | null;
  appointment_date: string;
  start_time: string;
  duration_minutes: number;
  type: string;
  status: string;
  room: string | null;
  notes: string | null;
  checked_in_at: string | null;
}

const STATUS_TONE: Record<string, string> = {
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

interface Props {
  appt: AppointmentLike | null;
  patientName: string;
  canEdit: boolean;
  onClose: () => void;
  onUpdateStatus: (id: string, status: string) => void;
  onCheckIn: (appt: AppointmentLike) => void;
  onCancel: (id: string) => void;
  /** Open the Quick Procedure express-lane for this appointment's patient. */
  onQuickProc?: (appt: AppointmentLike) => void;
  /** Whether the current user is allowed to capture procedures (clinical edit). */
  canQuickProc?: boolean;
}

export default function AppointmentDetailDialog({ appt, patientName, canEdit, onClose, onUpdateStatus, onCheckIn, onCancel, onQuickProc, canQuickProc }: Props) {
  const navigate = useNavigate();
  if (!appt) return null;
  const endTime = (() => {
    try {
      const [h, m] = appt.start_time.split(':').map(Number);
      const total = h * 60 + m + (appt.duration_minutes || 30);
      return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
    } catch { return ''; }
  })();

  return (
    <Dialog open={!!appt} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="sm:max-w-md max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <CalendarClock className="w-4 h-4" /> Appointment details
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-3">
          <div className="flex items-center gap-2 flex-wrap">
            <Badge className={STATUS_TONE[appt.status] || ''}>{appt.status.replace('_', ' ')}</Badge>
            <SlaChip appointmentDate={appt.appointment_date} startTime={appt.start_time} status={appt.status} />
            <ChangeRequestBadge appointmentId={appt.id} />
          </div>

          <div>
            <button
              onClick={() => { onClose(); navigate(`/patient/${appt.patient_id}`); }}
              className="text-base font-semibold text-foreground hover:text-primary hover:underline inline-flex items-center gap-1"
            >
              {patientName} <ExternalLink className="w-3 h-3" />
            </button>
          </div>

          <Separator />

          <div className="grid grid-cols-2 gap-3 text-xs">
            <div className="space-y-1">
              <p className="text-muted-foreground">Date</p>
              <p className="font-medium">{format(parseISO(appt.appointment_date), 'EEE, d MMM yyyy')}</p>
            </div>
            <div className="space-y-1">
              <p className="text-muted-foreground">Time</p>
              <p className="font-medium font-mono">{appt.start_time?.slice(0, 5)}{endTime && ` – ${endTime}`}</p>
            </div>
            <div className="space-y-1">
              <p className="text-muted-foreground">Duration</p>
              <p className="font-medium">{appt.duration_minutes} min</p>
            </div>
            <div className="space-y-1">
              <p className="text-muted-foreground">Type</p>
              <p className="font-medium capitalize">{appt.type}</p>
            </div>
            <div className="space-y-1">
              <p className="text-muted-foreground flex items-center gap-1"><User className="w-3 h-3" /> Provider</p>
              <p className="font-medium">{appt.provider_name || '—'}</p>
            </div>
            <div className="space-y-1">
              <p className="text-muted-foreground flex items-center gap-1"><MapPin className="w-3 h-3" /> Room</p>
              <p className="font-medium">{appt.room || '—'}</p>
            </div>
          </div>

          {appt.checked_in_at && (
            <div className="text-xs text-emerald-600 font-medium">
              ✓ Checked in at {format(new Date(appt.checked_in_at), 'HH:mm')}
            </div>
          )}

          {appt.notes && (
            <>
              <Separator />
              <div className="space-y-1">
                <p className="text-xs text-muted-foreground flex items-center gap-1"><FileText className="w-3 h-3" /> Notes</p>
                <p className="text-xs whitespace-pre-wrap">{appt.notes}</p>
              </div>
            </>
          )}
        </div>

        <DialogFooter className="flex-wrap gap-2">
          <Button size="sm" className="gap-1" title="Open the visit workspace for this appointment"
            onClick={() => { onClose(); navigate(`/visit/${appt.id}`); }}>
            <Activity className="w-3 h-3" /> Open visit
          </Button>
          {canEdit && appt.status === 'pending_confirmation' && (
            <>
              <Button size="sm" variant="outline" className="gap-1 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-900/20 dark:text-emerald-400"
                onClick={() => { onUpdateStatus(appt.id, 'scheduled'); onClose(); }}>
                <CheckCircle className="w-3 h-3" /> Confirm
              </Button>
              <Button size="sm" variant="ghost" className="text-destructive gap-1"
                onClick={() => { onUpdateStatus(appt.id, 'rejected'); onClose(); }}>
                <X className="w-3 h-3" /> Reject
              </Button>
            </>
          )}
          {canEdit && (appt.status === 'scheduled' || appt.status === 'confirmed') && (
            <Button size="sm" variant="outline" className="gap-1" onClick={() => { onCheckIn(appt); onClose(); }}>
              <UserCheck className="w-3 h-3" /> Check in
            </Button>
          )}
          {canEdit && appt.status === 'checked_in' && (
            <Button size="sm" className="gap-1" onClick={() => { onUpdateStatus(appt.id, 'in_progress'); onClose(); }}>
              <PlayCircle className="w-3 h-3" /> Start
            </Button>
          )}
          {canEdit && appt.status === 'in_progress' && (
            <Button size="sm" className="gap-1" onClick={() => { onUpdateStatus(appt.id, 'completed'); onClose(); }}>
              <CheckCircle className="w-3 h-3" /> Complete
            </Button>
          )}
          {canQuickProc && onQuickProc && (
            <Button size="sm" variant="outline" className="gap-1" title="Walk-in / single procedure"
              onClick={() => { onQuickProc(appt); onClose(); }}>
              <Stethoscope className="w-3 h-3" /> Quick procedure
            </Button>
          )}
          {canEdit && ['pending_confirmation', 'scheduled', 'confirmed', 'checked_in'].includes(appt.status) && (
            <Button size="sm" variant="ghost" className="text-destructive gap-1"
              onClick={() => { onCancel(appt.id); onClose(); }}>
              <X className="w-3 h-3" /> Cancel
            </Button>
          )}
          <Button size="sm" variant="ghost" onClick={onClose}>Close</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}