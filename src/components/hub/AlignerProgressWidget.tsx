/**
 * AlignerProgressWidget — patient-facing widget showing current aligner status.
 * Patient can confirm "I changed today" or send a message about the aligner.
 */
import { useEffect, useState } from 'react';
import { Loader2, CheckCircle2, MessageSquare } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import AlignerProgressRing from '@/components/aligner/AlignerProgressRing';
import { confirmChangeDoctor, listActiveTreatments, listChanges,
  type AlignerChange, type AlignerTreatment } from '@/services/aligner';
import type { WidgetProps } from '@/lib/intent-registry';

export default function AlignerProgressWidget({ entities = {}, onDone }: WidgetProps) {
  const [loading, setLoading] = useState(true);
  const [treatment, setTreatment] = useState<AlignerTreatment | null>(null);
  const [next, setNext] = useState<AlignerChange | null>(null);
  const [saving, setSaving] = useState(false);
  const [showMsg, setShowMsg] = useState(false);
  const [body, setBody] = useState('');
  const [sending, setSending] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const { data: { user } } = await supabase.auth.getUser();
        if (!user) return;
        const { data: pat } = await supabase.from('patients').select('id').eq('user_id', user.id).maybeSingle();
        const patientId = (entities as { patient_id?: string }).patient_id ?? pat?.id;
        if (!patientId) return;
        const ts = await listActiveTreatments(patientId);
        const t = ts[0] ?? null;
        setTreatment(t);
        if (t) {
          const changes = await listChanges(t.id);
          setNext(changes.find((c) => !c.confirmed_at) ?? null);
        }
      } finally { setLoading(false); }
    })();
  }, [entities]);

  if (loading) return <div className="flex items-center justify-center py-8 text-muted-foreground">
    <Loader2 className="h-4 w-4 animate-spin mr-2" />Loading…</div>;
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
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Could not confirm'); }
    finally { setSaving(false); }
  };

  const onSendMessage = async () => {
    if (!body.trim()) return;
    setSending(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      const recipients = [
        treatment.primary_doctor_id, treatment.assigned_designer_id, ...(treatment.secondary_user_ids ?? []),
      ].filter((x): x is string => !!x);
      const { data: inserted, error } = await supabase.from('communications').insert({
        sender_id: user?.id ?? '', sender_name: user?.email ?? 'Patient',
        case_id: treatment.patient_id,
        subject: `Aligner #${next.aligner_number} — patient message`,
        message: body, content: body,
        recipient_ids: recipients,
        related_id: treatment.id, related_type: 'aligner_treatment',
        type: 'external',
      } as never).select('id').single();
      if (error) throw error;
      if (inserted?.id) {
        try {
          const { notifyCommunicationActivity } = await import('@/lib/communication-activity.functions');
          await notifyCommunicationActivity({ data: { communicationId: inserted.id } });
        } catch { toast.info('Message saved, but some alerts could not be sent.'); }
      }
      toast.success('Message sent to your doctor');
      setBody(''); setShowMsg(false);
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Could not send'); }
    finally { setSending(false); }
  };

  return (
    <div className="flex flex-col items-center gap-4 py-2">
      <AlignerProgressRing current={treatment.current_aligner_number} total={treatment.total_aligners} size={140} label={treatment.arch} tone={tone} />
      <div className="text-center">
        <p className="text-sm">Time to change to <span className="font-semibold">Aligner #{next.aligner_number}</span></p>
        <p className="text-xs text-muted-foreground">Due {next.due_date}{overdue && ' · overdue'}</p>
      </div>
      <div className="flex gap-2 flex-wrap justify-center">
        <Button onClick={() => onConfirm(today)} disabled={saving}>
          {saving ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <CheckCircle2 className="h-4 w-4 mr-2" />}
          Yes, I changed today
        </Button>
        <Button variant="outline" onClick={() => setShowMsg((s) => !s)}>
          <MessageSquare className="h-4 w-4 mr-2" /> Message about Aligner #{next.aligner_number}
        </Button>
      </div>
      {showMsg && (
        <div className="w-full max-w-md space-y-2">
          <Textarea value={body} onChange={(e) => setBody(e.target.value)} rows={3}
            placeholder="Tell your doctor about pain, fit, or any concern…" />
          <div className="flex justify-end">
            <Button size="sm" onClick={onSendMessage} disabled={sending || !body.trim()}>
              {sending ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : null}
              Send
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
