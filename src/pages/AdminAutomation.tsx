/**
 * AdminAutomation — Lifecycle event-bus observability + governance.
 *
 * Three tabs:
 *  - Rules: toggle/inspect event_reactions
 *  - Events: live tail of last 200 domain_events with filters
 *  - Dead-letter: failed/dead events with retry & resolve actions
 *
 * Admin-only (route is gated by requireAdmin).
 */
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from '@/lib/router-compat';
import { supabase } from '@/integrations/supabase/client';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { ArrowLeft, RefreshCw, Play, CheckCircle2, AlertCircle, Activity, Settings as SettingsIcon, Inbox, KeyRound } from 'lucide-react';
import { toast } from 'sonner';
import { formatDateTime } from '@/lib/utils';
import { runEventDispatcher } from '@/lib/event-dispatcher.functions';

interface Reaction {
  id: string;
  event_type: string;
  name: string;
  handler: string;
  is_active: boolean;
  is_critical: boolean;
  run_order: number;
  description: string | null;
}
interface DomainEvent {
  id: string;
  event_type: string;
  aggregate_type: string;
  aggregate_id: string;
  patient_id: string | null;
  status: string;
  attempts: number;
  occurred_at: string;
  processed_at: string | null;
  next_attempt_at: string | null;
  last_error: string | null;
}
interface ReactionRun {
  id: string;
  event_id: string;
  reaction_name: string;
  status: string;
  attempts: number;
  started_at: string | null;
  finished_at: string | null;
  error: string | null;
  result: any;
}
/** One row of public.notification_key_reconciliation(). */
interface KeyRow {
  event_type: string;
  canonical: string;
  has_template: boolean;
  template_enabled: boolean;
  rule_count: number;
  active_rule_count: number;
  emitted_count: number;
  verdict: string;
}

const VERDICT_TONE = (v: string) =>
  v === 'ok'
    ? 'bg-success/15 text-success'
    : v.startsWith('alias')
      ? 'bg-muted text-muted-foreground'
      : v.startsWith('emitted')
        ? 'bg-destructive/15 text-destructive'
        : 'bg-warning/15 text-warning';

const STATUS_TONE: Record<string, string> = {
  pending: 'bg-muted text-muted-foreground',
  processing: 'bg-info/15 text-info',
  processed: 'bg-success/15 text-success',
  failed: 'bg-warning/15 text-warning',
  dead: 'bg-destructive/15 text-destructive',
};

