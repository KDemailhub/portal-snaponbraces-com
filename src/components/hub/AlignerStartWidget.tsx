/**
 * AlignerStartWidget — projected when intent = start_aligner_treatment.
 * Resolves patient by name from entities, lets clinician confirm:
 *   total aligners, days per aligner, arch, start date.
 * Saves treatment + pre-populates the full change schedule.
 */
import { useEffect, useMemo, useState } from 'react';
import { Loader2, CheckCircle2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Card, CardContent } from '@/components/ui/card';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import AlignerProgressRing from '@/components/aligner/AlignerProgressRing';
import { createAlignerTreatment, type Arch } from '@/services/aligner';
import type { WidgetProps } from '@/lib/intent-registry';

interface PatientLite { id: string; patient_name: string; patient_id_label: string | null }

export default function AlignerStartWidget({ entities = {}, onDone }: WidgetProps) {
  const e = entities as Record<string, any>;
  const [patientQuery, setPatientQuery] = useState<string>(String(e.patient_name ?? ''));
  const [matches, setMatches] = useState<PatientLite[]>([]);
  const [patient, setPatient] = useState<PatientLite | null>(null);
  const [arch, setArch] = useState<Arch>((e.arch as Arch) ?? 'both');
  const [total, setTotal] = useState<number>(Number(e.total_aligners) || 20);
  const [days, setDays] = useState<number>(Number(e.days_per_aligner) || 14);
  const [start, setStart] = useState<string>(String(e.start_date ?? new Date().toISOString().slice(0, 10)));
  const [saving, setSaving] = useState(false);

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

  const onSave = async () => {
    if (!patient) { toast.error('Pick a patient first'); return; }
    if (total < 1 || days < 1) { toast.error('Invalid count or interval'); return; }
    setSaving(true);
    try {
      await createAlignerTreatment({
        patient_id: patient.id,
        arch, total_aligners: total, days_per_aligner: days, start_date: start,
        source: e.__voice ? 'voice' : 'manual',
      });
      toast.success(`Aligner treatment started for ${patient.patient_name}`, {
        description: `${total} aligners every ${days} days · ends ${projectedEnd}`,
      });
      onDone?.();
    } catch (err: any) {
      toast.error(err?.message || 'Could not save treatment');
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
