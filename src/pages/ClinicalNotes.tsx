/**
 * ClinicalNotes — SOAP projection view (read-only, printable).
 *
 * E.2.3 fold: instead of capturing SOAP separately, project it from the four
 * canonical clinical surfaces:
 *   S — Subjective: medical/dental history (latest), patient complaints
 *   O — Objective : clinical_findings (tooth, severity, ICD)
 *   A — Assessment: treatment_plan_options (proposed / finalized)
 *   P — Plan      : procedure_records (planned / in_progress / completed)
 *
 * Encounters are grouped by visit_date (procedure_records.created_at::date by
 * default; if appointments exist on that day they title the section).
 * Legacy clinical_notes rows are still shown at the bottom as read-only for
 * audit; new SOAP capture is disabled.
 */
import BackButton from '@/components/BackButton';
import { useEffect, useMemo, useState } from 'react';
import { useParams, Link } from '@/lib/router-compat';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Printer, FileText } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { format, parseISO } from 'date-fns';
import { useFocusTarget } from '@/hooks/useFocusTarget';
import { ReadFailure } from '@/components/ui/read-failure';
import { firstReadError } from '@/lib/read-error';

interface Finding { id: string; created_at: string; tooth_numbers: string[] | null; severity: string | null; icd10_codes: string[] | null; finding_description: string | null; }
interface PlanOpt  { id: string; created_at: string; option_name: string; status: string; total_estimate: number | null; procedures: any; }
interface ProcRec  { id: string; created_at: string; procedure_name: string; procedure_code: string | null; tooth_numbers: string[] | null; status: string; fee: number | null; notes: string | null; completed_at: string | null; }
interface Note     { id: string; created_at: string; note_type: string | null; subjective: string | null; objective: string | null; assessment: string | null; plan_text: string | null; }

const dateKey = (iso: string) => iso.slice(0, 10);

