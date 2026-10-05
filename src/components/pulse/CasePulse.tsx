/**
 * CasePulse — compact per-project health strip.
 *
 * Renders a horizontal row of small metric tiles for a single patient/project:
 * open tasks, latest plan, active production jobs, outstanding invoice balance,
 * next appointment, last activity. Each tile is RBAC-gated via `usePermissions`
 * and short-circuits the underlying query when the viewer lacks the module
 * grant — RLS is still authoritative for whatever does get queried.
 *
 * Drop-in: `<CasePulse patientId={id} />` above the Workbench content.
 */
import { useEffect, useState } from 'react';
import { EXCLUDE_ESTIMATES } from '@/lib/invoice-scope';
import { Link } from '@/lib/router-compat';
import { supabase } from '@/integrations/supabase/client';
import { usePermissions } from '@/hooks/usePermissions';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { formatProjectDate } from '@/lib/format';
import { formatBase, convertToBase } from '@/lib/money';
import {
  CheckSquare, FileText, Factory, Receipt as ReceiptIcon, CalendarClock, Activity,
} from 'lucide-react';

interface Props { patientId: string }

interface PulseData {
  openTasks: number | null;
  planStatus: string | null;
  productionOpen: number | null;
  invoiceOutstanding: number | null;
  nextAppointmentAt: string | null;
  lastActivityAt: string | null;
}

const EMPTY: PulseData = {
  openTasks: null, planStatus: null, productionOpen: null,
  invoiceOutstanding: null, nextAppointmentAt: null, lastActivityAt: null,
};

