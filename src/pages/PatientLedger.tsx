/**
 * PatientLedger — Patient × Module ledger landing.
 *
 * Replaces the old multi-board "Global Kanban" landing with a left-rail of
 * projects (patients) and a right pane that drills into the per-module Kanban
 * for the selected patient. Each module row shows a tick when entries exist
 * and a dash when none — giving a one-glance answer to "what does this case
 * have going on across modules?".
 *
 * The actual module Kanbans are not duplicated here; clicking a module deep
 * links to that module's page filtered by patient_id (so card-level transfer
 * popovers, history drawers, RBAC, etc. all keep working unchanged).
 *
 * The old board lives at /kanban/board.
 */
import { useEffect, useMemo, useState } from 'react';
import { EXCLUDE_ESTIMATES } from '@/lib/invoice-scope';
import { Link, useNavigate } from '@/lib/router-compat';
import { supabase } from '@/integrations/supabase/client';
import Header from '@/components/Header';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { ChevronRight, Search, ExternalLink, CheckCircle2, Minus } from 'lucide-react';
import { useUserScope } from '@/hooks/useUserScope';
import LedgerBoardToggle, { rememberKanbanView } from '@/components/kanban/LedgerBoardToggle';
import KanbanHelpPopover from '@/components/kanban/KanbanHelpPopover';
import { ReadFailure } from '@/components/ui/read-failure';
import { firstReadError, readErrorMessage } from '@/lib/read-error';

type ModuleKey =
  | 'findings' | 'plans' | 'execution' | 'aligners'
  | 'production' | 'dispatch' | 'invoices' | 'appointments';

interface ModuleSpec { key: ModuleKey; label: string; route: (id: string) => string; }
const MODULES: ModuleSpec[] = [
  { key: 'findings',     label: 'Findings',     route: (id) => `/patient/${id}#findings` },
  { key: 'plans',        label: 'Plans',        route: (id) => `/patient/${id}#plans` },
  { key: 'execution',    label: 'Execution',    route: (id) => `/patient/${id}#execution` },
  { key: 'aligners',     label: 'Aligners',     route: (id) => `/patient/${id}#aligners` },
  { key: 'production',   label: 'Production',   route: (id) => `/production?patientId=${id}` },
  { key: 'dispatch',     label: 'Dispatch',     route: (id) => `/dispatch?patientId=${id}` },
  { key: 'invoices',     label: 'Invoices',     route: (id) => `/billing?patientId=${id}` },
  { key: 'appointments', label: 'Appointments', route: (id) => `/appointments?patientId=${id}` },
];

interface PatientRow {
  id: string;
  patient_name: string;
  patient_id_label: string | null;
  doctor_name: string | null;
  clinic_name: string | null;
  lab_name: string | null;
  company_name: string | null;
  primary_user_id: string | null;
  secondary_user_id: string[] | null;
  user_id: string | null;
}

type CountMap = Record<string, Partial<Record<ModuleKey, number>>>;

