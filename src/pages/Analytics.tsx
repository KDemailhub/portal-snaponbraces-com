import PageHeader from '@/components/layout/PageHeader';
/**
 * /analytics — Holistic analytics dashboard.
 *
 * Single-shot RPC `analytics_summary(_range_days)` powers all five tabs:
 * Financial, Clinical, Production, Aligners, Operations. Charts are clickable
 * for drill-through, and every card has an ExportMenu over its dataset.
 */
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from '@/lib/router-compat';
import { supabase } from '@/integrations/supabase/client';
import Header from '@/components/Header';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { ExportMenu } from '@/components/ExportMenu';
import { ChartContainer } from '@/components/ui/chart';
import {
  ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid,
  LineChart, Line, PieChart, Pie, Cell, Legend,
} from 'recharts';
import {
  TrendingUp, AlertCircle, CheckCircle, Clock, Activity, Factory, Package,
  Calendar, RefreshCw, DollarSign, Users, Stethoscope, Wrench,
} from 'lucide-react';
import { toast } from 'sonner';
import { formatProjectDateTime } from '@/lib/format';

interface AnalyticsData {
  range_days: number;
  generated_at: string;
  financial: {
    revenue_total: number;
    balance_due_total: number;
    overdue_invoices: number;
    paid_invoices: number;
    expenses_total: number;
    revenue_by_day: { day: string; revenue: number }[];
    expenses_by_category: { category: string; total: number; n: number }[];
    top_clinics: { clinic: string; revenue: number; invoices: number }[];
  };
  clinical: {
    active_patients: number;
    findings_total: number;
    findings_by_severity: { severity: string; n: number }[];
    plan_approvals: number;
    consents_pending: number;
  };
  production: {
    jobs_active: number;
    jobs_overdue: number;
    jobs_completed: number;
    pipeline_by_stage: { stage: string; n: number }[];
    designer_workload: { designer: string; jobs: number }[];
  };
  aligners: {
    treatments_total: number;
    by_status: { status: string; n: number }[];
    overdue_stages: number;
    on_time_pct: number;
  };
  operations: {
    appointments_today: number;
    appointments_week: number;
    no_show_rate: number;
    dispatch_pending: number;
  };
}

const PIE_COLORS = ['hsl(var(--primary))', 'hsl(var(--chart-2))', 'hsl(var(--chart-3))', 'hsl(var(--chart-4))', 'hsl(var(--chart-5))', 'hsl(var(--muted-foreground))'];

function Kpi({ icon: Icon, label, value, hint, onClick, tone = 'default' }: {
  icon: React.ElementType; label: string; value: string | number; hint?: string;
  onClick?: () => void; tone?: 'default' | 'destructive' | 'success' | 'warning';
}) {
  const toneCls = tone === 'destructive' ? 'bg-destructive/10 text-destructive'
    : tone === 'success' ? 'bg-success/15 text-success'
    : tone === 'warning' ? 'bg-warning/15 text-warning'
    : 'bg-primary/10 text-primary';
  return (
    <Card className={onClick ? 'cursor-pointer hover:shadow-md transition-shadow' : ''} onClick={onClick}>
      <CardContent className="p-4 flex items-center gap-3">
        <div className={`w-10 h-10 rounded-lg flex items-center justify-center ${toneCls}`}>
          <Icon className="w-5 h-5" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-[10px] text-muted-foreground uppercase tracking-wider truncate">{label}</p>
          <p className="text-lg font-bold truncate">{value}</p>
          {hint && <p className="text-[10px] text-muted-foreground truncate">{hint}</p>}
        </div>
      </CardContent>
    </Card>
  );
}