export default function CasePulse({ patientId }: Props) {
  const { can, loading: permLoading } = usePermissions();
  const [data, setData] = useState<PulseData>(EMPTY);
  const [loading, setLoading] = useState(true);

  const showClinical = can('clinical', 'view');
  const showProduction = can('production', 'view') || can('design', 'view') || can('dispatch', 'view');
  const showInvoices = can('invoicing', 'view') || can('finance', 'view');
  const showAppointments = can('appointments', 'view') || can('clinical', 'view');

  useEffect(() => {
    if (permLoading || !patientId) return;
    let cancelled = false;
    (async () => {
      setLoading(true);
      const nowIso = new Date().toISOString();
      const [tasksRes, planRes, prodRes, invRes, apptRes, eventsRes] = await Promise.all([
        supabase.from('tasks')
          .select('id', { count: 'exact', head: true })
          .eq('patient_id', patientId)
          .neq('status', 'done'),
        showClinical
          ? supabase.from('phases')
              .select('phase_name, status, updated_at')
              .eq('patient_id', patientId)
              .order('updated_at', { ascending: false })
              .limit(1)
              .maybeSingle()
          : Promise.resolve({ data: null as any }),
        showProduction
          ? supabase.from('production_jobs')
              .select('id', { count: 'exact', head: true })
              .eq('patient_id', patientId)
              .not('status', 'in', '(completed,cancelled,dispatched)')
          : Promise.resolve({ count: null as any }),
        showInvoices
          ? supabase.from('invoices')
              .select('balance_due, status, is_deleted, currency_local, exchange_rate')
              .eq('patient_id', patientId)
              .eq('is_deleted', false)
              .or(EXCLUDE_ESTIMATES)
              .limit(500)
          : Promise.resolve({ data: [] as any[] }),
        showAppointments
          ? supabase.from('appointments')
              .select('appointment_date, start_time')
              .eq('patient_id', patientId)
              .gte('appointment_date', nowIso.slice(0, 10))
              .order('appointment_date', { ascending: true })
              .order('start_time', { ascending: true })
              .limit(1)
              .maybeSingle()
          : Promise.resolve({ data: null as any }),
        supabase.from('domain_events')
          .select('occurred_at')
          .eq('patient_id', patientId)
          .order('occurred_at', { ascending: false })
          .limit(1)
          .maybeSingle(),
      ]);

      if (cancelled) return;

      const invoices = ((invRes as any).data ?? []) as Array<{ balance_due: number | null; status: string | null; currency_local?: string | null; exchange_rate?: number | null }>;
      const outstanding = invoices.reduce((sum, inv) => {
        // Drafts are not yet owed; void/cancelled never are.
        if (inv.status === 'draft' || inv.status === 'void' || inv.status === 'cancelled') return sum;
        const bal = Number(inv.balance_due ?? 0);
        // balance_due is local currency; frozen rate is "1 USD = N local".
        return sum + convertToBase(bal, Number(inv.exchange_rate ?? 1) || 1);
      }, 0);

      setData({
        openTasks: (tasksRes as any).count ?? 0,
        planStatus: (planRes as any).data?.phase_name ?? (planRes as any).data?.status ?? null,
        productionOpen: showProduction ? ((prodRes as any).count ?? 0) : null,
        invoiceOutstanding: showInvoices ? outstanding : null,
        nextAppointmentAt: (apptRes as any).data?.appointment_date ?? null,
        lastActivityAt: (eventsRes as any).data?.occurred_at ?? null,
      });
      setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [patientId, permLoading, showClinical, showProduction, showInvoices, showAppointments]);

  if (permLoading) return null;

  const tiles: Array<{ key: string; show: boolean; icon: any; label: string; value: React.ReactNode; tone: string; to?: string }> = [
    {
      key: 'tasks',
      show: true,
      icon: CheckSquare,
      label: 'Open tasks',
      value: data.openTasks ?? '—',
      tone: (data.openTasks ?? 0) > 0 ? 'text-warning' : 'text-muted-foreground',
      to: '/inbox',
    },
    {
      key: 'plan',
      show: showClinical,
      icon: FileText,
      label: 'Plan',
      value: data.planStatus ?? 'None',
      tone: 'text-foreground',
    },
    {
      key: 'prod',
      show: showProduction,
      icon: Factory,
      label: 'Production',
      value: data.productionOpen != null ? `${data.productionOpen} open` : '—',
      tone: (data.productionOpen ?? 0) > 0 ? 'text-info' : 'text-muted-foreground',
      to: '/production',
    },
    {
      key: 'inv',
      show: showInvoices,
      icon: ReceiptIcon,
      label: 'Outstanding',
      value: data.invoiceOutstanding != null
        ? formatBase(data.invoiceOutstanding)
        : '—',
      tone: (data.invoiceOutstanding ?? 0) > 0 ? 'text-destructive' : 'text-success',
    },
    {
      key: 'next',
      show: showAppointments,
      icon: CalendarClock,
      label: 'Next appt',
      value: data.nextAppointmentAt ? formatProjectDate(data.nextAppointmentAt) : 'None',
      tone: 'text-foreground',
    },
    {
      key: 'activity',
      show: true,
      icon: Activity,
      label: 'Last activity',
      value: data.lastActivityAt ? formatProjectDate(data.lastActivityAt) : '—',
      tone: 'text-muted-foreground',
    },
  ];

  const visible = tiles.filter((t) => t.show);

  return (
    <Card className="p-3">
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2">
        {visible.map((t) => {
          const Icon = t.icon;
          const body = (
            <div className="flex items-center gap-2 rounded-md border bg-card/50 px-2.5 py-2 hover:bg-accent/40 transition-colors">
              <Icon className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
              <div className="min-w-0 flex-1">
                <div className="text-[10px] uppercase tracking-wide text-muted-foreground truncate">{t.label}</div>
                {loading ? (
                  <Skeleton className="h-3.5 w-16 mt-0.5" />
                ) : (
                  <div className={`text-xs font-medium truncate ${t.tone}`}>{t.value}</div>
                )}
              </div>
            </div>
          );
          return t.to ? (
            <Link key={t.key} to={t.to} className="block">{body}</Link>
          ) : (
            <div key={t.key}>{body}</div>
          );
        })}
      </div>
      <div className="mt-1.5 text-[10px] text-muted-foreground/70 px-0.5">
        Pulse · filtered by your role & RLS
      </div>
    </Card>
  );
}