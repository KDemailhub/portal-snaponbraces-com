/**
 * RoleDashboardOverview — single composable block that surfaces the
 * "across modules" snapshot for the current role. Drop this at the top
 * of any role dashboard (DoctorDashboard, ProductionDashboard, etc.) so
 * users always have the same situational awareness regardless of where
 * they land.
 *
 * Drives off:
 *   - useViewProjection (single dashboard_counts RPC, RLS-scoped)
 *   - useInbox (next-actions RPC)
 *   - usePermissions (for CTA gating in QuickActions)
 *
 * No additional fetches, no module-specific assumptions.
 */
import type { ReactElement } from 'react';
import { useRole } from '@/hooks/useRole';
import { useViewProjection } from '@/hooks/useViewProjection';
import KpiTile from './KpiTile';
import InboxPreview from './InboxPreview';
import ModuleHealthStrip from './ModuleHealthStrip';
import QuickActions from './QuickActions';
import RecentActivityFeed from '@/components/feed/RecentActivityFeed';
import { formatBase } from '@/lib/money';
import {
  AlertTriangle, CalendarDays, ClipboardCheck, Stethoscope, Wrench,
  Truck, Receipt, FileText, Wallet, Inbox as InboxIcon, ListChecks, PackageCheck,
} from 'lucide-react';

export default function RoleDashboardOverview() {
  const { role } = useRole();
  const { data: p } = useViewProjection(role);

  const tiles = (() => {
    if (!p) return [];
    const rows: { key: string; node: ReactElement }[] = [];
    const push = (key: string, node: ReactElement) => rows.push({ key, node });

    if (p.open_alerts != null && p.open_alerts > 0) {
      push('alerts', <KpiTile label="Open alerts" value={p.open_alerts} icon={AlertTriangle} tone="warn" to="/inbox?view=actions" />);
    }
    if (p.upcoming_appointments_24h != null) {
      push('appts', <KpiTile label="Today / next 24h" value={p.upcoming_appointments_24h} icon={CalendarDays} to="/appointments" />);
    }
    if (p.pending_consents != null) {
      push('consents', <KpiTile label="Pending consents" value={p.pending_consents} icon={ClipboardCheck} to="/consent-forms" />);
    }
    if (p.pending_findings != null) {
      push('findings', <KpiTile label="Pending findings" value={p.pending_findings} icon={Stethoscope} to="/kanban" />);
    }
    if (p.my_active_jobs != null) {
      push('myjobs', <KpiTile label="My active jobs" value={p.my_active_jobs} icon={Wrench} to="/production?mine=1" />);
    }
    if (p.active_jobs != null && p.my_active_jobs == null) {
      push('jobs', <KpiTile label="Active jobs" value={p.active_jobs} icon={Wrench} to="/production" />);
    }
    if (p.my_design_queue != null) {
      push('design', <KpiTile label="My design queue" value={p.my_design_queue} icon={ListChecks} to="/production?lane=design" />);
    }
    if (p.overdue_jobs != null && p.overdue_jobs > 0) {
      push('overduejobs', <KpiTile label="Overdue jobs" value={p.overdue_jobs} icon={AlertTriangle} tone="bad" to="/production?filter=overdue" />);
    }
    if (p.ready_to_ship != null) {
      push('shipready', <KpiTile label="Ready to ship" value={p.ready_to_ship} icon={PackageCheck} to="/dispatch" />);
    }
    if (p.open_booking_requests != null) {
      push('bookreq', <KpiTile label="Booking requests" value={p.open_booking_requests} icon={CalendarDays} to="/appointments?tab=requests" tone={p.open_booking_requests > 0 ? 'warn' : 'default'} />);
    }
    if (p.overdue_invoices != null) {
      push('overdueinv', <KpiTile label="Overdue invoices" value={p.overdue_invoices} icon={Receipt} tone={p.overdue_invoices > 0 ? 'bad' : 'default'} to="/billing?filter=overdue" />);
    }
    if (p.drafts != null) {
      push('drafts', <KpiTile label="Draft invoices" value={p.drafts} icon={FileText} to="/billing?filter=draft" />);
    }
    if (p.monthly_revenue != null) {
      push('rev', <KpiTile label="Revenue (MTD)" value={formatBase(p.monthly_revenue)} icon={Wallet} tone="good" to="/billing/financial-ledger" />);
    }
    push('inbox', <KpiTile label="Inbox items" value={p.inbox_items ?? 0} icon={InboxIcon} to="/inbox" />);
    return rows;
  })();

  return (
    <div className="space-y-3 mb-4">
      <ModuleHealthStrip />
      {tiles.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-2">
          {tiles.map(t => <div key={t.key}>{t.node}</div>)}
        </div>
      )}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
        <div className="lg:col-span-2"><QuickActions /></div>
        <InboxPreview />
      </div>
      <RecentActivityFeed />
    </div>
  );
}