export default function AdminAutomation() {
  const navigate = useNavigate();
  const [tab, setTab] = useState('rules');
  const [reactions, setReactions] = useState<Reaction[]>([]);
  const [events, setEvents] = useState<DomainEvent[]>([]);
  const [dead, setDead] = useState<DomainEvent[]>([]);
  const [runs, setRuns] = useState<ReactionRun[]>([]);
  const [keys, setKeys] = useState<KeyRow[]>([]);
  const [filter, setFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'processed' | 'failed' | 'dead'>('all');
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);

  const load = async () => {
    setLoading(true);
    const [{ data: r }, { data: e }, { data: d }, { data: rr }, { data: kk }] = await Promise.all([
      supabase.from('event_reactions').select('*').order('event_type').order('run_order'),
      supabase.from('domain_events').select('*').order('occurred_at', { ascending: false }).limit(200),
      supabase.from('domain_events').select('*').in('status', ['failed', 'dead']).order('occurred_at', { ascending: false }).limit(50),
      supabase.from('event_reaction_runs').select('*').order('created_at', { ascending: false }).limit(100),
      supabase.rpc('notification_key_reconciliation' as never),
    ]);
    setReactions((r || []) as Reaction[]);
    setEvents((e || []) as DomainEvent[]);
    setDead((d || []) as DomainEvent[]);
    setRuns((rr || []) as ReactionRun[]);
    setKeys((kk || []) as unknown as KeyRow[]);
    setLoading(false);
  };

  useEffect(() => { load(); }, []);

  const toggleReaction = async (id: string, next: boolean) => {
    const { error } = await supabase.from('event_reactions').update({ is_active: next }).eq('id', id);
    if (error) { toast.error(error.message); return; }
    setReactions((rs) => rs.map((r) => (r.id === id ? { ...r, is_active: next } : r)));
    toast.success(next ? 'Reaction enabled' : 'Reaction disabled');
  };

  const retryEvent = async (id: string) => {
    const { error } = await supabase.rpc('retry_event' as never, { _event_id: id } as never);
    if (error) { toast.error(error.message); return; }
    toast.success('Event re-queued');
    await load();
  };

  const resolveEvent = async (id: string) => {
    const { error } = await supabase.rpc('resolve_event' as never, { _event_id: id } as never);
    if (error) { toast.error(error.message); return; }
    toast.success('Event marked resolved');
    await load();
  };

  const runDispatcherNow = async () => {
    setRunning(true);
    try {
      await runEventDispatcher();
      toast.success('Dispatcher triggered');
      setTimeout(load, 1500);
    } catch (e: any) {
      toast.error(e?.message || 'Failed to trigger');
    } finally {
      setRunning(false);
    }
  };

  const filteredEvents = useMemo(() => {
    return events.filter((ev) => {
      if (statusFilter !== 'all' && ev.status !== statusFilter) return false;
      if (!filter) return true;
      const q = filter.toLowerCase();
      return ev.event_type.toLowerCase().includes(q) || ev.aggregate_type.toLowerCase().includes(q) || (ev.patient_id || '').includes(q);
    });
  }, [events, filter, statusFilter]);

  const stats = useMemo(() => {
    const counts: Record<string, number> = { pending: 0, processed: 0, failed: 0, dead: 0 };
    for (const e of events) counts[e.status] = (counts[e.status] || 0) + 1;
    return counts;
  }, [events]);

  return (
    <div className="container mx-auto p-6 max-w-7xl">
      <div className="flex items-center justify-between mb-6 gap-3">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="sm" onClick={() => navigate('/settings')}>
            <ArrowLeft className="h-4 w-4 mr-2" /> Settings
          </Button>
          <div>
            <h1 className="text-2xl font-bold flex items-center gap-2">
              <Activity className="h-6 w-6" /> Automation
            </h1>
            <p className="text-sm text-muted-foreground">
              Event-driven cross-module reactions, observability and governance.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={load} disabled={loading}>
            <RefreshCw className={`h-4 w-4 mr-2 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </Button>
          <Button size="sm" onClick={runDispatcherNow} disabled={running}>
            <Play className={`h-4 w-4 mr-2 ${running ? 'animate-pulse' : ''}`} /> Run dispatcher now
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-6">
        {(['pending', 'processed', 'failed', 'dead'] as const).map((s) => (
          <Card key={s}>
            <CardContent className="p-4">
              <div className="text-xs uppercase text-muted-foreground tracking-wide">{s}</div>
              <div className="text-2xl font-bold mt-1">{stats[s] || 0}</div>
            </CardContent>
          </Card>
        ))}
      </div>

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="rules"><SettingsIcon className="h-4 w-4 mr-1" /> Rules ({reactions.length})</TabsTrigger>
          <TabsTrigger value="events"><Inbox className="h-4 w-4 mr-1" /> Events ({events.length})</TabsTrigger>
          <TabsTrigger value="runs"><Activity className="h-4 w-4 mr-1" /> Runs ({runs.length})</TabsTrigger>
          <TabsTrigger value="dead"><AlertCircle className="h-4 w-4 mr-1" /> Dead-letter ({dead.length})</TabsTrigger>
          <TabsTrigger value="keys"><KeyRound className="h-4 w-4 mr-1" /> Keys ({keys.length})</TabsTrigger>
        </TabsList>

        <TabsContent value="rules" className="mt-4">
          <Card>
            <CardHeader><CardTitle className="text-base">Reaction Rules</CardTitle></CardHeader>
            <CardContent className="space-y-2">
              {reactions.length === 0 && <div className="text-sm text-muted-foreground py-6 text-center">No reactions configured.</div>}
              {reactions.map((r) => (
                <div key={r.id} className="flex items-start justify-between gap-3 p-3 rounded border border-border/60 hover:border-border transition-colors">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <Badge variant="outline" className="font-mono text-[10px]">{r.event_type}</Badge>
                      <span className="font-medium text-sm">{r.name}</span>
                      <Badge variant="secondary" className="text-[10px]">{r.handler}</Badge>
                      {r.is_critical && <Badge className="text-[10px] bg-warning/15 text-warning hover:bg-warning">critical</Badge>}
                      <span className="text-[10px] text-muted-foreground">order {r.run_order}</span>
                    </div>
                    {r.description && <div className="text-xs text-muted-foreground mt-1">{r.description}</div>}
                  </div>
                  <Switch checked={r.is_active} onCheckedChange={(v) => toggleReaction(r.id, v)} />
                </div>
              ))}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="events" className="mt-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Recent events</CardTitle>
              <div className="flex gap-2 mt-2 flex-wrap">
                <Input placeholder="Filter by event_type / aggregate / patient_id" value={filter} onChange={(e) => setFilter(e.target.value)} className="max-w-sm" />
                <div className="flex gap-1">
                  {(['all', 'pending', 'processed', 'failed', 'dead'] as const).map((s) => (
                    <Button key={s} size="sm" variant={statusFilter === s ? 'default' : 'outline'} onClick={() => setStatusFilter(s)}>
                      {s}
                    </Button>
                  ))}
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-1">
              {filteredEvents.length === 0 && <div className="text-sm text-muted-foreground py-6 text-center">No events match.</div>}
              {filteredEvents.map((ev) => (
                <EventRow key={ev.id} ev={ev} onRetry={retryEvent} onResolve={resolveEvent} />
              ))}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="runs" className="mt-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Reaction runs</CardTitle>
              <p className="text-xs text-muted-foreground mt-1">
                Per-reaction outcomes for the last 100 attempts. Useful for diagnosing why a specific handler failed without scanning the whole event list.
              </p>
            </CardHeader>
            <CardContent className="space-y-1">
              {runs.length === 0 && <div className="text-sm text-muted-foreground py-6 text-center">No reaction runs recorded yet.</div>}
              {runs.map((run) => (
                <div key={run.id} className="rounded border border-border/60 p-2 text-xs">
                  <div className="flex items-center gap-2 flex-wrap">
                    <Badge className={`text-[10px] ${STATUS_TONE[run.status] || ''}`} variant="secondary">{run.status}</Badge>
                    <span className="font-mono">{run.reaction_name}</span>
                    {run.attempts > 0 && <Badge variant="outline" className="text-[10px]">×{run.attempts}</Badge>}
                    <span className="text-[10px] text-muted-foreground">event {run.event_id.slice(0, 8)}…</span>
                    <span className="ml-auto text-[10px] text-muted-foreground">
                      {run.finished_at ? formatDateTime(run.finished_at) : run.started_at ? `started ${formatDateTime(run.started_at)}` : '—'}
                    </span>
                  </div>
                  {run.error && <pre className="mt-1 p-2 rounded bg-muted/50 text-destructive whitespace-pre-wrap break-all">{run.error}</pre>}
                </div>
              ))}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="dead" className="mt-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2">
                <AlertCircle className="h-4 w-4 text-destructive" />
                Dead-letter queue
              </CardTitle>
              <p className="text-xs text-muted-foreground mt-1">Events that failed all retry attempts. Inspect, fix the root cause, then retry or resolve.</p>
            </CardHeader>
            <CardContent className="space-y-1">
              {dead.length === 0 && <div className="text-sm text-muted-foreground py-6 text-center flex items-center justify-center gap-2"><CheckCircle2 className="h-4 w-4 text-success" /> Queue is clean.</div>}
              {dead.map((ev) => (
                <EventRow key={ev.id} ev={ev} onRetry={retryEvent} onResolve={resolveEvent} expandedDefault />
              ))}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="keys" className="mt-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Notification key reconciliation</CardTitle>
              <p className="text-xs text-muted-foreground mt-1">
                Every notification key across templates, reaction rules, emitted events and the alias registry.
                Red means an event fires with nothing to say. Amber means a template or rule is waiting for an
                emitter. Grey rows are historic duplicates mapped to a canonical key.
              </p>
            </CardHeader>
            <CardContent className="space-y-1">
              {keys.length === 0 && (
                <div className="text-sm text-muted-foreground py-6 text-center">No keys returned.</div>
              )}
              {keys.map((k) => (
                <div key={k.event_type} className="flex items-center gap-2 flex-wrap rounded border border-border/60 p-2 text-xs">
                  <span className="font-mono">{k.event_type}</span>
                  <Badge className={`text-[10px] ${VERDICT_TONE(k.verdict)}`} variant="secondary">{k.verdict}</Badge>
                  <span className="text-[10px] text-muted-foreground">
                    template {k.has_template ? (k.template_enabled ? 'on' : 'disabled') : 'none'} · rules{' '}
                    {k.active_rule_count}/{k.rule_count} · emitted {k.emitted_count}
                  </span>
                </div>
              ))}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}

function EventRow({
  ev,
  onRetry,
  onResolve,
  expandedDefault,
}: {
  ev: DomainEvent;
  onRetry: (id: string) => void;
  onResolve: (id: string) => void;
  expandedDefault?: boolean;
}) {
  const [open, setOpen] = useState(!!expandedDefault);
  const canAct = ev.status === 'failed' || ev.status === 'dead';
  return (
    <div className="rounded border border-border/60 hover:border-border transition-colors">
      <button onClick={() => setOpen((o) => !o)} className="w-full flex items-center justify-between gap-2 p-2 text-left">
        <div className="flex items-center gap-2 flex-wrap min-w-0 flex-1">
          <Badge className={`text-[10px] ${STATUS_TONE[ev.status] || ''}`} variant="secondary">{ev.status}</Badge>
          <span className="font-mono text-xs">{ev.event_type}</span>
          <span className="text-[10px] text-muted-foreground">{ev.aggregate_type}</span>
          {ev.attempts > 0 && <Badge variant="outline" className="text-[10px]">×{ev.attempts}</Badge>}
        </div>
        <span className="text-[10px] text-muted-foreground whitespace-nowrap">{formatDateTime(ev.occurred_at)}</span>
      </button>
      {open && (
        <div className="px-2 pb-2 space-y-2 text-xs">
          <div className="grid grid-cols-2 gap-2">
            <div><span className="text-muted-foreground">Aggregate:</span> <span className="font-mono">{ev.aggregate_id.slice(0, 8)}…</span></div>
            <div><span className="text-muted-foreground">Patient:</span> {ev.patient_id ? <span className="font-mono">{ev.patient_id.slice(0, 8)}…</span> : '—'}</div>
            <div><span className="text-muted-foreground">Processed:</span> {ev.processed_at ? formatDateTime(ev.processed_at) : '—'}</div>
            <div><span className="text-muted-foreground">Next attempt:</span> {ev.next_attempt_at ? formatDateTime(ev.next_attempt_at) : '—'}</div>
          </div>
          {ev.last_error && (
            <pre className="p-2 rounded bg-muted/50 text-destructive whitespace-pre-wrap break-all">{ev.last_error}</pre>
          )}
          {canAct && (
            <div className="flex gap-2">
              <Button size="sm" variant="outline" onClick={() => onRetry(ev.id)}>
                <RefreshCw className="h-3 w-3 mr-1" /> Retry
              </Button>
              <Button size="sm" variant="ghost" onClick={() => onResolve(ev.id)}>
                <CheckCircle2 className="h-3 w-3 mr-1" /> Mark resolved
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
