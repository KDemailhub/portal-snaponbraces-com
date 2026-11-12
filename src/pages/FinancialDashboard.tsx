import { useState, useEffect, useMemo } from 'react';
import { EXCLUDE_ESTIMATES } from '@/lib/invoice-scope';
import { useNavigate } from '@/lib/router-compat';
import { formatDate } from '@/lib/utils';
import { formatBase as formatINR } from '@/lib/money';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { useEffectiveUser } from '@/hooks/useEffectiveUser';
import { useUserScope } from '@/hooks/useUserScope';
import { useRole } from '@/hooks/useRole';
import Header from '@/components/Header';
import BillingTabs from '@/components/billing/BillingTabs';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import { DollarSign, TrendingUp, TrendingDown, Clock, Users, AlertTriangle, ChevronRight, ChevronDown, ExternalLink } from 'lucide-react';
import RoleDashboardOverview from '@/components/dashboard/RoleDashboardOverview';

interface InvoiceSummary {
  id: string;
  invoice_number: string | null;
  patient_id: string | null;
  patient_name: string;
  amount_usd: number;          // local-currency total (legacy column name)
  amount_base: number | null;  // USD snapshot
  exchange_rate: number | null;
  balance_due: number | null;
  status: string;
  due_date: string | null;
  created_at: string;
  currency_local: string | null;
  client_details: any;
}

interface ExpenseSummary {
  id: string;
  description: string;
  amount: number;              // local-currency amount
  amount_base: number | null;  // USD snapshot
  currency: string | null;
  category: string;
  is_billable: boolean;
  created_at: string;
}

