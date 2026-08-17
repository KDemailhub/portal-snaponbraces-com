import { lazy, useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from '@/lib/router-compat';
import { supabase } from '@/integrations/supabase/client';
import { OPEN_STATUSES } from '@/lib/appointment-status';
import { useRole } from '@/hooks/useRole';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { EmptyState } from '@/components/ui/empty-state';
import {
  AlertTriangle,
  CheckCircle2,
  RefreshCw,
  ShieldAlert,
  Users,
  Receipt,
  CalendarX,
  Factory,
  Package,
  FileWarning,
  UserMinus,
} from 'lucide-react';
import { formatProjectDate } from '@/lib/format';
import MaintenanceTools from '@/components/admin/MaintenanceTools';

type Severity = 'critical' | 'warning' | 'info';

type Finding = {
  id: string;
  label: string;
  to?: string;
};

type CheckResult = {
  count: number;
  samples: Finding[];
};

type Check = {
  key: string;
  title: string;
  description: string;
  severity: Severity;
  icon: typeof AlertTriangle;
  run: () => Promise<CheckResult>;
};

const severityStyles: Record<Severity, string> = {
  critical: 'border-destructive/40 bg-destructive/5',
  warning: 'border-warning/30 bg-warning',
  info: 'border-border bg-muted/30',
};

const severityBadge: Record<Severity, string> = {
  critical: 'bg-destructive/15 text-destructive border-destructive/30',
  warning: 'bg-warning/15 text-warning border-warning/30',
  info: 'bg-muted text-muted-foreground border-border',
};

function todayIso() {
  return new Date().toISOString();
}

function daysAgoIso(days: number) {
  return new Date(Date.now() - days * 86400000).toISOString();
}

const checks: Check[] = [
  {
    key: 'patients_no_owner',
    title: 'Projects without an owner',
    description: 'Active projects missing both primary and secondary owner — no one is accountable.',
    severity: 'critical',
    icon: UserMinus,
    run: async () => {
      const { data, count } = await supabase
        .from('patients')
        .select('id, patient_name, patient_id_label', { count: 'exact' })
        .is('archived_at', null)
        .is('primary_user_id', null)
        .is('secondary_user_id', null)
        .limit(5);
      return {
        count: count ?? 0,
        samples: (data ?? []).map((p: any) => ({
          id: p.id,
          label: p.patient_id_label ? `${p.patient_id_label} · ${p.patient_name}` : p.patient_name,
          to: `/patient/${p.id}`,
        })),
      };
    },
  },
  {
    key: 'patients_no_doctor',
    title: 'Projects without a doctor',
    description: 'Active projects with no doctor_name set — clinical ownership unclear.',
    severity: 'warning',
    icon: Users,
    run: async () => {
      const { data, count } = await supabase
        .from('patients')
        .select('id, patient_name, patient_id_label', { count: 'exact' })
        .is('archived_at', null)
        .or('doctor_name.is.null,doctor_name.eq.')
        .limit(5);
      return {
        count: count ?? 0,
        samples: (data ?? []).map((p: any) => ({
          id: p.id,
          label: p.patient_id_label ? `${p.patient_id_label} · ${p.patient_name}` : p.patient_name,
          to: `/patient/${p.id}`,
        })),
      };
    },
  },
  {
    key: 'invoices_overdue',
    title: 'Overdue invoices with balance',
    description: 'Invoices past their due date with balance_due > 0 and not paid/void.',
    severity: 'critical',
    icon: Receipt,
    run: async () => {
      const today = todayIso().slice(0, 10);
      const { data, count } = await supabase
        .from('invoices')
        .select('id, invoice_number, patient_name, balance_due, due_date', { count: 'exact' })
        .gt('balance_due', 0)
        .lt('due_date', today)
        .not('status', 'in', '(paid,void,cancelled)')
        .eq('is_deleted', false)
        .order('due_date', { ascending: true })
        .limit(5);
      return {
        count: count ?? 0,
        samples: (data ?? []).map((i: any) => ({
          id: i.id,
          label: `${i.invoice_number ?? i.id.slice(0, 8)} · ${i.patient_name ?? '—'} · due ${formatProjectDate(i.due_date)}`,
          to: `/invoice/${i.id}`,
        })),
      };
    },
  },
  {
    key: 'invoice_reconciliation',
    title: 'Invoices that do not reconcile',
    description:
      'Standing money rule: amount − credit notes − payments − balance due must equal 0.00 for every invoice. Deliberate overpayment is excluded (it is reported separately below), so a non-zero drift here means a duplicate or missing receipt, or a balance edited out of step with the payments behind it.',
    severity: 'critical',
    icon: Receipt,
    run: async () => {
      const { data } = await supabase.rpc('invoice_reconciliation_report' as never);
      const rows = (data as unknown as any[] | null) ?? [];
      return {
        count: rows.length,
        samples: rows.slice(0, 5).map((r: any) => ({
          id: r.invoice_id,
          label: `${r.invoice_number ?? r.invoice_id.slice(0, 8)} · drift ${Number(r.drift).toFixed(2)} (amount ${Number(r.amount).toFixed(2)}, credits ${Number(r.credits).toFixed(2)}, receipts ${Number(r.receipts).toFixed(2)}, balance ${Number(r.balance_due).toFixed(2)}, overpaid ${Number(r.overpaid ?? 0).toFixed(2)})`,
          to: `/invoice/${r.invoice_id}`,
        })),
      };
    },
  },
  {
    key: 'invoice_overpayments',
    title: 'Overpaid invoices (surplus held)',
    description:
      'Invoices where payments plus credit notes exceed the amount owed. This is a supported state, not an error — but the surplus is the client’s money and should be recognised as credit against their future work.',
    severity: 'warning',
    icon: Receipt,
    run: async () => {
      const { data } = await supabase.rpc('invoice_overpayment_report' as never);
      const rows = (data as unknown as any[] | null) ?? [];
      return {
        count: rows.length,
        samples: rows.slice(0, 5).map((r: any) => ({
          id: r.invoice_id,
          label: `${r.invoice_number ?? r.invoice_id.slice(0, 8)} · surplus ${Number(r.overpaid).toFixed(2)} (amount ${Number(r.amount).toFixed(2)}, credits ${Number(r.credits).toFixed(2)}, receipts ${Number(r.receipts).toFixed(2)})`,
          to: `/invoice/${r.invoice_id}`,
        })),
      };
    },
  },
  {
    key: 'appointments_stuck',
    title: 'Past appointments still pending',
    description: 'Appointments whose date is in the past but whose status is still open (awaiting confirmation, scheduled, confirmed, checked in or in progress).',
    severity: 'warning',
    icon: CalendarX,
    run: async () => {
      const today = todayIso().slice(0, 10);
      const { data, count } = await supabase
        .from('appointments')
        .select('id, patient_id, appointment_date, start_time, status, type', { count: 'exact' })
        .lt('appointment_date', today)
        .in('status', OPEN_STATUSES)
        .eq('is_deleted', false)
        .order('appointment_date', { ascending: false })
        .limit(5);
      return {
        count: count ?? 0,
        samples: (data ?? []).map((a: any) => ({
          id: a.id,
          label: `${formatProjectDate(a.appointment_date)} ${a.start_time ?? ''} · ${a.type ?? 'visit'} (${a.status})`,
          to: a.patient_id ? `/patient/${a.patient_id}?tab=appointments` : '/schedule',
        })),
      };
    },
  },
  {
    key: 'appointments_possibly_time_shifted',
    title: 'Possibly time-shifted appointments (source request missing)',
    description:
      'Appointments still awaiting confirmation that have no surviving booking request. Before the timezone fix, externally booked times were stored converted to UTC, so these times may be wrong — and without the source request the intended time cannot be recovered. Confirm the time with the patient before treating it as correct.',
    severity: 'warning',
    icon: CalendarX,
    run: async () => {
      const [{ data: appts, count }, { data: reqs }] = await Promise.all([
        supabase
          .from('appointments')
          .select('id, patient_id, appointment_date, start_time, status', { count: 'exact' })
          .eq('status', 'pending_confirmation')
          .eq('is_deleted', false)
          .order('appointment_date', { ascending: true })
          .limit(50),
        supabase.from('booking_requests').select('appointment_id').not('appointment_id', 'is', null).limit(500),
      ]);
      const linked = new Set((reqs ?? []).map((r: any) => r.appointment_id));
      const orphans = (appts ?? []).filter((a: any) => !linked.has(a.id));
      return {
        count: orphans.length,
        samples: orphans.slice(0, 5).map((a: any) => ({
          id: a.id,
          label: `${formatProjectDate(a.appointment_date)} ${String(a.start_time ?? '').slice(0, 5)} · possibly time-shifted, source request missing`,
          to: a.patient_id ? `/patient/${a.patient_id}?tab=appointments` : '/appointments',
        })),
      };
    },
  },
  {
    key: 'production_stale',
    title: 'Stale production jobs',
    description: 'Production jobs not updated in 14+ days and not in a terminal status (completed/shipped/cancelled).',
    severity: 'warning',
    icon: Factory,
    run: async () => {
      const cutoff = daysAgoIso(14);
      const { data, count } = await supabase
        .from('production_jobs')
        .select('id, display_id, patient_id, status, current_stage, updated_at', { count: 'exact' })
        .lt('updated_at', cutoff)
        .not('status', 'in', '(completed,shipped,cancelled,delivered)')
        .eq('is_deleted', false)
        .order('updated_at', { ascending: true })
        .limit(5);
      return {
        count: count ?? 0,
        samples: (data ?? []).map((j: any) => ({
          id: j.id,
          label: `${j.display_id ?? j.id.slice(0, 8)} · ${j.status} · stage ${j.current_stage ?? '—'} · ${formatProjectDate(j.updated_at)}`,
          to: `/production/${j.id}`,
        })),
      };
    },
  },
  {
    key: 'lots_unlinked',
    title: 'Device lots without a project',
    description: 'Device lots missing patient_id — cannot be traced back to a project.',
    severity: 'warning',
    icon: Package,
    run: async () => {
      const { data, count } = await supabase
        .from('device_lots')
        .select('id, device_type, status, created_at', { count: 'exact' })
        .is('patient_id', null)
        .order('created_at', { ascending: false })
        .limit(5);
      return {
        count: count ?? 0,
        samples: (data ?? []).map((l: any) => ({
          id: l.id,
          label: `${l.device_type ?? 'lot'} · ${l.status ?? '—'} · ${formatProjectDate(l.created_at)}`,
        })),
      };
    },
  },
  {
    key: 'plans_no_phases',
    title: 'Finalized plans not attached to a phase',
    description: 'Finalized treatment plans whose parent phase is missing or deleted — they never appear in the project timeline.',
    severity: 'info',
    icon: FileWarning,
    run: async () => {
      const { data: plans } = await (supabase as any)
        .from('treatment_plans')
        .select('id, phase_id, plan_name')
        .eq('is_finalized', true)
        .eq('is_deleted', false)
        .limit(200);
      if (!plans || plans.length === 0) return { count: 0, samples: [] };
      const phaseIds = Array.from(new Set(plans.map((p: any) => p.phase_id).filter(Boolean)));
      const { data: phaseRows } = await (supabase as any)
        .from('phases')
        .select('id, patient_id')
        .in('id', phaseIds.length ? phaseIds : ['00000000-0000-0000-0000-000000000000'])
        .eq('is_deleted', false)
        .limit(500);
      const livePhases = new Map((phaseRows ?? []).map((r: any) => [r.id, r.patient_id]));
      const offenders = plans.filter((p: any) => !p.phase_id || !livePhases.has(p.phase_id));
      return {
        count: offenders.length,
        samples: offenders.slice(0, 5).map((p: any) => ({
          id: p.id,
          label: `${p.plan_name ?? 'Plan'} · ${p.id.slice(0, 8)}`,
          to: `/plan/${p.id}`,
        })),
      };
    },
  },
  {
    key: 'profiles_no_name',
    title: 'Users with no display name',
    description: 'Profiles missing display_name — they show as raw user ids in lists.',
    severity: 'info',
    icon: Users,
    run: async () => {
      const { data, count } = await supabase
        .from('profiles')
        .select('user_id, display_name, email', { count: 'exact' })
        .or('display_name.is.null,display_name.eq.')
        .limit(5);
      return {
        count: count ?? 0,
        samples: (data ?? []).map((p: any) => ({
          id: p.user_id,
          label: p.email ?? p.user_id,
        })),
      };
    },
  },
];

checks.push({
  key: 'circle_orphans',
  title: 'Circle rows pointing at something deleted',
  description:
    'Circle members and Circle resources reference their target by id without a database foreign key (the same row can point at a user, an entity or a project). This check reports any row whose target no longer exists, so a stale reference is visible rather than silent.',
  severity: 'warning',
  icon: FileWarning,
  run: async () => {
    const { data } = await supabase.rpc('circle_integrity_report' as never);
    const rows = (data as unknown as any[] | null) ?? [];
    return {
      count: rows.length,
      samples: rows.slice(0, 5).map((r: any) => ({
        id: r.row_id,
        label: `${r.circle_name ?? r.circle_id?.slice(0, 8)} · ${r.kind} ${r.ref_type} ${String(r.ref_id).slice(0, 8)} missing`,
      })),
    };
  },
});

checks.push({
  key: 'identity_review_open',
  title: 'Unattributed records waiting for a decision',
  description:
    'Every clinic, doctor, lab or “performed by” reference that could not be matched to a real record — projects, appointments and procedures together. All of them are resolved in one pass on the Identity links screen: pick the real record, press Link, and the source row is updated.',
  severity: 'warning',
  icon: Users,
  run: async () => {
    const { data, count } = await supabase
      .from('identity_review_queue')
      .select('id, kind, source_table, source_label, field, raw_value', { count: 'exact' })
      .eq('status', 'open')
      .order('created_at', { ascending: true })
      .limit(10);
    return {
      count: count ?? 0,
      samples: (data ?? []).map((r: any) => ({
        id: r.id,
        label: `${r.source_table === 'procedure_records' ? 'Procedure' : r.source_table === 'appointments' ? 'Appointment' : 'Project'} · ${r.source_label ?? '—'} · typed “${r.raw_value ?? '—'}”`,
        to: '/admin/identity',
      })),
    };
  },
});

checks.push({
  key: 'assignments_zero_projects',
  title: 'People whose access grants zero projects',
  description:
    'These accounts are correctly linked to a real clinic, doctor, lab or company — but that record has no projects attached, so the person signs in to an empty application with nothing explaining why. A Circle does not fix this: a Circle grants tools and documents, never projects. Either attach projects to the record, or change what the person is linked to.',
  severity: 'warning',
  icon: UserMinus,
  run: async () => {
    const [{ data: assignments }, { data: patients }] = await Promise.all([
      supabase
        .from('user_assignments')
        .select('id, user_id, assignment_type, assignment_entity_id')
        .not('assignment_entity_id', 'is', null)
        .limit(500),
      supabase
        .from('patients')
        .select('clinic_id, doctor_id, lab_id, company_id')
        .is('archived_at', null)
        .limit(5000),
    ]);
    const rows = (assignments ?? []) as any[];
    if (rows.length === 0) return { count: 0, samples: [] };
    const [{ data: profiles }, { data: entities }] = await Promise.all([
      supabase.from('profiles').select('user_id, display_name, email').in('user_id', rows.map(r => r.user_id)).limit(500),
      supabase.from('settings_entities').select('id, entity_name').in('id', rows.map(r => r.assignment_entity_id)).limit(500),
    ]);
    const nameOf = new Map((profiles ?? []).map((p: any) => [p.user_id, p.display_name || p.email]));
    const entityOf = new Map((entities ?? []).map((e: any) => [e.id, e.entity_name]));
    const col: Record<string, string> = { clinic: 'clinic_id', doctor: 'doctor_id', lab: 'lab_id', company: 'company_id' };
    const offenders = rows.filter((r) => {
      const field = col[r.assignment_type];
      if (!field) return false;
      return !(patients ?? []).some((p: any) => p[field] === r.assignment_entity_id);
    });
    return {
      count: offenders.length,
      samples: offenders.slice(0, 10).map((r) => ({
        id: r.id,
        label: `${nameOf.get(r.user_id) ?? r.user_id.slice(0, 8)} · ${r.assignment_type} ${entityOf.get(r.assignment_entity_id) ?? '—'} · 0 projects`,
        to: '/organisations?tab=people',
      })),
    };
  },
});

type RowState = {
  loading: boolean;
  error?: string;
  result?: CheckResult;
};

export default function AdminDataQuality() {
  const { isAdmin, loading: roleLoading } = useRole();
  const [rows, setRows] = useState<Record<string, RowState>>({});
  const [runningAll, setRunningAll] = useState(false);
  const [lastRun, setLastRun] = useState<Date | null>(null);

  const runOne = useCallback(async (chk: Check) => {
    setRows((r) => ({ ...r, [chk.key]: { ...r[chk.key], loading: true } }));
    try {
      const result = await chk.run();
      setRows((r) => ({ ...r, [chk.key]: { loading: false, result } }));
    } catch (err: any) {
      setRows((r) => ({
        ...r,
        [chk.key]: { loading: false, error: err?.message ?? 'Check failed' },
      }));
    }
  }, []);

  const runAll = useCallback(async () => {
    setRunningAll(true);
    await Promise.all(checks.map(runOne));
    setLastRun(new Date());
    setRunningAll(false);
  }, [runOne]);

  useEffect(() => {
    if (isAdmin) runAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin]);

  const summary = useMemo(() => {
    let critical = 0;
    let warning = 0;
    let info = 0;
    let clean = 0;
    checks.forEach((c) => {
      const cnt = rows[c.key]?.result?.count ?? 0;
      if (cnt === 0) {
        clean += 1;
      } else if (c.severity === 'critical') critical += cnt;
      else if (c.severity === 'warning') warning += cnt;
      else info += cnt;
    });
    return { critical, warning, info, clean };
  }, [rows]);

  if (roleLoading) {
    return (
      <div className="container py-6 space-y-4">
        <Skeleton className="h-10 w-72" />
        <Skeleton className="h-40 w-full" />
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="container py-10">
        <EmptyState
          icon={ShieldAlert}
          title="Admins only"
          description="The Data Quality console is restricted to administrators."
        />
      </div>
    );
  }

  return (
    <div className="container py-6">
      <PageHeader
        breadcrumbs={[
          { label: 'Home', to: '/' },
          { label: 'Admin', to: '/admin/health' },
          { label: 'Data Quality' },
        ]}
        title="Data Quality"
        description="Scan the database for inconsistencies, orphaned records, and stuck items. Findings respect RLS — you see only what you can access."
        actions={
          <Button onClick={runAll} disabled={runningAll} size="sm">
            <RefreshCw className={`h-4 w-4 mr-2 ${runningAll ? 'animate-spin' : ''}`} />
            {runningAll ? 'Scanning…' : 'Re-scan'}
          </Button>
        }
      />

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-6">
        <SummaryTile label="Critical" value={summary.critical} tone="critical" />
        <SummaryTile label="Warnings" value={summary.warning} tone="warning" />
        <SummaryTile label="Info" value={summary.info} tone="info" />
        <SummaryTile label="Checks clean" value={summary.clean} tone="ok" />
      </div>

      {lastRun && (
        <p className="text-xs text-muted-foreground mb-3">
          Last scan: {formatProjectDate(lastRun.toISOString())} {lastRun.toTimeString().slice(0, 5)}
        </p>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {checks.map((chk) => {
          const state = rows[chk.key];
          const count = state?.result?.count ?? 0;
          const samples = state?.result?.samples ?? [];
          const Icon = chk.icon;
          const clean = !state?.loading && !state?.error && count === 0;
          return (
            <Card
              key={chk.key}
              className={`p-4 border ${clean ? 'border-success/30 bg-success' : severityStyles[chk.severity]}`}
            >
              <div className="flex items-start justify-between gap-3 mb-2">
                <div className="flex items-start gap-3 min-w-0">
                  <div className="shrink-0 mt-0.5">
                    {clean ? (
                      <CheckCircle2 className="h-5 w-5 text-success" />
                    ) : (
                      <Icon className="h-5 w-5 text-foreground/70" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-sm font-semibold">{chk.title}</h3>
                    <p className="text-xs text-muted-foreground mt-0.5">{chk.description}</p>
                  </div>
                </div>
                <Badge variant="outline" className={`shrink-0 text-xs ${clean ? 'bg-success/15 text-success border-success/30' : severityBadge[chk.severity]}`}>
                  {state?.loading ? '…' : clean ? 'clean' : `${count} ${chk.severity}`}
                </Badge>
              </div>

              {state?.loading && <Skeleton className="h-16 w-full mt-2" />}
              {state?.error && (
                <p className="text-xs text-destructive mt-2">{state.error}</p>
              )}
              {!state?.loading && !state?.error && count > 0 && (
                <ul className="mt-2 space-y-1 text-xs">
                  {samples.map((s) => (
                    <li key={s.id} className="truncate">
                      {s.to ? (
                        <Link to={s.to} className="text-primary hover:underline">
                          {s.label}
                        </Link>
                      ) : (
                        <span className="text-foreground/80">{s.label}</span>
                      )}
                    </li>
                  ))}
                  {count > samples.length && (
                    <li className="text-muted-foreground">+{count - samples.length} more…</li>
                  )}
                </ul>
              )}

              <div className="mt-3 flex justify-end">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => runOne(chk)}
                  disabled={state?.loading}
                >
                  <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${state?.loading ? 'animate-spin' : ''}`} />
                  Re-run
                </Button>
              </div>
            </Card>
          );
        })}
      </div>
      <MaintenanceTools />
    </div>
  );
}

function SummaryTile({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone: 'critical' | 'warning' | 'info' | 'ok';
}) {
  const toneClass = {
    critical: 'border-destructive/40 bg-destructive/5 text-destructive',
    warning: 'border-warning/30 bg-warning/15 text-warning',
    info: 'border-border bg-muted/30 text-foreground',
    ok: 'border-success/30 bg-success/15 text-success',
  }[tone];
  return (
    <Card className={`p-3 border ${toneClass}`}>
      <div className="text-2xl font-semibold leading-none">{value}</div>
      <div className="text-xs mt-1 opacity-80">{label}</div>
    </Card>
  );
}