export default function ClinicalNotes() {
  useFocusTarget('finding');
  const { patientId } = useParams();
  const [patientName, setPatientName] = useState('');
  const [history, setHistory] = useState<{ medical: any; dental: any } | null>(null);
  const [findings, setFindings] = useState<Finding[]>([]);
  const [plans, setPlans] = useState<PlanOpt[]>([]);
  const [procs, setProcs] = useState<ProcRec[]>([]);
  const [legacyNotes, setLegacyNotes] = useState<Note[]>([]);
  const [loading, setLoading] = useState(true);
  const [readError, setReadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!patientId) return;
    let cancelled = false;
    (async () => {
      setLoading(true);
      setReadError(null);
      const [pt, mh, dh, fnd, pln, prc, nts] = await Promise.all([
        supabase.from('patients').select('patient_name').eq('id', patientId).maybeSingle(),
        supabase.from('medical_history').select('*').eq('patient_id', patientId).maybeSingle(),
        supabase.from('dental_history').select('*').eq('patient_id', patientId).maybeSingle(),
        supabase.from('clinical_findings').select('id, created_at, tooth_numbers, severity, icd10_codes, finding_description').eq('patient_id', patientId).eq('is_deleted', false).order('created_at', { ascending: false }),
        supabase.from('treatment_plan_options').select('id, created_at, option_name, status, total_estimate, procedures').eq('patient_id', patientId).eq('is_deleted', false).order('created_at', { ascending: false }),
        supabase.from('procedure_records').select('id, created_at, procedure_name, procedure_code, tooth_numbers, status, fee, notes, completed_at').eq('patient_id', patientId).eq('is_deleted', false).order('created_at', { ascending: false }),
        supabase.from('clinical_notes').select('id, created_at, note_type, subjective, objective, assessment, plan_text').eq('patient_id', patientId).eq('is_deleted', false).order('created_at', { ascending: false }),
      ]);
      if (cancelled) return;
      // A refused or failed read must never compose into an empty SOAP view —
      // a clinician would read "nothing recorded" where records exist.
      const failure = firstReadError(pt, mh, dh, fnd, pln, prc, nts);
      if (failure) { setReadError(failure); setLoading(false); return; }
      setPatientName(pt.data?.patient_name || '');
      setHistory({ medical: mh.data, dental: dh.data });
      setFindings((fnd.data || []) as any);
      setPlans((pln.data || []) as any);
      setProcs((prc.data || []) as any);
      setLegacyNotes((nts.data || []) as any);
      setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [patientId, reloadKey]);

  // Group all four sources by yyyy-mm-dd into encounters.
  const encounters = useMemo(() => {
    const buckets: Record<string, { findings: Finding[]; plans: PlanOpt[]; procs: ProcRec[] }> = {};
    findings.forEach(f => { const k = dateKey(f.created_at); (buckets[k] ||= { findings: [], plans: [], procs: [] }).findings.push(f); });
    plans.forEach(p    => { const k = dateKey(p.created_at); (buckets[k] ||= { findings: [], plans: [], procs: [] }).plans.push(p); });
    procs.forEach(p    => { const k = dateKey(p.created_at); (buckets[k] ||= { findings: [], plans: [], procs: [] }).procs.push(p); });
    return Object.entries(buckets).sort(([a], [b]) => (a < b ? 1 : -1));
  }, [findings, plans, procs]);

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3 print:hidden">
        <BackButton fallback={`/patient/${patientId}`} />
        <div>
          <h1 className="text-xl font-bold">SOAP View</h1>
          <p className="text-sm text-muted-foreground">
            <Link to={`/patient/${patientId}`} className="hover:underline text-primary">{patientName}</Link>
            <span className="ml-2 text-[11px]">— brings together history, findings, plans and completed procedures. Add notes in those areas.</span>
          </p>
        </div>
        <div className="ml-auto">
          <Button size="sm" variant="outline" className="gap-1" onClick={() => window.print()}>
            <Printer className="w-3 h-3" /> Print
          </Button>
        </div>
      </div>

      {loading ? (
        <p className="text-xs text-muted-foreground animate-pulse">Composing SOAP view…</p>
      ) : readError ? (
        <ReadFailure what="this clinical record" detail={readError} onRetry={() => setReloadKey(k => k + 1)} />
      ) : (
        <div className="space-y-4">
          {/* Static S block (history) */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">S — Subjective (history)</CardTitle>
            </CardHeader>
            <CardContent className="text-xs space-y-2">
              {history?.medical ? (
                <div>
                  <span className="font-medium">Medical: </span>
                  <span className="text-muted-foreground">
                    {[history.medical.allergies, history.medical.current_medications, history.medical.chief_complaint].filter(Boolean).join(' · ') || '—'}
                  </span>
                </div>
              ) : <p className="text-muted-foreground">No medical history on file.</p>}
              {history?.dental ? (
                <div>
                  <span className="font-medium">Dental: </span>
                  <span className="text-muted-foreground">
                    {[history.dental.chief_complaint, history.dental.last_visit_reason, history.dental.oral_hygiene_habits].filter(Boolean).join(' · ') || '—'}
                  </span>
                </div>
              ) : <p className="text-muted-foreground">No dental history on file.</p>}
            </CardContent>
          </Card>

          {/* Encounters */}
          {encounters.length === 0 ? (
            <Card className="p-6 text-center">
              <p className="text-sm text-muted-foreground">No clinical activity recorded yet.</p>
            </Card>
          ) : encounters.map(([day, e]) => (
            <Card key={day}>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">{format(parseISO(day), 'dd/MM/yyyy')} — Encounter</CardTitle>
              </CardHeader>
              <CardContent className="text-xs space-y-3">
                <div>
                  <p className="font-medium mb-1">O — Objective</p>
                  {e.findings.length === 0 ? <p className="text-muted-foreground">No findings.</p> : (
                    <ul className="space-y-1">
                      {e.findings.map(f => (
                        <li key={f.id} data-focus-id={f.id} className="flex flex-wrap items-center gap-1.5">
                          {(f.tooth_numbers || []).map(t => <Badge key={t} variant="secondary" className="text-[9px]">🦷 {t}</Badge>)}
                          {f.severity && <Badge variant="outline" className="text-[9px]">{f.severity}</Badge>}
                          {(f.icd10_codes || []).map((c) => <Badge key={c} className="text-[9px] font-mono">{c}</Badge>)}
                          <span className="text-muted-foreground">{f.finding_description || '—'}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <div>
                  <p className="font-medium mb-1">A — Assessment (plans)</p>
                  {e.plans.length === 0 ? <p className="text-muted-foreground">No plan changes.</p> : (
                    <ul className="space-y-1">
                      {e.plans.map(pl => (
                        <li key={pl.id}>
                          <span className="font-medium">{pl.option_name}</span>
                          <Badge variant="outline" className="ml-1 text-[9px]">{pl.status}</Badge>
                          {pl.total_estimate ? <span className="ml-1 text-muted-foreground">${Number(pl.total_estimate).toLocaleString()}</span> : null}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <div>
                  <p className="font-medium mb-1">P — Plan / Procedures</p>
                  {e.procs.length === 0 ? <p className="text-muted-foreground">No procedures.</p> : (
                    <ul className="space-y-1">
                      {e.procs.map(p => (
                        <li key={p.id} className="flex flex-wrap items-center gap-1.5">
                          {p.procedure_code && <Badge variant="outline" className="text-[9px] font-mono">{p.procedure_code}</Badge>}
                          <span className="font-medium">{p.procedure_name}</span>
                          <Badge variant="secondary" className="text-[9px]">{p.status}</Badge>
                          {(p.tooth_numbers || []).map(t => <Badge key={t} variant="outline" className="text-[9px]">{t}</Badge>)}
                          {p.fee ? <span className="text-muted-foreground">${Number(p.fee).toLocaleString()}</span> : null}
                          {p.notes && <span className="text-muted-foreground">— {p.notes}</span>}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}

          {/* Legacy notes (read-only) */}
          {legacyNotes.length > 0 && (
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm flex items-center gap-1">
                  <FileText className="w-3.5 h-3.5" /> Legacy SOAP notes (read-only)
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-xs">
                {legacyNotes.map(n => (
                  <div key={n.id} className="border rounded p-2">
                    <p className="text-[10px] text-muted-foreground">{format(parseISO(n.created_at), 'dd/MM/yyyy HH:mm')} · {n.note_type || 'note'}</p>
                    {n.subjective && <p><span className="font-medium">S:</span> {n.subjective}</p>}
                    {n.objective  && <p><span className="font-medium">O:</span> {n.objective}</p>}
                    {n.assessment && <p><span className="font-medium">A:</span> {n.assessment}</p>}
                    {n.plan_text  && <p><span className="font-medium">P:</span> {n.plan_text}</p>}
                  </div>
                ))}
              </CardContent>
            </Card>
          )}
        </div>
      )}
    </div>
  );
}