export default function Analytics() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [range, setRange] = useState<number>(30);
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [loading, setLoading] = useState(true);
  const tab = searchParams.get('tab') ?? 'financial';

  const load = async () => {
    setLoading(true);
    const { data: d, error } = await supabase.rpc('analytics_summary', { _range_days: range });
    if (error) {
      toast.error('Failed to load analytics');
      setLoading(false);
      return;
    }
    setData(d as unknown as AnalyticsData);
    setLoading(false);
  };

  useEffect(() => { load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [range]);

  const setTab = (t: string) => {
    const sp = new URLSearchParams(searchParams);
    sp.set('tab', t);
    setSearchParams(sp, { replace: true });
  };

  const fmt = (n: number) => new Intl.NumberFormat().format(Math.round(n || 0));
  const money = (n: number) => `$${fmt(n)}`;

  return (
    <div className="min-h-screen bg-background">
      <Header title="Business Overview" />
      <main className="container mx-auto px-4 py-6 space-y-4">
        <PageHeader
          breadcrumbs={[{ label: 'Home', to: '/home' }, { label: 'Business Overview' }]}
          title="Business Overview"
          description={data ? `Last ${data.range_days} days · refreshed ${formatProjectDateTime(data.generated_at)}` : 'Loading…'}
          actions={
            <>
              <Select value={String(range)} onValueChange={(v) => setRange(Number(v))}>
                <SelectTrigger className="w-32 h-9 text-xs"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="7">Last 7 days</SelectItem>
                  <SelectItem value="30">Last 30 days</SelectItem>
                  <SelectItem value="90">Last 90 days</SelectItem>
                  <SelectItem value="365">Last 12 months</SelectItem>
                </SelectContent>
              </Select>
              <Button size="sm" variant="outline" onClick={load} disabled={loading} className="h-9">
                <RefreshCw className={`h-4 w-4 mr-1 ${loading ? 'animate-spin' : ''}`} /> Refresh
              </Button>
              <Button size="sm" variant="outline" asChild className="h-9">
                <a href="/analytics/vendors">Vendor performance →</a>
              </Button>
            </>
          }
        />

        <Tabs value={tab} onValueChange={setTab}>
          <div className="overflow-x-auto -mx-4 px-4 pb-1">
            <TabsList className="inline-flex w-auto sm:grid sm:grid-cols-5 sm:w-full sm:max-w-2xl">
              <TabsTrigger value="financial" aria-label="Financial" title="Financial" className="gap-1.5"><DollarSign className="w-3.5 h-3.5" /><span className="hidden min-[420px]:inline">Financial</span></TabsTrigger>
              <TabsTrigger value="clinical" aria-label="Clinical" title="Clinical" className="gap-1.5"><Stethoscope className="w-3.5 h-3.5" /><span className="hidden min-[420px]:inline">Clinical</span></TabsTrigger>
              <TabsTrigger value="production" aria-label="Production" title="Production" className="gap-1.5"><Factory className="w-3.5 h-3.5" /><span className="hidden min-[420px]:inline">Production</span></TabsTrigger>
              <TabsTrigger value="aligners" aria-label="Aligners" title="Aligners" className="gap-1.5"><Activity className="w-3.5 h-3.5" /><span className="hidden min-[420px]:inline">Aligners</span></TabsTrigger>
              <TabsTrigger value="operations" aria-label="Operations" title="Operations" className="gap-1.5"><Wrench className="w-3.5 h-3.5" /><span className="hidden min-[420px]:inline">Operations</span></TabsTrigger>
            </TabsList>
          </div>

          {/* ───── Financial ───── */}
          <TabsContent value="financial" className="space-y-4 mt-4">
            <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
              <Kpi icon={DollarSign} label="Billed" hint="Invoices, excl. estimates & drafts" value={money(data?.financial.revenue_total ?? 0)} tone="success" onClick={() => navigate('/billing')} />
              <Kpi icon={Clock} label="Outstanding" value={money(data?.financial.balance_due_total ?? 0)} tone="warning" onClick={() => navigate('/billing?status=sent')} />
              <Kpi icon={AlertCircle} label="Overdue" value={fmt(data?.financial.overdue_invoices ?? 0)} tone="destructive" onClick={() => navigate('/billing?status=overdue')} />
              <Kpi icon={CheckCircle} label="Paid Invoices" value={fmt(data?.financial.paid_invoices ?? 0)} tone="success" onClick={() => navigate('/billing?status=paid')} />
              <Kpi icon={TrendingUp} label="Expenses" value={money(data?.financial.expenses_total ?? 0)} onClick={() => navigate('/billing/expenses')} />
            </div>
            <div className="grid lg:grid-cols-2 gap-4">
              <Card>
                <CardHeader className="flex-row items-center justify-between pb-2">
                  <CardTitle className="text-sm">Revenue trend</CardTitle>
                  <ExportMenu title="Revenue by day" rows={data?.financial.revenue_by_day ?? []} columns={[
                    { key: 'day', label: 'Date' }, { key: 'revenue', label: 'Revenue' },
                  ]} />
                </CardHeader>
                <CardContent className="h-64">
                  <ChartContainer config={{ revenue: { label: 'Revenue', color: 'hsl(var(--primary))' } }}>
                    <ResponsiveContainer>
                      <LineChart data={data?.financial.revenue_by_day ?? []}>
                        <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                        <XAxis dataKey="day" tick={{ fontSize: 10 }} />
                        <YAxis tick={{ fontSize: 10 }} />
                        <Tooltip />
                        <Line type="monotone" dataKey="revenue" stroke="hsl(var(--primary))" strokeWidth={2} dot={false} />
                      </LineChart>
                    </ResponsiveContainer>
                  </ChartContainer>
                </CardContent>
              </Card>
              <Card>
                <CardHeader className="flex-row items-center justify-between pb-2">
                  <CardTitle className="text-sm">Expenses by category</CardTitle>
                  <ExportMenu title="Expenses by category" rows={data?.financial.expenses_by_category ?? []} columns={[
                    { key: 'category', label: 'Category' }, { key: 'total', label: 'Total' }, { key: 'n', label: 'Count' },
                  ]} />
                </CardHeader>
                <CardContent className="h-64">
                  <ResponsiveContainer>
                    <PieChart>
                      <Pie data={data?.financial.expenses_by_category ?? []} dataKey="total" nameKey="category" outerRadius={80}>
                        {(data?.financial.expenses_by_category ?? []).map((entry, i) => (
                          <Cell
                            key={i}
                            fill={PIE_COLORS[i % PIE_COLORS.length]}
                            className="cursor-pointer"
                            onClick={() => navigate(`/billing/expenses?category=${encodeURIComponent(entry.category)}`)}
                          />
                        ))}
                      </Pie>
                      <Tooltip />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                    </PieChart>
                  </ResponsiveContainer>
                </CardContent>
              </Card>
            </div>
            <Card>
              <CardHeader className="flex-row items-center justify-between pb-2">
                <CardTitle className="text-sm">Top clinics by revenue</CardTitle>
                <ExportMenu title="Top clinics" rows={data?.financial.top_clinics ?? []} columns={[
                  { key: 'clinic', label: 'Clinic' }, { key: 'revenue', label: 'Revenue' }, { key: 'invoices', label: 'Invoices' },
                ]} />
              </CardHeader>
              <CardContent className="h-64">
                <ResponsiveContainer>
                  <BarChart data={data?.financial.top_clinics ?? []} layout="vertical">
                    <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                    <XAxis type="number" tick={{ fontSize: 10 }} />
                    <YAxis dataKey="clinic" type="category" tick={{ fontSize: 10 }} width={120} />
                    <Tooltip />
                    <Bar dataKey="revenue" fill="hsl(var(--primary))" />
                  </BarChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
          </TabsContent>

          {/* ───── Clinical ───── */}
          <TabsContent value="clinical" className="space-y-4 mt-4">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <Kpi icon={Users} label="Active Patients" value={fmt(data?.clinical.active_patients ?? 0)} tone="success" />
              <Kpi icon={Stethoscope} label="Findings" value={fmt(data?.clinical.findings_total ?? 0)} />
              <Kpi icon={CheckCircle} label="Plans Approved" hint="Published or completed" value={fmt(data?.clinical.plan_approvals ?? 0)} tone="success" />
              <Kpi icon={AlertCircle} label="Consents Pending" value={fmt(data?.clinical.consents_pending ?? 0)} tone="warning" onClick={() => navigate('/consent-forms')} />
            </div>
            <Card>
              <CardHeader className="flex-row items-center justify-between pb-2">
                <CardTitle className="text-sm">Findings by severity</CardTitle>
                <ExportMenu title="Findings by severity" rows={data?.clinical.findings_by_severity ?? []} columns={[
                  { key: 'severity', label: 'Severity' }, { key: 'n', label: 'Count' },
                ]} />
              </CardHeader>
              <CardContent className="h-64">
                <ResponsiveContainer>
                  <BarChart data={data?.clinical.findings_by_severity ?? []}>
                    <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                    <XAxis dataKey="severity" tick={{ fontSize: 10 }} />
                    <YAxis tick={{ fontSize: 10 }} />
                    <Tooltip />
                    <Bar dataKey="n" fill="hsl(var(--primary))" />
                  </BarChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
          </TabsContent>

          {/* ───── Production ───── */}
          <TabsContent value="production" className="space-y-4 mt-4">
            <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
              <Kpi icon={Factory} label="Active Jobs" value={fmt(data?.production.jobs_active ?? 0)} onClick={() => navigate('/production')} />
              <Kpi icon={AlertCircle} label="Overdue" value={fmt(data?.production.jobs_overdue ?? 0)} tone="destructive" onClick={() => navigate('/production?status=overdue')} />
              <Kpi icon={CheckCircle} label="Completed" value={fmt(data?.production.jobs_completed ?? 0)} tone="success" />
            </div>
            <div className="grid lg:grid-cols-2 gap-4">
              <Card>
                <CardHeader className="flex-row items-center justify-between pb-2">
                  <CardTitle className="text-sm">Pipeline by stage</CardTitle>
                  <ExportMenu title="Pipeline by stage" rows={data?.production.pipeline_by_stage ?? []} columns={[
                    { key: 'stage', label: 'Stage' }, { key: 'n', label: 'Jobs' },
                  ]} />
                </CardHeader>
                <CardContent className="h-64">
                  <ResponsiveContainer>
                    <BarChart data={data?.production.pipeline_by_stage ?? []}>
                      <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                      <XAxis dataKey="stage" tick={{ fontSize: 9 }} angle={-25} textAnchor="end" height={60} />
                      <YAxis tick={{ fontSize: 10 }} />
                      <Tooltip />
                      <Bar
                        dataKey="n"
                        fill="hsl(var(--primary))"
                        className="cursor-pointer"
                        onClick={(d: any) => navigate(`/production?stage=${encodeURIComponent(d?.stage ?? '')}`)}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </CardContent>
              </Card>
              <Card>
                <CardHeader className="flex-row items-center justify-between pb-2">
                  <CardTitle className="text-sm">Designer workload</CardTitle>
                  <ExportMenu title="Designer workload" rows={data?.production.designer_workload ?? []} columns={[
                    { key: 'designer', label: 'Designer' }, { key: 'jobs', label: 'Active Jobs' },
                  ]} />
                </CardHeader>
                <CardContent className="h-64">
                  <ResponsiveContainer>
                    <BarChart data={data?.production.designer_workload ?? []} layout="vertical">
                      <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
                      <XAxis type="number" tick={{ fontSize: 10 }} />
                      <YAxis dataKey="designer" type="category" tick={{ fontSize: 10 }} width={110} />
                      <Tooltip />
                      <Bar dataKey="jobs" fill="hsl(var(--chart-3))" />
                    </BarChart>
                  </ResponsiveContainer>
                </CardContent>
              </Card>
            </div>
          </TabsContent>

          {/* ───── Aligners ───── */}
          <TabsContent value="aligners" className="space-y-4 mt-4">
            <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
              <Kpi icon={Activity} label="Treatments" value={fmt(data?.aligners.treatments_total ?? 0)} />
              <Kpi icon={AlertCircle} label="Overdue Stages" value={fmt(data?.aligners.overdue_stages ?? 0)} tone="destructive" />
              <Kpi icon={CheckCircle} label="On-time %" value={`${data?.aligners.on_time_pct ?? 0}%`} tone="success" />
            </div>
            <Card>
              <CardHeader className="flex-row items-center justify-between pb-2">
                <CardTitle className="text-sm">Treatments by status</CardTitle>
                <ExportMenu title="Aligner treatments by status" rows={data?.aligners.by_status ?? []} columns={[
                  { key: 'status', label: 'Status' }, { key: 'n', label: 'Count' },
                ]} />
              </CardHeader>
              <CardContent className="h-64">
                <ResponsiveContainer>
                  <PieChart>
                    <Pie data={data?.aligners.by_status ?? []} dataKey="n" nameKey="status" outerRadius={90} label>
                      {(data?.aligners.by_status ?? []).map((_, i) => (
                        <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                  </PieChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
          </TabsContent>

          {/* ───── Operations ───── */}
          <TabsContent value="operations" className="space-y-4 mt-4">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <Kpi icon={Calendar} label="Today's Appts" value={fmt(data?.operations.appointments_today ?? 0)} onClick={() => navigate('/appointments')} />
              <Kpi icon={Calendar} label="Next 7 days" value={fmt(data?.operations.appointments_week ?? 0)} onClick={() => navigate('/appointments')} />
              <Kpi icon={AlertCircle} label="No-show rate" value={`${data?.operations.no_show_rate ?? 0}%`} tone="warning" />
              <Kpi icon={Package} label="Dispatch Pending" value={fmt(data?.operations.dispatch_pending ?? 0)} onClick={() => navigate('/dispatch')} />
            </div>
            <Card>
              <CardContent className="p-6 text-center text-sm text-muted-foreground">
                <Badge variant="outline" className="mb-2">Tip</Badge>
                <p>All KPI cards drill through to the underlying list. Use the date range above to widen or narrow the window.</p>
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      </main>
    </div>
  );
}