export default function FinancialDashboard() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const { effectiveUserId } = useEffectiveUser();
  const { canAccessPatient } = useUserScope();
  const { isAdmin, isAccounts } = useRole();
  const [invoices, setInvoices] = useState<InvoiceSummary[]>([]);
  const [expenses, setExpenses] = useState<ExpenseSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState('overview');
  const [expandedClient, setExpandedClient] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    const fetchData = async () => {
      const [{ data: invDataRaw }, { data: expDataRaw }] = await Promise.all([
        supabase.from('invoices').select('id, invoice_number, patient_id, patient_name, amount_usd, amount_base, balance_due, status, due_date, created_at, currency_local, exchange_rate, client_details, user_id, secondary_user_ids').eq('is_deleted', false).or(EXCLUDE_ESTIMATES).order('created_at', { ascending: false }),
        supabase.from('expenses').select('id, description, amount, amount_base, currency, base_currency, fx_rate, category, is_billable, created_at, user_id, patient_id').eq('is_deleted', false).order('created_at', { ascending: false }),
      ]);

      let invData: any[] = invDataRaw || [];
      let expData: any[] = expDataRaw || [];

      if (!isAdmin) {
        const scopeUid = effectiveUserId || user.id;
        const patientIds = [...new Set([
          ...invData.map((d: any) => d.patient_id).filter(Boolean),
          ...expData.map((d: any) => d.patient_id).filter(Boolean),
        ])];
        let accessiblePatientIds = new Set<string>();
        if (patientIds.length > 0) {
          const { data: patients } = await supabase.from('patients')
            .select('id, clinic_name, doctor_name, lab_name, company_name, user_id, primary_user_id, secondary_user_id')
            .in('id', patientIds);
          accessiblePatientIds = new Set((patients || []).filter(p => canAccessPatient(p)).map(p => p.id));
        }
        const ownsRow = (d: any) => {
          if (d.user_id === scopeUid) return true;
          const sec = Array.isArray(d.secondary_user_ids) ? d.secondary_user_ids : [];
          if (sec.includes(scopeUid)) return true;
          if (d.patient_id && accessiblePatientIds.has(d.patient_id)) return true;
          return false;
        };
        invData = invData.filter(ownsRow);
        expData = expData.filter(ownsRow);
      }

      setInvoices(invData as unknown as InvoiceSummary[]);
      setExpenses(expData as unknown as ExpenseSummary[]);
      setLoading(false);
    };
    fetchData();
  }, [user, effectiveUserId, isAdmin, canAccessPatient]);

  const now = new Date();

  // All rollups use frozen amount_base (USD). For balances, convert local balance_due to USD
  // using the new "1 USD = N local" rate convention: USD = local / rate.
  const toBaseBalance = (bal: number, rate: number | null | undefined) => {
    const r = rate ?? 1;
    if (!r || r === 1) return bal;
    return bal / r;
  };

  const totalRevenue = useMemo(() => invoices.filter(i => i.status !== 'draft').reduce((s, i) => s + (i.amount_base ?? i.amount_usd), 0), [invoices]);
  const totalReceivables = useMemo(() => invoices.filter(i => (i.balance_due || 0) > 0 && i.status !== 'draft').reduce((s, i) => s + toBaseBalance(i.balance_due || 0, i.exchange_rate), 0), [invoices]);
  const totalExpenses = useMemo(() => expenses.reduce((s, e) => s + (e.amount_base ?? e.amount), 0), [expenses]);
  const billableExpenses = useMemo(() => expenses.filter(e => e.is_billable).reduce((s, e) => s + (e.amount_base ?? e.amount), 0), [expenses]);
  const netProfit = totalRevenue - totalExpenses;

  // Aging buckets
  const agingBuckets = useMemo(() => {
    const buckets = { current: 0, days30: 0, days60: 0, days90: 0, over90: 0 };
    invoices.filter(i => (i.balance_due || 0) > 0 && i.due_date && i.status !== 'draft').forEach(inv => {
      const due = new Date(inv.due_date!);
      const days = Math.floor((now.getTime() - due.getTime()) / (1000 * 60 * 60 * 24));
      const bal = toBaseBalance(inv.balance_due || 0, inv.exchange_rate);
      if (days <= 0) buckets.current += bal;
      else if (days <= 30) buckets.days30 += bal;
      else if (days <= 60) buckets.days60 += bal;
      else if (days <= 90) buckets.days90 += bal;
      else buckets.over90 += bal;
    });
    return buckets;
  }, [invoices]);

  // Expense by category
  const expenseByCategory = useMemo(() => {
    const map: Record<string, number> = {};
    expenses.forEach(e => {
      map[e.category] = (map[e.category] || 0) + (e.amount_base ?? e.amount);
    });
    return Object.entries(map).sort((a, b) => b[1] - a[1]);
  }, [expenses]);

  // Monthly revenue (last 6 months)
  const monthlyRevenue = useMemo(() => {
    const months: Record<string, number> = {};
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      months[`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`] = 0;
    }
    invoices.filter(i => i.status !== 'draft').forEach(inv => {
      const d = new Date(inv.created_at);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      if (months[key] !== undefined) months[key] += (inv.amount_base ?? inv.amount_usd);
    });
    return Object.entries(months);
  }, [invoices]);

  // Client ledger — keep underlying invoices for drill-down
  const clientLedger = useMemo(() => {
    const map: Record<string, { name: string; invoiced: number; paid: number; balance: number; count: number; patientId: string | null; invoices: InvoiceSummary[] }> = {};
    invoices.filter(i => i.status !== 'draft').forEach(inv => {
      const name = (inv.client_details as any)?.name || inv.patient_name || 'Unknown';
      if (!map[name]) map[name] = { name, invoiced: 0, paid: 0, balance: 0, count: 0, patientId: inv.patient_id, invoices: [] };
      const baseAmt = inv.amount_base ?? inv.amount_usd;
      const baseBal = toBaseBalance(inv.balance_due || 0, inv.exchange_rate);
      map[name].invoiced += baseAmt;
      map[name].balance += baseBal;
      map[name].paid += baseAmt - baseBal;
      map[name].count++;
      map[name].invoices.push(inv);
      if (!map[name].patientId && inv.patient_id) map[name].patientId = inv.patient_id;
    });
    return Object.values(map).sort((a, b) => b.balance - a.balance);
  }, [invoices]);

  if (loading) {
    return <div className="min-h-screen bg-background"><Header title="Finance" /><BillingTabs /><div className="p-8 text-center text-muted-foreground animate-pulse">Loading financial data...</div></div>;
  }

  return (
    <div className="min-h-screen bg-background">
      <Header title="Finance Overview" />
      <BillingTabs />
      <main className="container mx-auto px-4 py-6 space-y-6">
        <RoleDashboardOverview />
        {/* Summary Cards */}
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
          <Card>
            <CardContent className="p-4">
              <div className="flex items-center gap-2 text-xs text-muted-foreground mb-1"><TrendingUp className="w-3.5 h-3.5" /> Total Revenue</div>
              <p className="text-xl font-bold">{formatINR(totalRevenue)}</p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4">
              <div className="flex items-center gap-2 text-xs text-muted-foreground mb-1"><Clock className="w-3.5 h-3.5" /> Receivables</div>
              <p className="text-xl font-bold text-warning">{formatINR(totalReceivables)}</p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4">
              <div className="flex items-center gap-2 text-xs text-muted-foreground mb-1"><TrendingDown className="w-3.5 h-3.5" /> Total Expenses</div>
              <p className="text-xl font-bold">{formatINR(totalExpenses)}</p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4">
              <div className="flex items-center gap-2 text-xs text-muted-foreground mb-1"><DollarSign className="w-3.5 h-3.5" /> Net Profit</div>
              <p className={`text-xl font-bold ${netProfit >= 0 ? 'text-success' : 'text-destructive'}`}>{formatINR(netProfit)}</p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4">
              <div className="flex items-center gap-2 text-xs text-muted-foreground mb-1"><Users className="w-3.5 h-3.5" /> Billable Expenses</div>
              <p className="text-xl font-bold">{formatINR(billableExpenses)}</p>
            </CardContent>
          </Card>
        </div>

        <Tabs value={tab} onValueChange={setTab}>
          <TabsList>
            <TabsTrigger value="overview">Overview</TabsTrigger>
            <TabsTrigger value="aging">Payment Aging</TabsTrigger>
            <TabsTrigger value="clients">Client Accounts</TabsTrigger>
            <TabsTrigger value="expenses">Expense Breakdown</TabsTrigger>
          </TabsList>

          <TabsContent value="overview" className="space-y-4 mt-4">
            <Card>
              <CardHeader><CardTitle className="text-base">Monthly Revenue (Last 6 Months)</CardTitle></CardHeader>
              <CardContent>
                <div className="space-y-2">
                  {monthlyRevenue.map(([month, amount]) => {
                    const maxRev = Math.max(...monthlyRevenue.map(([, a]) => a), 1);
                    return (
                      <div key={month} className="flex items-center gap-3">
                        <span className="text-xs text-muted-foreground w-16">{month}</span>
                        <div className="flex-1 bg-muted rounded-full h-5 relative overflow-hidden">
                          <div className="bg-primary h-full rounded-full transition-all" style={{ width: `${(amount / maxRev) * 100}%` }} />
                        </div>
                        <span className="text-xs font-medium w-24 text-right">{formatINR(amount)}</span>
                      </div>
                    );
                  })}
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="aging" className="space-y-4 mt-4">
            <Card>
              <CardHeader><CardTitle className="text-base flex items-center gap-2"><AlertTriangle className="w-4 h-4" /> Receivables Aging</CardTitle></CardHeader>
              <CardContent>
                <div className="grid grid-cols-5 gap-3">
                  {[
                    { label: 'Current', amount: agingBuckets.current, color: 'text-success' },
                    { label: '1-30 Days', amount: agingBuckets.days30, color: 'text-warning' },
                    { label: '31-60 Days', amount: agingBuckets.days60, color: 'text-warning' },
                    { label: '61-90 Days', amount: agingBuckets.days90, color: 'text-destructive' },
                    { label: '90+ Days', amount: agingBuckets.over90, color: 'text-destructive' },
                  ].map(b => (
                    <div key={b.label} className="text-center p-3 bg-muted/50 rounded-lg">
                      <p className="text-xs text-muted-foreground mb-1">{b.label}</p>
                      <p className={`text-lg font-bold ${b.color}`}>{formatINR(b.amount)}</p>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="clients" className="space-y-4 mt-4">
            <Card>
              <CardHeader><CardTitle className="text-base">Client Accounts</CardTitle></CardHeader>
              <CardContent>
                {clientLedger.length === 0 ? (
                  <p className="text-sm text-muted-foreground text-center py-6">No client data yet</p>
                ) : (
                  <div className="space-y-2">
                    <div className="grid grid-cols-5 text-xs font-medium text-muted-foreground pb-2 border-b">
                      <span>Client</span><span className="text-right">Invoiced</span><span className="text-right">Paid</span><span className="text-right">Balance</span><span className="text-right">Invoices</span>
                    </div>
                    {clientLedger.slice(0, 30).map(cl => {
                      const isOpen = expandedClient === cl.name;
                      return (
                        <div key={cl.name} className="border-b border-border/30">
                          <button
                            type="button"
                            onClick={() => setExpandedClient(isOpen ? null : cl.name)}
                            className="w-full grid grid-cols-[16px_1fr_auto_auto_auto_auto] gap-2 text-sm items-center py-1.5 text-left hover:bg-accent/40 rounded px-1"
                          >
                            {isOpen ? <ChevronDown className="w-3.5 h-3.5 text-muted-foreground" /> : <ChevronRight className="w-3.5 h-3.5 text-muted-foreground" />}
                            <span className="font-medium truncate pr-2">{cl.name}</span>
                            <span className="text-right text-xs w-20">{formatINR(cl.invoiced)}</span>
                            <span className="text-right text-xs text-success w-20">{formatINR(cl.paid)}</span>
                            <span className={`text-right text-xs font-medium w-20 ${cl.balance > 0 ? 'text-warning' : 'text-success'}`}>{formatINR(cl.balance)}</span>
                            <span className="text-right text-xs w-12">{cl.count}</span>
                          </button>
                          {isOpen && (
                            <div className="ml-6 mb-2 border-l pl-3 space-y-1">
                              {cl.invoices.map(inv => {
                                const baseAmt = inv.amount_base ?? inv.amount_usd;
                                const baseBal = toBaseBalance(inv.balance_due || 0, inv.exchange_rate);
                                return (
                                  <div key={inv.id} className="flex items-center justify-between gap-2 text-xs py-1 hover:bg-accent/30 rounded px-1.5 group">
                                    <button
                                      type="button"
                                      onClick={(e) => { e.stopPropagation(); navigate(`/billing/${inv.id}`); }}
                                      className="flex items-center gap-2 flex-1 min-w-0 text-left"
                                      title="Open invoice"
                                    >
                                      <ExternalLink className="w-3 h-3 text-muted-foreground shrink-0" />
                                      <span className="font-mono">{inv.invoice_number || inv.id.slice(0, 8)}</span>
                                      <Badge variant="outline" className="text-[9px] px-1 py-0 capitalize shrink-0">{String(inv.status ?? '').replace(/_/g, ' ')}</Badge>
                                      {inv.currency_local && inv.currency_local !== 'USD' && (
                                        <span className="text-muted-foreground shrink-0">{inv.currency_local}</span>
                                      )}
                                      <span className="text-muted-foreground truncate">{inv.due_date ? `Due ${formatDate(inv.due_date)}` : ''}</span>
                                    </button>
                                    <span className="text-right tabular-nums w-20">{formatINR(baseAmt)}</span>
                                    <span className={`text-right tabular-nums w-20 ${baseBal > 0 ? 'text-warning' : 'text-success'}`}>{formatINR(baseBal)}</span>
                                    {inv.patient_id && (
                                      <button
                                        type="button"
                                        onClick={(e) => { e.stopPropagation(); navigate(`/patient/${inv.patient_id}`); }}
                                        className="text-[10px] text-primary hover:underline shrink-0"
                                        title="Open project"
                                      >
                                        Project
                                      </button>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="expenses" className="space-y-4 mt-4">
            <Card>
              <CardHeader><CardTitle className="text-base">Expenses by Category</CardTitle></CardHeader>
              <CardContent>
                {expenseByCategory.length === 0 ? (
                  <p className="text-sm text-muted-foreground text-center py-6">No expenses recorded yet</p>
                ) : (
                  <div className="space-y-2">
                    {expenseByCategory.map(([cat, amount]) => {
                      const maxExp = Math.max(...expenseByCategory.map(([, a]) => a), 1);
                      return (
                        <div key={cat} className="flex items-center gap-3">
                          <Badge variant="outline" className="capitalize w-20 justify-center text-[10px]">{cat}</Badge>
                          <div className="flex-1 bg-muted rounded-full h-4 relative overflow-hidden">
                            <div className="bg-destructive/60 h-full rounded-full transition-all" style={{ width: `${(amount / maxExp) * 100}%` }} />
                          </div>
                          <span className="text-xs font-medium w-24 text-right">{formatINR(amount)}</span>
                        </div>
                      );
                    })}
                    <Separator className="my-3" />
                    <div className="flex justify-between text-sm font-bold">
                      <span>Total</span>
                      <span>{formatINR(totalExpenses)}</span>
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      </main>
    </div>
  );
}
