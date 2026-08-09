/**
 * ModuleHealthStrip — small status pills summarising the health of each
 * module the current role can see. Click to jump into that module.
 */
import { Link } from '@/lib/router-compat';
import { Badge } from '@/components/ui/badge';
import { useViewProjection } from '@/hooks/useViewProjection';
import { useRole } from '@/hooks/useRole';

interface Pill {
  label: string;
  count: number;
  to: string;
  visible: boolean;
  tone?: 'default' | 'warn' | 'bad';
}

export default function ModuleHealthStrip() {
  const { role } = useRole();
  const { data: p } = useViewProjection(role);
  if (!p) return null;

  const pills: Pill[] = ([
    { label: 'Inbox', count: p.inbox_items ?? 0, to: '/inbox', visible: true, tone: ((p.inbox_items ?? 0) > 0 ? 'warn' : 'default') as Pill['tone'] },
    { label: 'Today', count: p.upcoming_appointments_24h ?? 0, to: '/appointments', visible: p.upcoming_appointments_24h != null },
    { label: 'Findings', count: p.pending_findings ?? 0, to: '/clinical-notes', visible: p.pending_findings != null, tone: (p.pending_findings ?? 0) > 0 ? 'warn' : 'default' },
    { label: 'Consents', count: p.pending_consents ?? 0, to: '/consent-forms', visible: p.pending_consents != null },
    { label: 'Active jobs', count: p.active_jobs ?? 0, to: '/production', visible: p.active_jobs != null },
    { label: 'Overdue jobs', count: p.overdue_jobs ?? 0, to: '/production?filter=overdue', visible: p.overdue_jobs != null, tone: (p.overdue_jobs ?? 0) > 0 ? 'bad' : 'default' },
    { label: 'Ready to ship', count: p.ready_to_ship ?? 0, to: '/dispatch', visible: p.ready_to_ship != null },
    { label: 'Booking req.', count: p.open_booking_requests ?? 0, to: '/appointments?tab=requests', visible: p.open_booking_requests != null, tone: (p.open_booking_requests ?? 0) > 0 ? 'warn' : 'default' },
    { label: 'Overdue inv.', count: p.overdue_invoices ?? 0, to: '/billing?filter=overdue', visible: p.overdue_invoices != null, tone: (p.overdue_invoices ?? 0) > 0 ? 'bad' : 'default' },
    { label: 'Drafts', count: p.drafts ?? 0, to: '/billing?filter=draft', visible: p.drafts != null },
    { label: 'Alerts', count: p.open_alerts ?? 0, to: '/inbox?view=actions', visible: (p.open_alerts ?? 0) > 0, tone: 'warn' },
  ] as Pill[]).filter((x) => x.visible);

  if (pills.length === 0) return null;

  return (
    <div className="flex gap-2 overflow-x-auto py-1 -mx-1 px-1 scrollbar-thin">
      {pills.map((pill) => (
        <Link key={pill.label} to={pill.to} className="shrink-0">
          <Badge
            variant="outline"
            className={
              pill.tone === 'bad' ? 'border-destructive/50 text-destructive' :
              pill.tone === 'warn' ? 'border-amber-300 text-amber-700 dark:text-amber-300' : ''
            }
          >
            {pill.label}: <span className="ml-1 font-semibold tabular-nums">{pill.count}</span>
          </Badge>
        </Link>
      ))}
    </div>
  );
}
