import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { toast } from '@/hooks/use-toast';
import { format } from 'date-fns';

interface UsageRow {
  id: string;
  user_id: string | null;
  day: string;
  function_name: string;
  model: string;
  input_tokens: number;
  output_tokens: number;
  total_tokens: number;
  cost_cents: number;
  call_count: number;
}

interface CapRow {
  id: string;
  user_id: string | null;
  daily_token_cap: number;
  enabled: boolean;
  notes: string | null;
}

export default function AdminAIUsage() {
  useDocumentTitle('AI Usage & Caps');
  const [rows, setRows] = useState<UsageRow[]>([]);
  const [caps, setCaps] = useState<CapRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [days, setDays] = useState(7);
  const [globalCap, setGlobalCap] = useState<number>(50000);

  async function load() {
    setLoading(true);
    const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const [{ data: usage }, { data: capRows }] = await Promise.all([
      supabase.from('ai_usage').select('*').gte('day', since).order('day', { ascending: false }).limit(1000),
      supabase.from('ai_usage_caps').select('*').limit(200),
    ]);
    setRows((usage ?? []) as UsageRow[]);
    setCaps((capRows ?? []) as CapRow[]);
    const g = (capRows ?? []).find((c: CapRow) => c.user_id === null);
    if (g) setGlobalCap(g.daily_token_cap);
    setLoading(false);
  }

  useEffect(() => { load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [days]);

  async function saveGlobalCap() {
    const g = caps.find(c => c.user_id === null);
    if (!g) {
      const { error } = await supabase.from('ai_usage_caps').insert({ user_id: null, daily_token_cap: globalCap });
      if (error) return toast({ title: 'Save failed', description: error.message, variant: 'destructive' });
    } else {
      const { error } = await supabase.from('ai_usage_caps').update({ daily_token_cap: globalCap }).eq('id', g.id);
      if (error) return toast({ title: 'Save failed', description: error.message, variant: 'destructive' });
    }
    toast({ title: 'Cap updated', description: `Global daily cap set to ${globalCap.toLocaleString()} tokens.` });
    load();
  }

  // Aggregations
  const totalTokens = rows.reduce((s, r) => s + r.total_tokens, 0);
  const totalCost = rows.reduce((s, r) => s + Number(r.cost_cents), 0);
  const totalCalls = rows.reduce((s, r) => s + r.call_count, 0);

  const byDay = new Map<string, number>();
  rows.forEach(r => byDay.set(r.day, (byDay.get(r.day) ?? 0) + r.total_tokens));
  const dayChart = Array.from(byDay.entries()).sort(([a], [b]) => a.localeCompare(b));
  const maxDay = Math.max(1, ...dayChart.map(([, v]) => v));

  const byFn = new Map<string, { tokens: number; cost: number; calls: number }>();
  rows.forEach(r => {
    const cur = byFn.get(r.function_name) ?? { tokens: 0, cost: 0, calls: 0 };
    byFn.set(r.function_name, {
      tokens: cur.tokens + r.total_tokens,
      cost: cur.cost + Number(r.cost_cents),
      calls: cur.calls + r.call_count,
    });
  });
  const topFns = Array.from(byFn.entries()).sort(([, a], [, b]) => b.tokens - a.tokens).slice(0, 10);

  const byModel = new Map<string, number>();
  rows.forEach(r => byModel.set(r.model, (byModel.get(r.model) ?? 0) + r.total_tokens));
  const topModels = Array.from(byModel.entries()).sort(([, a], [, b]) => b - a);

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-4">
        <div>
          <h1 className="text-2xl font-semibold">AI Usage & Cost Caps</h1>
          <p className="text-sm text-muted-foreground">
            Per-user / per-day token consumption against Lovable AI. Cap blocks runaway spend.
          </p>
        </div>
        <div className="flex gap-2 items-end">
          <div>
            <Label htmlFor="days" className="text-xs">Range (days)</Label>
            <Input id="days" type="number" min={1} max={90} value={days} onChange={e => setDays(Number(e.target.value) || 7)} className="w-24" />
          </div>
          <Button variant="outline" onClick={load}>Refresh</Button>
        </div>
      </div>

      {/* Headline numbers */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <Card><CardContent className="pt-6">
          <div className="text-xs text-muted-foreground">Tokens (last {days}d)</div>
          <div className="text-2xl font-semibold">{loading ? <Skeleton className="h-7 w-24" /> : totalTokens.toLocaleString()}</div>
        </CardContent></Card>
        <Card><CardContent className="pt-6">
          <div className="text-xs text-muted-foreground">Est. cost (cents)</div>
          <div className="text-2xl font-semibold">{loading ? <Skeleton className="h-7 w-24" /> : `¢ ${totalCost.toFixed(2)}`}</div>
        </CardContent></Card>
        <Card><CardContent className="pt-6">
          <div className="text-xs text-muted-foreground">AI calls</div>
          <div className="text-2xl font-semibold">{loading ? <Skeleton className="h-7 w-24" /> : totalCalls.toLocaleString()}</div>
        </CardContent></Card>
        <Card><CardContent className="pt-6">
          <div className="text-xs text-muted-foreground">Active caps</div>
          <div className="text-2xl font-semibold">{loading ? <Skeleton className="h-7 w-24" /> : caps.filter(c => c.enabled).length}</div>
        </CardContent></Card>
      </div>

      {/* Global cap editor */}
      <Card>
        <CardHeader><CardTitle>Global daily cap</CardTitle></CardHeader>
        <CardContent className="flex items-end gap-4 flex-wrap">
          <div className="flex-1 min-w-[200px]">
            <Label htmlFor="cap" className="text-xs">Tokens per user per day</Label>
            <Input id="cap" type="number" min={0} value={globalCap} onChange={e => setGlobalCap(Number(e.target.value) || 0)} />
          </div>
          <Button onClick={saveGlobalCap}>Save cap</Button>
          <p className="text-xs text-muted-foreground basis-full">
            Hitting the cap returns HTTP 429 to the client. Set to 0 to effectively block all AI calls; clear the row in the database to remove the cap entirely.
          </p>
        </CardContent>
      </Card>

      {/* Per-day chart */}
      <Card>
        <CardHeader><CardTitle>Tokens per day</CardTitle></CardHeader>
        <CardContent>
          {loading ? <Skeleton className="h-32 w-full" /> : dayChart.length === 0 ? (
            <p className="text-sm text-muted-foreground">No AI usage in this range.</p>
          ) : (
            <div className="flex items-end gap-2 h-32">
              {dayChart.map(([day, val]) => (
                <div key={day} className="flex-1 flex flex-col items-center justify-end gap-1" title={`${day}: ${val.toLocaleString()} tokens`}>
                  <div className="w-full bg-primary/70 rounded-t" style={{ height: `${(val / maxDay) * 100}%`, minHeight: '2px' }} />
                  <div className="text-[10px] text-muted-foreground">{format(new Date(day), 'dd/MM')}</div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Top functions */}
      <Card>
        <CardHeader><CardTitle>Top 10 functions by tokens</CardTitle></CardHeader>
        <CardContent>
          {loading ? <Skeleton className="h-32 w-full" /> : (
            <div className="space-y-2">
              {topFns.map(([fn, agg]) => (
                <div key={fn} className="flex items-center justify-between text-sm border-b pb-1">
                  <span className="font-mono">{fn}</span>
                  <div className="flex gap-3 items-center">
                    <Badge variant="secondary">{agg.calls.toLocaleString()} calls</Badge>
                    <span className="tabular-nums">{agg.tokens.toLocaleString()} tok</span>
                    <span className="tabular-nums text-muted-foreground">¢ {agg.cost.toFixed(2)}</span>
                  </div>
                </div>
              ))}
              {topFns.length === 0 && <p className="text-sm text-muted-foreground">No data.</p>}
            </div>
          )}
        </CardContent>
      </Card>

      {/* By model */}
      <Card>
        <CardHeader><CardTitle>By model</CardTitle></CardHeader>
        <CardContent>
          {loading ? <Skeleton className="h-20 w-full" /> : (
            <div className="flex flex-wrap gap-2">
              {topModels.map(([model, v]) => (
                <Badge key={model} variant="outline" className="font-mono">
                  {model} — {v.toLocaleString()} tok
                </Badge>
              ))}
              {topModels.length === 0 && <p className="text-sm text-muted-foreground">No data.</p>}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}