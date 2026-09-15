/**
 * RecentActivityFeed — universal "last N events" stream rendered as a
 * two-column grid. Reads from `domain_events` (RLS-scoped server-side via
 * `can_access_patient`) and additionally hides rows the current user has
 * no module-level `.view` permission for. Subscribes to realtime so new
 * events prepend live.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from '@/lib/router-compat';
import { supabase } from '@/integrations/supabase/client';
import { usePermissions, type PermModule } from '@/hooks/usePermissions';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { formatDistanceToNow } from 'date-fns';
import { formatDateTime } from '@/lib/utils';
import {
  Activity, Receipt, FileText, CalendarDays, MessageSquare, Stethoscope,
  Factory, Truck, Wallet, ClipboardCheck, AlertTriangle, type LucideIcon,
} from 'lucide-react';
import RelationalChip from '@/components/RelationalChip';
import { notificationLink } from '@/lib/notification-links';
import { useRouteAccess } from '@/hooks/useRouteAccess';
import { useRole } from '@/hooks/useRole';

interface Row {
  id: string;
  occurred_at: string;
  event_type: string;
  patient_id: string | null;
  aggregate_id: string | null;
  aggregate_type: string | null;
  payload: Record<string, unknown> | null;
}

/** map event_type → { module gate, icon, title fn, link fn, chip } */
function meta(ev: Row): { module: PermModule | null; icon: LucideIcon; title: string; link: string | null; chip: string | null } {
  const p = (ev.payload || {}) as Record<string, unknown>;
  const patientName = (p.patient_name as string) || 'Project';
  const patientLink = ev.patient_id ? `/patient/${ev.patient_id}` : null;
  const t = ev.event_type;
  const projectChip = (p.patient_code as string) || (p.project_code as string) || patientName;

  if (t.startsWith('invoice.')) {
    const inv = (p.invoice_number as string) || '';
    const verb = t === 'invoice.paid' ? 'paid' : t === 'invoice.sent' ? 'sent' : t === 'invoice.deleted' ? 'deleted' : 'created';
    return { module: 'invoicing', icon: Receipt, title: `Invoice ${inv} ${verb} — ${patientName}`,
             link: ev.aggregate_id ? `/billing/${ev.aggregate_id}` : '/billing',
             chip: inv ? `#${inv}` : projectChip };
  }
  if (t === 'receipt.recorded' || t === 'payment_received') {
    return { module: 'finance', icon: Wallet, title: `Payment received — ${patientName}`,
             link: ev.aggregate_id ? `/billing/${ev.aggregate_id}` : '/billing',
             chip: projectChip };
  }
  if (t === 'expense.recorded') {
    return { module: 'finance', icon: Wallet, title: `Expense recorded — ${(p.category as string) || ''}`.trim(),
             link: '/billing/expenses',
             chip: (p.category as string) || 'Expense' };
  }
  if (t.startsWith('case_request.')) {
    const verb = t === 'case_request.converted' ? 'converted to project' : 'submitted';
    return { module: 'clinical', icon: FileText, title: `Case ${verb} — ${patientName}`,
             link: t === 'case_request.converted' ? patientLink : notificationLink('case_request', ev.aggregate_id),
             chip: projectChip };
  }
  if (t === 'treatment_plan_option.executed' || t === 'plan_finalized' || t === 'plan.published') {
    return { module: 'clinical', icon: ClipboardCheck, title: `Plan published — ${patientName}`,
             link: patientLink, chip: projectChip };
  }
  if (t === 'plan_unfinalized') {
    return { module: 'clinical', icon: ClipboardCheck, title: `Plan re-opened — ${patientName}`, link: patientLink, chip: projectChip };
  }
  if (t === 'new_remark' || t === 'mention') {
    return { module: 'clinical', icon: MessageSquare, title: `Remark — ${patientName}`, link: patientLink, chip: projectChip };
  }
  if (t.startsWith('clinical_finding') || t === 'finding_created') {
    return { module: 'clinical', icon: Stethoscope, title: `Clinical finding — ${patientName}`, link: patientLink, chip: projectChip };
  }
  if (t === 'procedure_completed' || t === 'procedure_started') {
    return { module: 'clinical', icon: Stethoscope, title: `Procedure ${t.split('_')[1]} — ${patientName}`, link: patientLink, chip: projectChip };
  }
  if (t.startsWith('appointment')) {
    const verb = t.includes('rescheduled') ? 'rescheduled' : t.includes('requested') ? 'requested' : 'scheduled';
    return { module: 'appointments', icon: CalendarDays, title: `Appointment ${verb} — ${patientName}`,
             link: notificationLink('appointment', ev.aggregate_id),
             chip: projectChip };
  }
  if (t.startsWith('job.') || t === 'stage_backward') {
    const stage = (p.new_stage as string) || (p.stage as string) || '';
    return { module: 'production', icon: Factory, title: `Production: ${stage || 'stage changed'} — ${patientName}`,
             link: notificationLink('production_job', ev.aggregate_id),
             chip: projectChip };
  }
  if (t.startsWith('shipment')) {
    const verb = t.split('.')[1] || 'updated';
    return { module: 'dispatch', icon: Truck, title: `Shipment ${verb} — ${patientName}`, link: '/dispatch', chip: projectChip };
  }
  if (t === 'low_stock_alert') {
    return { module: 'inventory', icon: AlertTriangle, title: `Low stock — ${(p.item_name as string) || 'item'}`, link: '/inventory',
             chip: (p.item_name as string) || 'Item' };
  }
  if (t === 'consent_signed') {
    return { module: 'clinical', icon: ClipboardCheck, title: `Consent signed — ${patientName}`, link: patientLink, chip: projectChip };
  }
  if (t === 'progress_photo_uploaded') {
    return { module: 'clinical', icon: Activity, title: `Progress photo — ${patientName}`, link: patientLink, chip: projectChip };
  }
  if (t === 'user.role_assigned') {
    return { module: 'settings', icon: Activity, title: `Role assigned`, link: '/team', chip: null };
  }
  // unknown → no module gate, hide from non-admins via the caller
  return { module: null, icon: Activity, title: t.replace(/[._]/g, ' '), link: patientLink, chip: ev.patient_id ? projectChip : null };
}

