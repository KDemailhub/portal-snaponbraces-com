/**
 * ChangeRequestBadge — pulsing dot + count of pending change requests on a
 * specific appointment. Clicking scrolls / opens the existing
 * AppointmentChangeRequestsPanel (via ?request_id deep-link).
 *
 * Renders nothing when there are no pending requests so it stays out of the
 * way on healthy appointments.
 */
import { useNavigate } from '@/lib/router-compat';
import { Badge } from '@/components/ui/badge';
import { MessageSquareReply } from 'lucide-react';
import { useAppointmentChangeRequests } from '@/hooks/useAppointmentChangeRequests';

interface Props {
  appointmentId: string;
  className?: string;
}

export default function ChangeRequestBadge({ appointmentId, className }: Props) {
  const count = useAppointmentChangeRequests(appointmentId);
  const navigate = useNavigate();
  if (count === 0) return null;
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        // The panel is rendered at the top of /appointments; deep-link scrolls it
        // into view + highlights the row.
        navigate(`/appointments?appointment_id=${appointmentId}`, { replace: false });
        // Best-effort scroll for users already on /appointments.
        setTimeout(() => {
          const el = document.querySelector('[id^="acr-"]');
          el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }, 100);
      }}
      className={`inline-flex items-center ${className ?? ''}`}
      title={`${count} pending change request${count === 1 ? '' : 's'}`}
    >
      <Badge
        variant="outline"
        className="gap-1 text-[10px] font-normal border-blue-400/50 text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-900/20"
      >
        <span className="relative flex h-1.5 w-1.5">
          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-blue-400 opacity-75" />
          <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-blue-500" />
        </span>
        <MessageSquareReply className="h-2.5 w-2.5" /> {count}
      </Badge>
    </button>
  );
}
