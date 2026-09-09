/**
 * ClinicalExecutionDashboard — read-only execution overview for a single patient.
 * - CareFlow stage timeline (status-coloured)
 * - Active production-job SLA gauge
 * - Aligner adherence (planned vs confirmed dates)
 * - Findings severity heatmap by tooth
 *
 * Data is derived from existing helpers (buildCareFlow) and direct selects on
 * tables already accessible via RLS — no new tables.
 */
import { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { buildCareFlow, type CareFlowSnapshot } from '@/lib/careflow-stages';
import { ReadFailure } from '@/components/ui/read-failure';
import { readErrorMessage, firstReadError } from '@/lib/read-error';

import {
  ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip as RTooltip,
  CartesianGrid, Cell,
} from 'recharts';
import { differenceInDays, format } from 'date-fns';
import { Tooltip, TooltipContent, TooltipTrigger, TooltipProvider } from '@/components/ui/tooltip';
import { Activity, CalendarClock, AlertTriangle, CheckCircle2 } from 'lucide-react';
import StageDetailDrawer from './StageDetailDrawer';
import type { Stage } from '@/lib/careflow-stages';

interface Props { patientId: string }

const STATUS_BG: Record<string, string> = {
  done: 'bg-success',
  current: 'bg-info',
  blocked: 'bg-destructive',
  pending: 'bg-muted-foreground/40',
};
const STATUS_RING: Record<string, string> = {
  done: 'ring-success/40',
  current: 'ring-info/50',
  blocked: 'ring-destructive/50',
  pending: 'ring-border',
};

// FDI numbering for upper / lower arches
const UPPER = ['18','17','16','15','14','13','12','11','21','22','23','24','25','26','27','28'];
const LOWER = ['48','47','46','45','44','43','42','41','31','32','33','34','35','36','37','38'];

const sevColour = (sev?: string | null) => {
  switch ((sev || '').toLowerCase()) {
    case 'high': return 'bg-destructive text-destructive-foreground';
    case 'medium': return 'bg-warning text-warning-foreground';
    case 'low': return 'bg-info text-info-foreground';
    default: return 'bg-muted text-muted-foreground';
  }
};

export default function ClinicalExecutionDashboard({ patientId }: Props) {
  const [flow, setFlow] = useState<CareFlowSnapshot | null>(null);
  const [job, setJob] = useState<any>(null);
  const [aligners, setAligners] = useState<any[]>([]);
  const [changes, setChanges] = useState<any[]>([]);
  const [findings, setFindings] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [readError, setReadError] = useState<string | null>(null);

  const [openStage, setOpenStage] = useState<Stage | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      const [flowSnap, jobRes, alignerRes, findingsRes] = await Promise.all([
        buildCareFlow(patientId),
        supabase
          .from('production_jobs')
          .select('id, current_stage, status, expected_ship_date, actual_ship_date, created_at, job_type')
          .eq('patient_id', patientId)
          .eq('is_deleted', false)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle(),
        supabase
          .from('aligner_treatments')
          .select('id, status, current_aligner_number, total_aligners, days_per_aligner, start_date, arch')
          .eq('patient_id', patientId)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle(),
        supabase
          .from('clinical_findings')
          .select('id, tooth_numbers, severity, finding_description, status')
          .eq('patient_id', patientId)
          .eq('is_deleted', false),
      ]);


      if (cancelled) return;
      // Clinical reads: a failure must be named, never rendered as "no
      // aligner schedule" or "no findings" — a wrong empty hides live care.
      const failure = firstReadError(jobRes, alignerRes, findingsRes);
      if (failure) { setReadError(failure); setLoading(false); return; }
      setReadError(null);
      setFlow(flowSnap);
      setJob(jobRes.data);
      const aligner = alignerRes.data;
      if (aligner) {
        const { data: changeRows, error: changeErr } = await supabase
          .from('aligner_changes')
          .select('aligner_number, due_date, confirmed_at')
          .eq('treatment_id', aligner.id)
          .order('aligner_number', { ascending: true })
          .limit(200);
        if (cancelled) return;
        if (changeErr) { setReadError(readErrorMessage(changeErr)); setLoading(false); return; }
        setAligners([aligner]);
        setChanges(changeRows || []);
      }
      setFindings(findingsRes.data || []);
      setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [patientId, refreshKey]);


  // Realtime — refresh on any change to relevant patient-scoped tables.
  useEffect(() => {
    const tables = ['case_requests', 'appointments', 'clinical_findings', 'patient_consents', 'invoices', 'production_jobs', 'treatment_plans', 'procedure_records', 'aligner_treatments', 'aligner_changes'];
    const ch = supabase.channel(`careflow-${patientId}`);
    tables.forEach((t) => {
      ch.on('postgres_changes', { event: '*', schema: 'public', table: t }, () => setRefreshKey((k) => k + 1));
    });
    ch.subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [patientId]);

  // Findings severity by tooth — pick highest severity per tooth
  const toothSeverity = useMemo(() => {
    const map = new Map<string, { sev: string; desc: string }>();
    const rank = (s: string) => ({ high: 3, medium: 2, low: 1 } as Record<string, number>)[s] || 0;
    for (const f of findings) {
      const teeth: string[] = Array.isArray(f.tooth_numbers) ? f.tooth_numbers : [];
      for (const t of teeth) {
        const cur = map.get(t);
        if (!cur || rank(f.severity || 'low') > rank(cur.sev)) {
          map.set(t, { sev: f.severity || 'low', desc: f.finding_description || '' });
        }
      }
    }
    return map;
  }, [findings]);

  // Aligner adherence chart
  const adherenceData = useMemo(() => {
    return changes.map((c) => {
      const due = new Date(c.due_date);
      const confirmed = c.confirmed_at ? new Date(c.confirmed_at) : null;
      const drift = confirmed ? differenceInDays(confirmed, due) : differenceInDays(new Date(), due);
      return {
        name: `#${c.aligner_number}`,
        drift,
        overdue: !confirmed && new Date() > due,
        confirmed: !!confirmed,
      };
    });
  }, [changes]);

  // Production-job SLA gauge (% of expected lead-time elapsed)
  const sla = useMemo(() => {
    if (!job || !job.expected_ship_date) return null;
    const start = new Date(job.created_at).getTime();
    const target = new Date(job.expected_ship_date).getTime();
    const now = Date.now();
    const total = Math.max(target - start, 1);
    const elapsed = Math.max(now - start, 0);
    const pct = Math.min(100, Math.round((elapsed / total) * 100));
    const daysLeft = Math.ceil((target - now) / 86_400_000);
    const tone = daysLeft < 0 ? 'destructive' : daysLeft <= 2 ? 'warning' : pct >= 75 ? 'info' : 'success';
    return { pct, daysLeft, tone, target: job.expected_ship_date, stage: job.current_stage };
  }, [job]);

  const aligner = aligners[0];
  const alignerPct = aligner && aligner.total_aligners > 0
    ? Math.round((aligner.current_aligner_number / aligner.total_aligners) * 100)
    : 0;

  if (loading) {
    return <p className="text-center py-10 text-sm text-muted-foreground">Loading execution snapshot…</p>;
  }

  if (readError) {
    return (
      <ReadFailure
        what="this project's clinical work"
        detail={readError}
        onRetry={() => setRefreshKey((k) => k + 1)}
      />
    );
  }

  return (
    <div className="space-y-6">

      {/* ===== Stage Timeline ===== */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base flex items-center gap-2">
            <Activity className="w-4 h-4 text-primary" /> Pathway
          </CardTitle>
        </CardHeader>
        <CardContent>
          <TooltipProvider delayDuration={150}>
            <div className="overflow-x-auto pb-2">
              <ol className="flex items-center gap-1 min-w-max">
                {flow?.stages.map((s, i) => (
                  <li key={s.id} className="flex items-center gap-1">
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <button
                          type="button"
                          onClick={() => setOpenStage(s)}
                          className={`flex flex-col items-center gap-1 px-2 py-1 rounded-md cursor-pointer transition hover:bg-muted/40 ring-1 ${STATUS_RING[s.status]}`}
                        >
                          <span className={`w-3 h-3 rounded-full ${STATUS_BG[s.status]}`} />
                          <span className="text-[10px] font-medium whitespace-nowrap">{s.label}</span>
                        </button>
                      </TooltipTrigger>
                      <TooltipContent>
                        <div className="text-xs space-y-0.5">
                          <p className="font-semibold capitalize">{s.label} — {s.status}</p>
                          {s.meta && <p className="text-muted-foreground">{s.meta}</p>}
                          {s.slaTarget && <p className="text-muted-foreground">SLA: {s.slaTarget}d</p>}
                        </div>
                      </TooltipContent>
                    </Tooltip>
                    {i < (flow?.stages.length || 0) - 1 && (
                      <span className="w-3 h-px bg-border" />
                    )}
                  </li>
                ))}
              </ol>
            </div>
          </TooltipProvider>
          <div className="flex items-center gap-3 text-[10px] text-muted-foreground mt-3 flex-wrap">
            <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-success" /> Done</span>
            <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-info" /> Current</span>
            <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-destructive" /> Blocked</span>
            <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-muted-foreground/40" /> Pending</span>
          </div>
        </CardContent>
      </Card>

      {/* ===== SLA gauge + Aligner ring ===== */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm flex items-center gap-2">
              <CalendarClock className="w-4 h-4 text-primary" /> Production SLA
            </CardTitle>
          </CardHeader>
          <CardContent>
            {sla ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-muted-foreground">Stage: <span className="font-medium text-foreground capitalize">{sla.stage || '—'}</span></span>
                  <Badge
                    variant="outline"
                    className={
                      sla.tone === 'destructive' ? 'border-destructive text-destructive' :
                      sla.tone === 'warning' ? 'border-warning text-warning-foreground bg-warning/10' :
                      sla.tone === 'info' ? 'border-info text-info' :
                      'border-success text-success'
                    }
                  >
                    {sla.daysLeft >= 0 ? `${sla.daysLeft}d left` : `${Math.abs(sla.daysLeft)}d overdue`}
                  </Badge>
                </div>
                <Progress value={sla.pct} className="h-2" />
                <p className="text-[10px] text-muted-foreground">
                  Target ship: {format(new Date(sla.target), 'dd MMM yyyy')}
                </p>
              </div>
            ) : (
              <p className="text-xs text-muted-foreground py-4 text-center">No active production job.</p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm flex items-center gap-2">
              <Activity className="w-4 h-4 text-primary" /> Aligner Progress
            </CardTitle>
          </CardHeader>
          <CardContent>
            {aligner ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-muted-foreground">Stage <span className="text-foreground font-semibold">{aligner.current_aligner_number}/{aligner.total_aligners}</span></span>
                  <Badge variant="outline" className="capitalize">{aligner.status}</Badge>
                </div>
                <Progress value={alignerPct} className="h-2" />
                <p className="text-[10px] text-muted-foreground">
                  Started {format(new Date(aligner.start_date), 'dd MMM yyyy')} • {aligner.days_per_aligner}d/stage • Arch: {aligner.arch}
                </p>
              </div>
            ) : (
              <p className="text-xs text-muted-foreground py-4 text-center">No aligner treatment.</p>
            )}
          </CardContent>
        </Card>
      </div>

      {/* ===== Aligner adherence chart ===== */}
      {adherenceData.length > 0 && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">Aligner Adherence (drift in days)</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="h-48">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={adherenceData} margin={{ top: 5, right: 10, left: -10, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                  <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                  <YAxis tick={{ fontSize: 10 }} />
                  <RTooltip
                    contentStyle={{ fontSize: 12 }}
                    formatter={(v: any, _n, p: any) => {
                      const d = p?.payload?.drift ?? v;
                      const c = p?.payload?.confirmed;
                      return [`${d > 0 ? '+' : ''}${d}d ${c ? '(confirmed)' : '(open)'}`, 'Drift'];
                    }}
                  />
                  <Bar dataKey="drift">
                    {adherenceData.map((d, i) => (
                      <Cell
                        key={i}
                        className={
                          d.overdue ? 'fill-destructive' :
                          d.drift > 1 ? 'fill-warning' :
                          d.confirmed ? 'fill-success' : 'fill-muted-foreground/40'
                        }
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
            <div className="flex items-center gap-3 text-[10px] text-muted-foreground mt-2 flex-wrap">
              <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-sm bg-success" /> On time</span>
              <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-sm bg-warning" /> Late confirm</span>
              <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-sm bg-destructive" /> Overdue</span>
            </div>
          </CardContent>
        </Card>
      )}

      {/* ===== Findings tooth heatmap ===== */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-primary" /> Findings Heatmap
          </CardTitle>
        </CardHeader>
        <CardContent>
          {findings.length === 0 ? (
            <p className="text-xs text-muted-foreground py-2 flex items-center gap-2">
              <CheckCircle2 className="w-3.5 h-3.5 text-success" /> No clinical findings recorded.
            </p>
          ) : (
            <TooltipProvider delayDuration={120}>
              <div className="space-y-2">
                {[UPPER, LOWER].map((arch, ai) => (
                  <div key={ai} className="flex flex-wrap gap-1 justify-center">
                    {arch.map((t) => {
                      const meta = toothSeverity.get(t);
                      return (
                        <Tooltip key={t}>
                          <TooltipTrigger asChild>
                            <div
                              className={`w-7 h-7 rounded text-[10px] font-bold flex items-center justify-center border border-border/50 ${
                                meta ? sevColour(meta.sev) : 'bg-muted/30 text-muted-foreground'
                              }`}
                            >
                              {t}
                            </div>
                          </TooltipTrigger>
                          {meta && (
                            <TooltipContent>
                              <div className="text-xs">
                                <p className="font-semibold capitalize">Tooth {t} — {meta.sev}</p>
                                {meta.desc && <p className="text-muted-foreground max-w-xs">{meta.desc}</p>}
                              </div>
                            </TooltipContent>
                          )}
                        </Tooltip>
                      );
                    })}
                  </div>
                ))}
              </div>
              <div className="flex items-center gap-3 text-[10px] text-muted-foreground mt-3 justify-center flex-wrap">
                <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-sm bg-destructive" /> High</span>
                <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-sm bg-warning" /> Medium</span>
                <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-sm bg-info" /> Low</span>
              </div>
            </TooltipProvider>
          )}
        </CardContent>
      </Card>

      <StageDetailDrawer patientId={patientId} stage={openStage} onClose={() => setOpenStage(null)} />
    </div>
  );
}
