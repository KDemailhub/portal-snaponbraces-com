/**
 * AlignerStartWidget — start aligner tracking for a patient.
 *
 * Upper and lower arches are managed as INDEPENDENT treatments. When the user
 * picks "Both arches", the form expands to two independent count + interval
 * pairs and creates two treatments in one save (each can have a different
 * total and days-per-aligner).
 */
import { useEffect, useMemo, useState } from 'react';
import { Loader2, CheckCircle2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Card, CardContent } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import AlignerProgressRing from '@/components/aligner/AlignerProgressRing';
import { createAlignerTreatment, listPlansForPatient, latestPlanForPatient } from '@/services/aligner';
import { FileText } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { useUserScope } from '@/hooks/useUserScope';
import { loadAssignableProfiles, type AssigneeOption } from '@/lib/assignee-options';
import type { WidgetProps } from '@/lib/intent-registry';

type ArchMode = 'upper' | 'lower' | 'both';
interface PatientLite { id: string; patient_name: string; patient_id_label: string | null }

export default function AlignerStartWidget({ entities = {}, onDone }: WidgetProps) {
  const e = entities as Record<string, unknown>;
  const { user } = useAuth();
  const { isAdmin } = useUserScope();

  const [patientQuery, setPatientQuery] = useState<string>(String(e.patient_name ?? ''));
  const [matches, setMatches] = useState<PatientLite[]>([]);
  const [patient, setPatient] = useState<PatientLite | null>(
    e.patient_id ? { id: String(e.patient_id), patient_name: String(e.patient_name ?? 'Patient'), patient_id_label: null } : null
  );

  const [archMode, setArchMode] = useState<ArchMode>((e.arch as ArchMode) ?? 'both');
  // Independent per-arch settings
  const [upperTotal, setUpperTotal] = useState<number>(Number(e.total_aligners) || 20);
  const [upperDays, setUpperDays] = useState<number>(Number(e.days_per_aligner) || 14);
  const [lowerTotal, setLowerTotal] = useState<number>(Number(e.total_aligners) || 20);
  const [lowerDays, setLowerDays] = useState<number>(Number(e.days_per_aligner) || 14);
  const [start, setStart] = useState<string>(String(e.start_date ?? new Date().toISOString().slice(0, 10)));
  const [saving, setSaving] = useState(false);

  // Team
  const [profiles, setProfiles] = useState<AssigneeOption[]>([]);
  const [primaryDoctor, setPrimaryDoctor] = useState<string>(user?.id ?? '');
  const [secondary, setSecondary] = useState<string[]>([]);
  const [designer, setDesigner] = useState<string>('');
  const [notifyPatient, setNotifyPatient] = useState(true);
  const [notifyDoctor, setNotifyDoctor] = useState(true);

  // Workbench plan link
  const [planId, setPlanId] = useState<string | null>(typeof e.plan_id === 'string' ? (e.plan_id as string) : null);
  const [planOptions, setPlanOptions] = useState<Array<{ id: string; plan_name: string; status: string | null }>>([]);

  useEffect(() => {
    loadAssignableProfiles(user?.id, isAdmin).then(setProfiles).catch(() => setProfiles([]));
  }, [user?.id, isAdmin]);

  // Load plan candidates whenever the patient changes; suggest latest if nothing pre-set
  useEffect(() => {
    if (!patient) { setPlanOptions([]); return; }
    listPlansForPatient(patient.id).then(async (opts) => {
      setPlanOptions(opts);
      if (!planId) {
        const latest = await latestPlanForPatient(patient.id).catch(() => null);
        if (latest) setPlanId(latest.id);
      }
    }).catch(() => setPlanOptions([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [patient?.id]);

  // Live patient lookup
  useEffect(() => {
    const q = patientQuery.trim();
    if (!q || patient) { setMatches([]); return; }
    const t = setTimeout(async () => {
      const { data } = await supabase.from('patients')
        .select('id, patient_name, patient_id_label')
        .ilike('patient_name', `%${q}%`)
        .is('archived_at', null)
        .limit(5);
      setMatches((data ?? []) as PatientLite[]);
    }, 200);
    return () => clearTimeout(t);
  }, [patientQuery, patient]);

  const projectedEnd = useMemo(() => {
    const compute = (t: number, d: number) => {
      const dt = new Date(start); dt.setDate(dt.getDate() + (t - 1) * d);
      return dt.toISOString().slice(0, 10);
    };
    if (archMode === 'upper') return compute(upperTotal, upperDays);
    if (archMode === 'lower') return compute(lowerTotal, lowerDays);
    const u = compute(upperTotal, upperDays); const l = compute(lowerTotal, lowerDays);
    return u > l ? u : l;
  }, [archMode, start, upperTotal, upperDays, lowerTotal, lowerDays]);

  const profileLabel = (id: string) => {
    const p = profiles.find((x) => x.user_id === id);
    return p?.display_name || p?.email || id.slice(0, 8);
  };

  const onSave = async () => {
    if (!patient) { toast.error('Pick a patient first'); return; }
    const archesToCreate: Array<{ arch: 'upper' | 'lower'; total: number; days: number }> = [];
    if (archMode === 'upper' || archMode === 'both') archesToCreate.push({ arch: 'upper', total: upperTotal, days: upperDays });
    if (archMode === 'lower' || archMode === 'both') archesToCreate.push({ arch: 'lower', total: lowerTotal, days: lowerDays });
    for (const a of archesToCreate) {
      if (a.total < 1 || a.days < 1) { toast.error(`Invalid ${a.arch} arch settings`); return; }
    }
    setSaving(true);
    const created: string[] = [];
    const failed: Array<{ arch: string; msg: string }> = [];
    try {
      for (const a of archesToCreate) {
        try {
          await createAlignerTreatment({
            patient_id: patient.id,
            plan_id: planId,
            arch: a.arch,
            total_aligners: a.total,
            days_per_aligner: a.days,
            start_date: start,
            source: e.__voice ? 'voice' : 'manual',
            primary_doctor_id: primaryDoctor || null,
            secondary_user_ids: secondary,
            assigned_designer_id: designer || null,
            notify_patient: notifyPatient,
            notify_doctor: notifyDoctor,
          });
          created.push(`${a.arch}: ${a.total} × ${a.days}d`);
        } catch (err) {
          failed.push({ arch: a.arch, msg: err instanceof Error ? err.message : 'Failed' });
        }
      }
      if (created.length > 0) {
        toast.success(`Aligner treatment started for ${patient.patient_name}`, {
          description: created.join(' · '),
        });
      }
      for (const f of failed) {
        toast.error(`${f.arch} arch not started`, { description: f.msg });
      }
      if (failed.length === 0) onDone?.();
      else if (created.length > 0) onDone?.(); // partial success still closes; user reads error toasts
    } finally {
      setSaving(false);
    }
  };

  const ArchPanel = ({ label, total, days, setTotal, setDays }: {
    label: string; total: number; days: number;
    setTotal: (n: number) => void; setDays: (n: number) => void;
  }) => (
    <div className="rounded-md border p-3 space-y-2 bg-muted/20">
      <div className="flex items-center justify-between">
        <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">{label}</p>
        <AlignerProgressRing current={1} total={total} label={label.toLowerCase()} tone="primary" />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div>
          <Label className="text-xs">Total aligners</Label>
          <Input type="number" min={1} max={200} value={total} onChange={(ev) => setTotal(Number(ev.target.value) || 0)} />
        </div>
        <div>
          <Label className="text-xs">Days per aligner</Label>
          <Input type="number" min={1} max={90} value={days} onChange={(ev) => setDays(Number(ev.target.value) || 0)} />
        </div>
      </div>
    </div>
  );

  return (
    <div className="space-y-4">
      <div>
        <Label className="text-xs">Patient</Label>
        {patient ? (
          <div className="flex items-center justify-between rounded-md border px-3 py-2 bg-muted/30">
            <span className="text-sm font-medium">{patient.patient_name}</span>
            <Button variant="ghost" size="sm" onClick={() => { setPatient(null); setPatientQuery(''); }}>Change</Button>
          </div>
        ) : (
          <>
            <Input value={patientQuery} onChange={(ev) => setPatientQuery(ev.target.value)} placeholder="Type patient name…" />
            {matches.length > 0 && (
              <div className="mt-1 rounded-md border bg-popover divide-y max-h-40 overflow-auto">
                {matches.map((m) => (
                  <button key={m.id} className="w-full text-left px-3 py-2 hover:bg-accent text-sm"
                    onClick={() => { setPatient(m); setMatches([]); }}>
                    {m.patient_name} {m.patient_id_label && <span className="text-xs text-muted-foreground">· {m.patient_id_label}</span>}
                  </button>
                ))}
              </div>
            )}
          </>
        )}
      </div>

      <Card><CardContent className="p-4 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <Label className="text-xs">Arch(es) to track</Label>
            <Select value={archMode} onValueChange={(v) => setArchMode(v as ArchMode)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="upper">Upper only</SelectItem>
                <SelectItem value="lower">Lower only</SelectItem>
                <SelectItem value="both">Both (independent)</SelectItem>
              </SelectContent>
            </Select>
            <p className="text-[11px] text-muted-foreground mt-1">
              Both arches are tracked as separate treatments — each can have its own count and interval.
            </p>
          </div>
          <div>
            <Label className="text-xs">Start date (both arches)</Label>
            <Input type="date" value={start} onChange={(ev) => setStart(ev.target.value)} />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {(archMode === 'upper' || archMode === 'both') && (
            <ArchPanel label="Upper arch" total={upperTotal} days={upperDays}
              setTotal={setUpperTotal} setDays={setUpperDays} />
          )}
          {(archMode === 'lower' || archMode === 'both') && (
            <ArchPanel label="Lower arch" total={lowerTotal} days={lowerDays}
              setTotal={setLowerTotal} setDays={setLowerDays} />
          )}
        </div>
      </CardContent></Card>

      {/* Workbench plan link */}
      <Card><CardContent className="p-4 space-y-2">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Workbench plan</p>
            <p className="text-[11px] text-muted-foreground">
              Link this aligner series to a treatment plan so feasibility, notes, and refinements stay in one story.
            </p>
          </div>
          <FileText className="h-4 w-4 text-muted-foreground" />
        </div>
        <Select value={planId ?? 'none'} onValueChange={(v) => setPlanId(v === 'none' ? null : v)} disabled={!patient}>
          <SelectTrigger><SelectValue placeholder={patient ? 'Select a plan…' : 'Pick a patient first'} /></SelectTrigger>
          <SelectContent>
            <SelectItem value="none">— Not linked to any plan —</SelectItem>
            {planOptions.map((p) => (
              <SelectItem key={p.id} value={p.id}>
                {p.plan_name}{p.status ? ` · ${p.status}` : ''}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {patient && planOptions.length === 0 && (
          <p className="text-[11px] text-muted-foreground">No treatment plans found for this patient yet.</p>
        )}
      </CardContent></Card>


      <Card><CardContent className="p-4 space-y-3">
        <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Team & notifications</p>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div>
            <Label className="text-xs">Primary doctor</Label>
            <Select value={primaryDoctor || 'none'} onValueChange={(v) => setPrimaryDoctor(v === 'none' ? '' : v)}>
              <SelectTrigger><SelectValue placeholder="Select doctor" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="none">— None —</SelectItem>
                {profiles.map((p) => (
                  <SelectItem key={p.user_id} value={p.user_id}>
                    {p.display_name || p.email || p.user_id.slice(0, 8)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label className="text-xs">Designer (optional)</Label>
            <Select value={designer || 'none'} onValueChange={(v) => setDesigner(v === 'none' ? '' : v)}>
              <SelectTrigger><SelectValue placeholder="None" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="none">None</SelectItem>
                {profiles.map((p) => (
                  <SelectItem key={p.user_id} value={p.user_id}>
                    {p.display_name || p.email || p.user_id.slice(0, 8)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label className="text-xs">Add to secondary team</Label>
            <Select value="" onValueChange={(v) => v && !secondary.includes(v) && setSecondary([...secondary, v])}>
              <SelectTrigger><SelectValue placeholder="Pick a team member" /></SelectTrigger>
              <SelectContent>
                {profiles
                  .filter((p) => p.user_id !== primaryDoctor && !secondary.includes(p.user_id))
                  .map((p) => (
                    <SelectItem key={p.user_id} value={p.user_id}>
                      {p.display_name || p.email || p.user_id.slice(0, 8)}
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        {secondary.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {secondary.map((id) => (
              <Badge key={id} variant="secondary" className="gap-1">
                {profileLabel(id)}
                <button onClick={() => setSecondary(secondary.filter((x) => x !== id))} aria-label="Remove">
                  <X className="h-3 w-3" />
                </button>
              </Badge>
            ))}
          </div>
        )}
        <div className="flex items-center gap-6 pt-2">
          <label className="flex items-center gap-2 text-xs cursor-pointer">
            <Switch checked={notifyPatient} onCheckedChange={setNotifyPatient} /> Email patient
          </label>
          <label className="flex items-center gap-2 text-xs cursor-pointer">
            <Switch checked={notifyDoctor} onCheckedChange={setNotifyDoctor} /> Email doctor team
          </label>
        </div>
      </CardContent></Card>

      <div className="flex items-center justify-between">
        <p className="text-xs text-muted-foreground">Latest projected end · <span className="font-medium text-foreground">{projectedEnd}</span></p>
        <Button onClick={onSave} disabled={saving || !patient}>
          {saving ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <CheckCircle2 className="h-4 w-4 mr-2" />}
          Start treatment
        </Button>
      </div>
    </div>
  );
}
