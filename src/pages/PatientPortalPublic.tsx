import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { supabase } from '@/integrations/supabase/client';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Calendar, Clock, MapPin, Camera, MessageSquare, Loader2, CheckCircle2, AlertCircle } from 'lucide-react';
import { format } from 'date-fns';
import { toast } from 'sonner';

interface PortalData {
  patient: { id: string; name: string };
  next_appointment: { start_at: string; kind: string; location: string | null } | null;
  current_phase: { name: string; status: string } | null;
  journey: Array<{ id: string; kind: string; current_stage: string | null; status: string; started_at: string }> | null;
}

export default function PatientPortalPublic() {
  const { token } = useParams<{ token: string }>();
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<PortalData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!token) return;
    (async () => {
      const { data: res, error: rpcErr } = await supabase.rpc('get_patient_portal', { _token: token });
      if (rpcErr) { setError('Could not load your portal.'); setLoading(false); return; }
      const obj = res as any;
      if (obj?.error) {
        setError(obj.error === 'expired' ? 'This link has expired.' :
                 obj.error === 'revoked' ? 'This link has been deactivated by your clinic.' :
                 'Link not found. Please check with your clinic.');
      } else {
        setData(obj as PortalData);
      }
      setLoading(false);
    })();
  }, [token]);

  const submitAction = async (action_type: 'appointment_request' | 'message', payload: Record<string, any>) => {
    if (!token) return;
    setSubmitting(true);
    const { data: res, error: e } = await supabase.rpc('submit_patient_portal_action', {
      _token: token, _action_type: action_type, _payload: payload,
    });
    setSubmitting(false);
    const obj = res as any;
    if (e || obj?.error) { toast.error('Could not submit. Please try again.'); return; }
    toast.success('Sent to your clinic.');
    setMessage('');
  };

  if (loading) {
    return <main className="min-h-screen flex items-center justify-center"><Loader2 className="h-8 w-8 animate-spin text-primary" /></main>;
  }
  if (error || !data) {
    return (
      <main className="min-h-screen flex items-center justify-center p-6 bg-background">
        <Card className="max-w-md w-full p-8 text-center space-y-3">
          <AlertCircle className="h-12 w-12 text-destructive mx-auto" />
          <h1 className="text-xl font-semibold">Unable to open portal</h1>
          <p className="text-muted-foreground text-sm">{error}</p>
        </Card>
      </main>
    );
  }

  const next = data.next_appointment;
  const phase = data.current_phase;

  return (
    <main className="min-h-screen bg-background pt-safe pb-safe">
      <div className="max-w-lg mx-auto px-4 py-6 space-y-5">
        <header className="text-center">
          <p className="text-sm text-muted-foreground">Welcome</p>
          <h1 className="text-2xl font-bold">{data.patient.name}</h1>
        </header>

        {phase && (
          <Card className="p-5 bg-primary/5 border-primary/20">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Current treatment phase</p>
            <p className="text-lg font-semibold mt-1">{phase.name}</p>
            <p className="text-xs text-muted-foreground mt-1 capitalize">Status: {phase.status}</p>
          </Card>
        )}

        <Card className="p-5 space-y-3">
          <div className="flex items-center gap-2"><Calendar className="h-5 w-5 text-primary" /><h2 className="font-semibold">Next appointment</h2></div>
          {next ? (
            <div className="space-y-1">
              <p className="text-lg font-medium">{format(new Date(next.start_at), 'EEEE, dd MMM yyyy')}</p>
              <p className="text-sm text-muted-foreground flex items-center gap-2"><Clock className="h-4 w-4" />{format(new Date(next.start_at), 'HH:mm')} · {next.kind}</p>
              {next.location && <p className="text-sm text-muted-foreground flex items-center gap-2"><MapPin className="h-4 w-4" />{next.location}</p>}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">No upcoming appointment scheduled.</p>
          )}
          <Button variant="outline" size="sm" disabled={submitting}
            onClick={() => submitAction('appointment_request', { requested_at: new Date().toISOString() })}>
            Request an appointment
          </Button>
        </Card>

        {data.journey && data.journey.length > 0 && (
          <Card className="p-5">
            <h2 className="font-semibold mb-3">Your treatment journey</h2>
            <ul className="space-y-2">
              {data.journey.slice(0, 5).map(j => (
                <li key={j.id} className="flex items-start gap-3 text-sm">
                  <span className="mt-1 inline-block h-2 w-2 rounded-full bg-primary shrink-0" />
                  <div>
                    <p className="font-medium capitalize">{j.kind.replace(/_/g, ' ')}</p>
                    {j.current_stage && <p className="text-muted-foreground text-xs capitalize">Stage: {j.current_stage.replace(/_/g, ' ')}</p>}
                    <p className="text-xs text-muted-foreground">Started {format(new Date(j.started_at), 'dd MMM yyyy')}</p>
                  </div>
                </li>
              ))}
            </ul>
          </Card>
        )}

        <Card className="p-5 space-y-3">
          <div className="flex items-center gap-2"><MessageSquare className="h-5 w-5 text-primary" /><h2 className="font-semibold">Message your clinic</h2></div>
          <Textarea placeholder="Type your message..." value={message} onChange={e => setMessage(e.target.value)} rows={3} />
          <Button className="w-full" disabled={!message.trim() || submitting}
            onClick={() => submitAction('message', { text: message.trim() })}>
            {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Send'}
          </Button>
        </Card>

        <p className="text-xs text-center text-muted-foreground flex items-center justify-center gap-1">
          <CheckCircle2 className="h-3 w-3" /> Secure private link from your clinic
        </p>
      </div>
    </main>
  );
}
