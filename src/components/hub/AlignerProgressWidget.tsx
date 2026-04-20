/**
 * AlignerProgressWidget — patient-facing widget showing current aligner status.
 * Patient can confirm "I changed today" → calls reschedule_aligner_series RPC.
 */
import { useEffect, useState } from 'react';
import { Loader2, CheckCircle2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import AlignerProgressRing from '@/components/aligner/AlignerProgressRing';
import { confirmChangeDoctor, listActiveTreatments, listChanges, type AlignerChange, type AlignerTreatment } from '@/services/aligner';
import type { WidgetProps } from '@/lib/intent-registry';

export default function AlignerProgressWidget({ entities = {}, onDone }: WidgetProps) {
  const [loading, setLoading] = useState(true);
  const [treatment, setTreatment] = useState<AlignerTreatment | null>(null);
  const [next, setNext] = useState<AlignerChange | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const { data: { user } } = await supabase.auth.getUser();
        if (!user) return;
        // Find the patient row for this user
        const { data: pat } = await supabase.from('patients').select('id').eq('user_id', user.id).maybeSingle();
        const patientId = (entities as any).patient_id ?? pat?.id;
        if (!patientId) return;
        const ts = await listActiveTreatments(patientId);
        const t = ts[0] ?? null;
        setTreatment(t);
        if (t) {
          const changes = await listChanges(t.id);
          const upcoming = changes.find((c) => !c.confirmed_at) ?? null;
          setNext(upcoming);
        }
      } finally { setLoading(false); }
    })();
  }, [entities]);

  if (loading) return <div className="flex items-center justify-center py-8 text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin mr-2" />Loading…</div>;
  if (!treatment) return <p className="text-sm text-muted-foreground">No active aligner treatment.</p>;
  if (!next) return <p className="text-sm">All aligners completed. 🎉</p>;

  const today = new Date().toISOString().slice(0, 10);
  const overdue = next.due_date < today;
  const tone = overdue ? 'destructive' : (next.due_date === today ? 'warning' : 'primary');

  const onConfirm = async (date: string) => {
    setSaving(true);
    try {
      await confirmChangeDoctor(treatment.id, next.aligner_number, date);
      toast.success(`Aligner #${next.aligner_number} confirmed`);
      onDone?.();
    } catch (e: any) { toast.error(e?.message || 'Could not confirm'); }
    finally { setSaving(false); }
  };

  return (
    <div className="flex flex-col items-center gap-4 py-2">
      <AlignerProgressRing current={treatment.current_aligner_number} total={treatment.total_aligners} size={140} label={treatment.arch} tone={tone} />
      <div className="text-center">
        <p className="text-sm">Time to change to <span className="font-semibold">Aligner #{next.aligner_number}</span></p>
        <p className="text-xs text-muted-foreground">Due {next.due_date}{overdue && ' · overdue'}</p>
      </div>
      <div className="flex gap-2">
        <Button onClick={() => onConfirm(today)} disabled={saving}>
          {saving ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <CheckCircle2 className="h-4 w-4 mr-2" />}
          Yes, I changed today
        </Button>
      </div>
    </div>
  );
}
