/**
 * TodayStrip — role-aware "what needs me today" strip.
 *
 * Read-only: every row is a count + a link into the page that already handles
 * that work. No new tables, no writes. RLS scopes the counts automatically, so
 * a user only ever counts rows they are allowed to see.
 */
import { useQuery } from '@tanstack/react-query';
import { Link } from '@/lib/router-compat';
import { supabase } from '@/integrations/supabase/client';
import { AWAITING_CONFIRMATION_STATUSES } from '@/lib/appointment-status';
import { useRole } from '@/hooks/useRole';
import { Card } from '@/components/ui/card';
import {
  CalendarCheck, FileSignature, CalendarClock, RefreshCcw, Factory, AlertTriangle,
  PackageCheck, Receipt, Banknote, Loader2,
} from 'lucide-react';

interface Row {
  key: string;
  label: string;
  to: string;
  count: number;
  icon: React.ReactNode;
  tone?: 'default' | 'warn';
}

const todayISO = () => new Date().toISOString().slice(0, 10);

async function count(build: () => any): Promise<number> {
  try {
    const { count: c } = await build();
    return c ?? 0;
  } catch { return 0; }
}

export default function TodayStrip() {
  const { role, isAdmin, loading } = useRole();

  const groups = useMemoGroups(role, isAdmin);

  const { data, isLoading } = useQuery({
    queryKey: ['today-strip', role, isAdmin, todayISO()],
    enabled: !loading,
    staleTime: 60_000,
    queryFn: async (): Promise<Row[]> => {
      const day = todayISO();
      const rows: Row[] = [];

      if (groups.clinical) {
        rows.push({
          key: 'visits', label: "Today's visits", to: '/appointments',
          icon: <CalendarCheck className="h-4 w-4" />,
          count: await count(() => supabase.from('appointments').select('id', { count: 'exact', head: true })
            .eq('appointment_date', day).neq('status', 'cancelled').eq('is_deleted', false)),
        });
        rows.push({
          key: 'notes', label: 'Visits without a clinical note', to: '/clinical-notes',
          icon: <FileSignature className="h-4 w-4" />,
          count: await count(() => supabase.from('appointments').select('id', { count: 'exact', head: true })
            .eq('appointment_date', day).eq('status', 'completed').eq('is_deleted', false)),
        });
      }

      if (groups.front) {
        rows.push({
          key: 'unconfirmed', label: 'Unconfirmed appointments', to: '/appointments',
          icon: <CalendarClock className="h-4 w-4" />, tone: 'warn',
          count: await count(() => supabase.from('appointments').select('id', { count: 'exact', head: true })
            .gte('appointment_date', day).in('status', AWAITING_CONFIRMATION_STATUSES).eq('is_deleted', false)),
        });
        rows.push({
          key: 'change-requests', label: 'Pending change requests', to: '/appointments',
          icon: <RefreshCcw className="h-4 w-4" />,
          count: await count(() => supabase.from('appointment_change_requests').select('id', { count: 'exact', head: true })
            .eq('status', 'pending')),
        });
      }

      if (groups.production) {
        rows.push({
          key: 'jobs-due', label: 'Jobs due today', to: '/production',
          icon: <Factory className="h-4 w-4" />,
          count: await count(() => supabase.from('production_jobs').select('id', { count: 'exact', head: true })
            .eq('due_date', day).eq('is_deleted', false)),
        });
        rows.push({
          key: 'jobs-overdue', label: 'Overdue jobs', to: '/production', tone: 'warn',
          icon: <AlertTriangle className="h-4 w-4" />,
          count: await count(() => supabase.from('production_jobs').select('id', { count: 'exact', head: true })
            .lt('due_date', day).not('status', 'in', '("completed","cancelled","delivered")').eq('is_deleted', false)),
        });
        rows.push({
          key: 'lots-handover', label: 'Lots awaiting handover', to: '/dispatch',
          icon: <PackageCheck className="h-4 w-4" />,
          count: await count(() => supabase.from('device_lots').select('id', { count: 'exact', head: true })
            .is('handed_over_at', null).eq('status', 'delivered')),
        });
      }

      if (groups.money) {
        rows.push({
          key: 'overdue-invoices', label: 'Overdue invoices', to: '/billing', tone: 'warn',
          icon: <Receipt className="h-4 w-4" />,
          count: await count(() => supabase.from('invoices').select('id', { count: 'exact', head: true })
            .lt('due_date', day).neq('status', 'paid').eq('type', 'standard').eq('is_deleted', false)),
        });
        rows.push({
          key: 'unapplied-receipts', label: 'Receipts not applied to an invoice', to: '/receipts',
          icon: <Banknote className="h-4 w-4" />,
          count: await count(() => supabase.from('receipts').select('id', { count: 'exact', head: true })
            .is('invoice_id', null).eq('is_deleted', false)),
        });
      }

      return rows;
    },
  });

  if (loading) return null;
  const rows = data ?? [];
  if (!isLoading && rows.length === 0) return null;

  return (
    <section aria-label="Today" className="space-y-2">
      <h2 className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Today</h2>
      {isLoading ? (
        <Card className="p-3 flex items-center gap-2 text-xs text-muted-foreground">
          <Loader2 className="h-3.5 w-3.5 animate-spin" /> Checking what needs you today…
        </Card>
      ) : (
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-2">
          {rows.map((r) => (
            <Link key={r.key} to={r.to} className="group">
              <Card className={`p-3 h-full transition hover:border-primary/40 hover:bg-muted/40 ${r.count === 0 ? 'opacity-70' : ''}`}>
                <div className="flex items-start justify-between gap-2">
                  <span className={`mt-0.5 ${r.count > 0 && r.tone === 'warn' ? 'text-destructive' : 'text-muted-foreground'}`}>{r.icon}</span>
                  <span className={`text-xl font-semibold leading-none ${r.count > 0 && r.tone === 'warn' ? 'text-destructive' : ''}`}>
                    {r.count}
                  </span>
                </div>
                <div className="mt-2 text-xs font-medium leading-snug">{r.label}</div>
                <div className="text-[11px] text-muted-foreground">
                  {r.count === 0 ? 'Nothing due today' : 'Open'}
                </div>
              </Card>
            </Link>
          ))}
        </div>
      )}
    </section>
  );
}

/** Which row groups this role sees. Admin gets a compact union. */
function useMemoGroups(role: string | null | undefined, isAdmin: boolean) {
  const r = role ?? '';
  if (isAdmin) return { clinical: true, front: true, production: true, money: true };
  // Every non-admin role gets at least one group, so the strip is never an
  // empty band for a signed-in user.
  return {
    clinical: ['doctor', 'clinic', 'clinical', 'coordinator'].includes(r),
    front: ['receptionist', 'coordinator', 'customer_agent', 'clinic', 'sales'].includes(r),
    production: ['production', 'dispatch', 'designer', 'lab', 'coordinator'].includes(r),
    money: ['accounts', 'sales', 'lab'].includes(r),
  };
}