export default function PatientLedger() {
  const navigate = useNavigate();
  const { canAccessPatient, loading: scopeLoading } = useUserScope();
  const [loading, setLoading] = useState(true);
  const [patients, setPatients] = useState<PatientRow[]>([]);
  const [counts, setCounts] = useState<CountMap>({});
  const [q, setQ] = useState('');
  const [openIds, setOpenIds] = useState<Set<string>>(new Set());
  const [readError, setReadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (scopeLoading) return;
    let cancelled = false;
    (async () => {
      setLoading(true);
      setReadError(null);
      const { data: pts, error: ptsError } = await supabase
        .from('patients')
        .select('id, patient_name, patient_id_label, doctor_name, clinic_name, lab_name, company_name, primary_user_id, secondary_user_id, user_id')
        .order('updated_at', { ascending: false })
        .limit(500);
      if (cancelled) return;
      // A failed project read must not render as "no projects match" — this page
      // is the money/clinical roll-up, where a wrong zero is the dangerous answer.
      if (ptsError) { setReadError(readErrorMessage(ptsError)); setLoading(false); return; }
      const visible = ((pts as any[]) || []).filter((p: any) => canAccessPatient(p)) as PatientRow[];
      setPatients(visible);

      const ids = visible.map(p => p.id);
      if (ids.length === 0) { setCounts({}); setLoading(false); return; }

      // Fire all module count queries in parallel. Each returns rows of patient_id only,
      // we tally on the client to avoid bespoke aggregation RPCs.
      const tally = (rows: { patient_id: string }[] | null | undefined, key: ModuleKey, into: CountMap) => {
        (rows || []).forEach(r => {
          if (!r.patient_id) return;
          if (!into[r.patient_id]) into[r.patient_id] = {};
          into[r.patient_id][key] = (into[r.patient_id][key] || 0) + 1;
        });
      };

      const [
        findings, plans, execs, aligners, jobs, dispatches, invoices, appts,
      ] = await Promise.all([
        supabase.from('clinical_findings').select('patient_id').in('patient_id', ids).eq('is_deleted', false),
        supabase.from('treatment_plan_options').select('patient_id').in('patient_id', ids).eq('is_deleted', false),
        supabase.from('procedure_records').select('patient_id').in('patient_id', ids).eq('is_deleted', false),
        supabase.from('aligner_treatments').select('patient_id').in('patient_id', ids),
        supabase.from('production_jobs').select('patient_id').in('patient_id', ids),
        supabase.from('shipments').select('patient_id').in('patient_id', ids),
        supabase.from('invoices').select('patient_id').or(EXCLUDE_ESTIMATES).in('patient_id', ids),
        supabase.from('appointments').select('patient_id').in('patient_id', ids),
      ]);

      const countFailure = firstReadError(findings, plans, execs, aligners, jobs, dispatches, invoices, appts);
      if (countFailure) { if (!cancelled) { setReadError(countFailure); setLoading(false); } return; }

      const next: CountMap = {};
      tally(findings.data as any, 'findings', next);
      tally(plans.data as any, 'plans', next);
      tally(execs.data as any, 'execution', next);
      tally(aligners.data as any, 'aligners', next);
      tally(jobs.data as any, 'production', next);
      tally(dispatches.data as any, 'dispatch', next);
      tally(invoices.data as any, 'invoices', next);
      tally(appts.data as any, 'appointments', next);
      if (!cancelled) { setCounts(next); setLoading(false); }
    })();
    return () => { cancelled = true; };
  }, [canAccessPatient, scopeLoading, reloadKey]);

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (!needle) return patients;
    return patients.filter(p =>
      [p.patient_name, p.patient_id_label, p.doctor_name, p.clinic_name].filter(Boolean).join(' ').toLowerCase().includes(needle)
    );
  }, [patients, q]);

  const toggle = (id: string) => {
    setOpenIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const totalForPatient = (id: string) => {
    const c = counts[id] || {};
    return Object.values(c).reduce((s, n) => s + (n || 0), 0);
  };

  return (
    <div className="min-h-screen bg-background">
      <Header title="Project Ledger" />
      <main className="container mx-auto px-4 py-4">
        <div className="flex items-center justify-between gap-2 mb-3 flex-wrap">
          <div>
            <h1 className="text-base font-semibold">Project Ledger</h1>
            <p className="text-[11px] text-muted-foreground">
              Each project (patient) ticks the modules it touches. Click a module to open its Kanban filtered to that project.
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <LedgerBoardToggle active="ledger" />
            <KanbanHelpPopover />
          </div>
        </div>

        <div className="relative mb-3">
          <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={q}
            onChange={e => setQ(e.target.value)}
            placeholder="Search projects by patient, doctor, or label…"
            className="h-8 text-xs pl-8 max-w-md"
          />
        </div>

        {loading ? (
          <p className="text-xs text-muted-foreground animate-pulse">Loading projects…</p>
        ) : readError ? (
          <ReadFailure what="the project ledger" detail={readError} onRetry={() => setReloadKey(k => k + 1)} />
        ) : filtered.length === 0 ? (
          <Card className="p-8 text-center">
            <p className="text-sm text-muted-foreground">No projects match.</p>
          </Card>
        ) : (
          <div className="space-y-1.5">
            {filtered.map(p => {
              const isOpen = openIds.has(p.id);
              const c = counts[p.id] || {};
              const total = totalForPatient(p.id);
              return (
                <Collapsible key={p.id} open={isOpen} onOpenChange={() => toggle(p.id)}>
                  <Card className="overflow-hidden">
                    <CollapsibleTrigger asChild>
                      <button className="w-full text-left px-3 py-2 hover:bg-muted/40 flex items-center gap-2">
                        <ChevronRight className={`w-3.5 h-3.5 transition-transform ${isOpen ? 'rotate-90' : ''}`} />
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-sm font-medium truncate">{p.patient_name}</span>
                            {p.patient_id_label && <Badge variant="outline" className="text-[9px] font-mono">{p.patient_id_label}</Badge>}
                            {p.doctor_name && <span className="text-[10px] text-muted-foreground">Dr. {p.doctor_name}</span>}
                            {p.clinic_name && <span className="text-[10px] text-muted-foreground">· {p.clinic_name}</span>}
                          </div>
                          <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                            {MODULES.map(m => {
                              const has = (c[m.key] || 0) > 0;
                              return (
                                <Badge
                                  key={m.key}
                                  variant={has ? 'default' : 'outline'}
                                  className={`text-[9px] gap-0.5 ${has ? '' : 'opacity-50'}`}
                                  title={has ? `${c[m.key]} ${m.label.toLowerCase()}` : `No ${m.label.toLowerCase()}`}
                                >
                                  {has ? <CheckCircle2 className="w-2.5 h-2.5" /> : <Minus className="w-2.5 h-2.5" />}
                                  {m.label}{has ? ` ${c[m.key]}` : ''}
                                </Badge>
                              );
                            })}
                          </div>
                        </div>
                        <Badge variant="secondary" className="text-[10px]">{total}</Badge>
                      </button>
                    </CollapsibleTrigger>
                    <CollapsibleContent>
                      <div className="border-t border-border/50 px-3 py-2 bg-muted/20 grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                        {MODULES.map(m => {
                          const has = (c[m.key] || 0) > 0;
                          return (
                            <Button
                              key={m.key}
                              variant={has ? 'secondary' : 'ghost'}
                              size="sm"
                              className="h-7 text-[10px] justify-between gap-1"
                              disabled={!has}
                              onClick={() => navigate(m.route(p.id))}
                            >
                              <span className="truncate">{m.label}{has ? ` (${c[m.key]})` : ''}</span>
                              <ExternalLink className="w-3 h-3 opacity-60" />
                            </Button>
                          );
                        })}
                      </div>
                    </CollapsibleContent>
                  </Card>
                </Collapsible>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
}