const MODULE_FOR_ADMIN_PASS_THROUGH: PermModule[] = ['clinical','invoicing','finance','crm','communications','production','dispatch','inventory','appointments','settings'];

export default function RecentActivityFeed({ limit = 10 }: { limit?: number }) {
  const { can, loading: permLoading } = usePermissions();
  const { role } = useRole();
  const { canOpen } = useRouteAccess();
  const navigate = useNavigate();
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);

  const chanIdRef = useRef(`recent-activity-feed-${Math.random().toString(36).slice(2)}`);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { data } = await supabase
        .from('domain_events')
        .select('id, occurred_at, event_type, patient_id, aggregate_id, aggregate_type, payload')
        .order('occurred_at', { ascending: false })
        .limit(40);
      if (cancelled) return;
      setRows((data ?? []) as Row[]);
      setLoading(false);
    })();
    const ch = supabase
      .channel(chanIdRef.current)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'domain_events' }, (payload) => {
        const r = payload.new as Row;
        setRows((prev) => [r, ...prev].slice(0, 40));
      })
      .subscribe();
    return () => { cancelled = true; supabase.removeChannel(ch); };
  }, []);

  const visible = useMemo(() => {
    if (permLoading) return [];
    return rows
      .map((r) => ({ row: r, m: meta(r) }))
      .filter(({ m }) => !m.module || can(m.module, 'view') || MODULE_FOR_ADMIN_PASS_THROUGH.some((mod) => can(mod, 'administer')))
      .slice(0, limit);
  }, [rows, can, permLoading, limit]);

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm flex items-center gap-2">
          <Activity className="h-4 w-4" /> Recent activity
        </CardTitle>
      </CardHeader>
      <CardContent className="pt-2">
        {loading ? (
          <p className="text-xs text-muted-foreground">Loading…</p>
        ) : visible.length === 0 ? (
          <p className="text-xs text-muted-foreground">Nothing yet — activity will appear here.</p>
        ) : (
          <ul className="grid grid-cols-1 md:grid-cols-2 gap-x-4 gap-y-1.5">
            {visible.map(({ row, m }) => {
              const Icon = m.icon;
              // A row still shows, but it is not clickable when the target page
              // would refuse this role — no more "No access to this section".
              const openable = !!m.link && canOpen(m.link);
              return (
                <li key={row.id}>
                  <button
                    type="button"
                    onClick={() => openable && m.link && navigate(m.link)}
                    disabled={!openable}
                    className="w-full flex items-start gap-2 rounded-md px-2 py-1.5 text-left hover:bg-muted/60 transition-colors disabled:opacity-60 disabled:cursor-default"
                    title={formatDateTime(row.occurred_at)}
                  >
                    <Icon className="h-3.5 w-3.5 mt-0.5 shrink-0 text-muted-foreground" />
                    <span className="flex-1 min-w-0">
                      <span className="block text-xs font-medium truncate">{m.title}</span>
                      <span className="flex items-center gap-1.5 mt-0.5">
                        {m.chip && (row.patient_id ? (
                          <RelationalChip
                            type="patient"
                            id={row.patient_id}
                            label={m.chip}
                            variant="secondary"
                            className="h-4 px-1.5 text-[10px] max-w-[220px]"
                          />
                        ) : (
                          <Badge variant="secondary" className="h-4 px-1.5 text-[10px] font-normal max-w-[220px] truncate">
                            {m.chip}
                          </Badge>
                        ))}
                        <span className="text-[10px] text-muted-foreground">
                          {formatDistanceToNow(new Date(row.occurred_at), { addSuffix: true })}
                        </span>
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}