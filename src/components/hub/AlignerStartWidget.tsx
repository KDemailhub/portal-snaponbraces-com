/**
 * AlignerStartWidget — projects when intent = start_aligner_treatment.
 * Now includes team tagging: primary doctor, secondary team, assigned designer.
 * Saves treatment, pre-populates the schedule, and notifies all tagged users.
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
import { createAlignerTreatment, type Arch } from '@/services/aligner';
import { useAuth } from '@/hooks/useAuth';
import { useUserScope } from '@/hooks/useUserScope';
import { loadAssignableProfiles, type AssigneeOption } from '@/lib/assignee-options';
import type { WidgetProps } from '@/lib/intent-registry';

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
  const [arch, setArch] = useState<Arch>((e.arch as Arch) ?? 'both');
  const [total, setTotal] = useState<number>(Number(e.total_aligners) || 20);
  const [days, setDays] = useState<number>(Number(e.days_per_aligner) || 14);
  const [start, setStart] = useState<string>(String(e.start_date ?? new Date().toISOString().slice(0, 10)));
  const [saving, setSaving] = useState(false);

  // Team
  const [profiles, setProfiles] = useState<AssigneeOption[]>([]);
  const [primaryDoctor, setPrimaryDoctor] = useState<string>(user?.id ?? '');
  const [secondary, setSecondary] = useState<string[]>([]);
  const [designer, setDesigner] = useState<string>('');
  const [notifyPatient, setNotifyPatient] = useState(true);
  const [notifyDoctor, setNotifyDoctor] = useState(true);

  useEffect(() => {
    loadAssignableProfiles(user?.id, isAdmin).then(setProfiles).catch(() => setProfiles([]));
  }, [user?.id, isAdmin]);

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
    const d = new Date(start); d.setDate(d.getDate() + (total - 1) * days);
    return d.toISOString().slice(0, 10);
  }, [start, total, days]);

  const profileLabel = (id: string) => {
    const p = profiles.find((x) => x.user_id === id);
    return p?.display_name || p?.email || id.slice(0, 8);
  };

  const onSave = async () => {
    if (!patient) { toast.error('Pick a patient first'); return; }
    if (total < 1 || days < 1) { toast.error('Invalid count or interval'); return; }
    setSaving(true);
    try {
      await createAlignerTreatment({
        patient_id: patient.id,
        arch, total_aligners: total, days_per_aligner: days, start_date: start,
        source: e.__voice ? 'voice' : 'manual',
        primary_doctor_id: primaryDoctor || null,
        secondary_user_ids: secondary,
        assigned_designer_id: designer || null,
        notify_patient: notifyPatient,
        notify_doctor: notifyDoctor,
      });
      toast.success(`Aligner treatment started for ${patient.patient_name}`, {
        description: `${total} aligners every ${days} days · ends ${projectedEnd}`,
      });
      onDone?.();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not save treatment');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-start gap-4">
        <AlignerProgressRing current={1} total={total} label={arch} tone="primary" />
        <div className="flex-1 space-y-3">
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
        </div>
      </div>

      <Card><CardContent className="p-4 grid grid-cols-2 md:grid-cols-4 gap-3">
        <div>
          <Label className="text-xs">Arch</Label>
          <Select value={arch} onValueChange={(v) => setArch(v as Arch)}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="upper">Upper</SelectItem>
              <SelectItem value="lower">Lower</SelectItem>
              <SelectItem value="both">Both</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div>
          <Label className="text-xs">Total aligners</Label>
          <Input type="number" min={1} max={200} value={total} onChange={(ev) => setTotal(Number(ev.target.value) || 0)} />
        </div>
        <div>
          <Label className="text-xs">Days per aligner</Label>
          <Input type="number" min={1} max={90} value={days} onChange={(ev) => setDays(Number(ev.target.value) || 0)} />
        </div>
        <div>
          <Label className="text-xs">Start date</Label>
          <Input type="date" value={start} onChange={(ev) => setStart(ev.target.value)} />
        </div>
      </CardContent></Card>

      {/* Team tagging */}
      <Card><CardContent className="p-4 space-y-3">
        <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Team & notifications</p>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div>
            <Label className="text-xs">Primary doctor</Label>
            <Select value={primaryDoctor} onValueChange={setPrimaryDoctor}>
              <SelectTrigger><SelectValue placeholder="Select doctor" /></SelectTrigger>
              <SelectContent>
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
        <p className="text-xs text-muted-foreground">Projected end date · <span className="font-medium text-foreground">{projectedEnd}</span></p>
        <Button onClick={onSave} disabled={saving || !patient}>
          {saving ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <CheckCircle2 className="h-4 w-4 mr-2" />}
          Start treatment
        </Button>
      </div>
    </div>
  );
}
