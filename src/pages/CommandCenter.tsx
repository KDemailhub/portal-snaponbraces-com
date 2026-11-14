/**
 * Fluidic Command Center (M3)
 * Role-projected workspace. Renders only the widgets that matter for the
 * current role + a Brain query box (Knowledge Engine) + open alerts feed.
 */
import { useEffect, useMemo, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { useRole } from '@/hooks/useRole';
import { useRouteAccess } from '@/hooks/useRouteAccess';
import { useViewProjection } from '@/hooks/useViewProjection';
import { PulseIndicator } from '@/components/agentic/PulseIndicator';
import { StatusGlow } from '@/components/agentic/StatusGlow';
import { CapacityHeatmap } from '@/components/agentic/CapacityHeatmap';
import { supabase } from '@/integrations/supabase/client';
import { useServerFn } from '@tanstack/react-start';
import { kbQuery } from '@/lib/kb-query.functions';
import { useQuery } from '@tanstack/react-query';
import { Loader2, Sparkles, BellRing, ArrowRight } from 'lucide-react';
import { Link, useNavigate } from '@/lib/router-compat';
import { isEnabled } from '@/lib/feature-flags';
import { formatProjectDateTime } from '@/lib/format';

export default function CommandCenter() {
  const navigate = useNavigate();
  const callKbQuery = useServerFn(kbQuery);
  const { role } = useRole();
  const { canOpen } = useRouteAccess();
  const projection = useViewProjection(role);
  const [enabled, setEnabled] = useState<boolean | null>(null);

  useEffect(() => {
    isEnabled('command_center').then(setEnabled);
  }, []);

  // Open alerts (role-scoped via RLS)
  const alerts = useQuery({
    queryKey: ['agent-alerts-open'],
    queryFn: async () => {
      const { data } = await supabase.from('agent_alerts')
        .select('id, alert_type, severity, summary, ref_table, ref_id, created_at')
        .eq('status', 'open').order('created_at', { ascending: false }).limit(10);
      return data ?? [];
    },
    staleTime: 30_000,
  });

  // Production capacity (admin/coordinator/production only)
  const capacity = useQuery({
    queryKey: ['agent-capacity'],
    enabled: role === 'admin' || role === 'production' || role === 'coordinator',
    queryFn: async () => {
      const { data } = await supabase.from('production_jobs')
        .select('assigned_designer, assigned_technician, status').eq('is_deleted', false).neq('status', 'completed').limit(500);
      const tally = new Map<string, number>();
      for (const j of data ?? []) {
        for (const k of [j.assigned_designer, j.assigned_technician]) {
          if (!k) continue;
          tally.set(String(k), (tally.get(String(k)) ?? 0) + 1);
        }
      }
      const ids = Array.from(tally.keys());
      const names = new Map<string, string>();
      if (ids.length) {
        const { data: profs } = await supabase
          .from('profiles')
          .select('user_id, display_name')
          .in('user_id', ids)
          .limit(200);
        for (const p of (profs ?? []) as any[]) {
          const n = p.full_name || p.display_name || p.email;
          if (n) names.set(p.user_id, n);
        }
      }
      return ids.map((id) => ({ label: names.get(id) ?? 'Unnamed staff member', count: tally.get(id) ?? 0, capacity: 8 }));
    },
    staleTime: 60_000,
  });

  // Brain query
  const [q, setQ] = useState('');
  const [answer, setAnswer] = useState<{ empty?: boolean; answer?: string; message?: string; citations?: any[] } | null>(null);
  const [asking, setAsking] = useState(false);

  async function ask() {
    if (!q.trim() || asking) return;
    setAsking(true);
    setAnswer(null);
    try {
      const data = await callKbQuery({ data: { question: q, use: 'reference_answer' } });
      setAnswer(data);
    } catch (error) {
      setAnswer({ empty: true, message: error instanceof Error ? error.message : 'Query failed' });
    }
    setAsking(false);
  }

  // Next-best-action — deterministic, no AI guessing
  const nba = useMemo(() => {
    const p = projection.data;
    if (!p) return null;
    // Only ever recommend a page this person can actually open.
    const candidates: Array<{ when: boolean; title: string; to: string }> = [
      { when: (p.open_alerts ?? 0) > 0, title: 'Review open alerts', to: '/notifications' },
      { when: (p.overdue_invoices ?? 0) > 0, title: `Chase ${p.overdue_invoices} overdue invoice(s)`, to: '/billing' },
      { when: (p.overdue_jobs ?? 0) > 0, title: `${p.overdue_jobs} production job(s) past their due date`, to: '/production?view=kanban' },
      { when: (p.upcoming_appointments_24h ?? 0) > 0, title: `${p.upcoming_appointments_24h} appointment(s) in next 24h`, to: '/appointments' },
      { when: (p.pending_findings ?? 0) > 0, title: 'Review pending clinical findings', to: '/clinical-notes' },
    ];
    const hit = candidates.find((c) => c.when && canOpen(c.to));
    if (hit) return { title: hit.title, to: hit.to };
    const fallbacks = [
      { title: 'All clear — open the work board', to: '/kanban' },
      { title: 'All clear — view your cases', to: '/submitted-cases' },
      { title: 'All clear — check your inbox', to: '/inbox' },
      { title: 'All clear — open notifications', to: '/notifications' },
    ];
    return fallbacks.find((f) => canOpen(f.to)) ?? null;
  }, [projection.data, canOpen]);

  if (enabled === false) {
    return (
      <div className="p-6">
        <Card>
          <CardHeader><CardTitle>Command Center is disabled</CardTitle></CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            An admin can enable it by toggling the <code>command_center</code> feature flag.
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="p-4 md:p-6 space-y-4">
      {/* NBA */}
      <StatusGlow level={projection.data?.open_alerts ? 'warning' : 'info'}>
        <Card>
          <CardHeader className="flex-row items-center justify-between gap-2 space-y-0">
            <div className="flex items-center gap-2">
              <PulseIndicator severity={projection.data?.open_alerts ? 'warning' : 'info'} />
              <CardTitle className="text-base">Next best action</CardTitle>
            </div>
            <Badge variant="secondary" className="capitalize">{role ?? 'guest'}</Badge>
          </CardHeader>
          <CardContent className="flex items-center justify-between gap-3">
            <p className="text-sm">{nba?.title ?? '—'}</p>
            {nba && <Button size="sm" onClick={() => navigate(nba.to)}>Go <ArrowRight className="ml-1 h-4 w-4" /></Button>}
          </CardContent>
        </Card>
      </StatusGlow>

      {/* Projection grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {projection.data?.pending_findings !== undefined && (
          <Stat title="Findings to review" value={projection.data.pending_findings} to="/clinical-notes" />
        )}
        {projection.data?.upcoming_appointments_24h !== undefined && (
          <Stat title="Appointments next 24h" value={projection.data.upcoming_appointments_24h} to="/appointments" />
        )}
        {projection.data?.pending_consents !== undefined && (
          <Stat title="Pending consents" value={projection.data.pending_consents} to="/consent-forms" />
        )}
        {projection.data?.active_jobs !== undefined && (
          <Stat title="Active production jobs" value={projection.data.active_jobs} to="/production?view=kanban" />
        )}
        {projection.data?.overdue_jobs !== undefined && (
          <Stat title="Overdue production" value={projection.data.overdue_jobs} to="/production?view=kanban"
                glow={projection.data.overdue_jobs > 0 ? 'warning' : 'none'} />
        )}
        {projection.data?.overdue_invoices !== undefined && (
          <Stat title="Overdue invoices" value={projection.data.overdue_invoices} to="/billing"
                glow={projection.data.overdue_invoices > 0 ? 'critical' : 'none'} />
        )}
      </div>

      {/* Capacity heatmap */}
      {capacity.data && capacity.data.length > 0 && (
        <Card>
          <CardHeader><CardTitle className="text-base">Production capacity</CardTitle></CardHeader>
          <CardContent><CapacityHeatmap data={capacity.data} /></CardContent>
        </Card>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Brain widget */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2"><Sparkles className="h-4 w-4" /> Ask the Knowledge Base</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex gap-2">
              <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ask a question about your saved documents…"
                     onKeyDown={(e) => e.key === 'Enter' && ask()} />
              <Button onClick={ask} disabled={asking || q.trim().length < 3}>
                {asking ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Ask'}
              </Button>
            </div>
            {answer?.empty && (
              <p className="text-sm text-muted-foreground">{answer.message ?? 'No matching content yet.'} <Link to="/admin/knowledge-base" className="underline">Add knowledge</Link></p>
            )}
            {answer && !answer.empty && (
              <div className="space-y-2">
                <p className="text-sm whitespace-pre-wrap">{answer.answer}</p>
                {answer.citations?.length ? (
                  <div className="text-xs text-muted-foreground">
                    Sources: {answer.citations.map((c: any) => `[${c.n}] ${c.title}`).join(' · ')}
                  </div>
                ) : null}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Alerts feed */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2"><BellRing className="h-4 w-4" /> Open alerts</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {(alerts.data ?? []).length === 0 && <p className="text-sm text-muted-foreground">No open alerts.</p>}
            {(alerts.data ?? []).map((a) => (
              <div key={a.id} className="flex items-start gap-2 border rounded-md p-2">
                <PulseIndicator severity={a.severity === 'critical' ? 'critical' : a.severity === 'warning' ? 'warning' : 'info'} />
                <div className="flex-1">
                  <p className="text-sm">{a.summary}</p>
                  <p className="text-xs text-muted-foreground">{String(a.alert_type ?? '').replace(/_/g, ' ')} · {formatProjectDateTime(a.created_at)}</p>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function Stat({ title, value, to, glow = 'none' as 'none' | 'info' | 'warning' | 'critical' }: { title: string; value: number; to: string; glow?: 'none' | 'info' | 'warning' | 'critical' }) {
  return (
    <StatusGlow level={glow}>
      <Link to={to}>
        <Card className="hover:bg-accent/30 transition-colors">
          <CardHeader className="pb-2"><CardTitle className="text-xs font-medium text-muted-foreground">{title}</CardTitle></CardHeader>
          <CardContent><div className="text-2xl font-semibold tabular-nums">{value}</div></CardContent>
        </Card>
      </Link>
    </StatusGlow>
  );
}
