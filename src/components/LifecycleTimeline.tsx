/**
 * LifecycleTimeline — patient-scoped event-bus narrative.
 * Reads the latest 100 domain_events for a patient and renders a humanised
 * cross-module timeline (plan, job, invoice, appointment, consent, etc.).
 */
import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { formatDateTime } from '@/lib/utils';
import { Activity, Loader2 } from 'lucide-react';

interface DomainEventRow {
  id: string;
  event_type: string;
  aggregate_type: string;
  aggregate_id: string;
  occurred_at: string;
  status: string;
  payload: Record<string, unknown> | null;
}

const EVENT_TONE: Record<string, string> = {
  'treatment_plan': 'bg-blue-500/15 text-blue-700 dark:text-blue-300',
  'production_job': 'bg-orange-500/15 text-orange-700 dark:text-orange-300',
  'invoice': 'bg-green-500/15 text-green-700 dark:text-green-300',
  'appointment': 'bg-primary/15 text-primary',
  'consent': 'bg-purple-500/15 text-purple-700 dark:text-purple-300',
  'inventory_item': 'bg-yellow-500/15 text-yellow-700 dark:text-yellow-300',
  'case_request': 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300',
  'clinical_finding': 'bg-pink-500/15 text-pink-700 dark:text-pink-300',
};

function humanise(ev: DomainEventRow): string {
  const p = (ev.payload || {}) as Record<string, unknown>;
  const action = ev.event_type.split('.').slice(1).join('.') || ev.event_type;
  const aggLabel = ev.aggregate_type.replace(/_/g, ' ');
  const newStage = p.new_stage as string | undefined;
  const newValue = p.new_value as string | undefined;
  if (ev.event_type === 'job.stage_changed' && newStage) {
    return `Production job moved to ${newStage.replace(/_/g, ' ')}`;
  }
  if (ev.event_type === 'invoice.paid') return 'Invoice marked paid';
  if (ev.event_type === 'appointment.confirmed') return 'Appointment confirmed';
  if (ev.event_type === 'inventory.low_stock') return 'Inventory item low';
  if (newValue) return `${aggLabel} ${action}: ${newValue}`;
  return `${aggLabel} ${action.replace(/_/g, ' ')}`;
}

export default function LifecycleTimeline({ patientId }: { patientId: string }) {
  const [events, setEvents] = useState<DomainEventRow[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      const { data } = await supabase
        .from('domain_events')
        .select('id, event_type, aggregate_type, aggregate_id, occurred_at, status, payload')
        .eq('patient_id', patientId)
        .order('occurred_at', { ascending: false })
        .limit(100);
      if (!cancelled) {
        setEvents((data || []) as DomainEventRow[]);
        setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [patientId]);

  if (loading) {
    return (
      <Card className="p-8 text-center">
        <Loader2 className="w-6 h-6 mx-auto text-muted-foreground/40 animate-spin" />
      </Card>
    );
  }

  if (events.length === 0) {
    return (
      <Card className="p-8 text-center">
        <Activity className="w-10 h-10 mx-auto text-muted-foreground/40 mb-3" />
        <p className="text-muted-foreground text-sm">No lifecycle events yet for this patient.</p>
        <p className="text-xs text-muted-foreground/70 mt-1">
          Cross-module activity (plans, production, billing, appointments) will appear here.
        </p>
      </Card>
    );
  }

  return (
    <div className="relative">
      <div className="absolute left-4 top-0 bottom-0 w-px bg-border" />
      <div className="space-y-0">
        {events.map((ev) => {
          const tone = EVENT_TONE[ev.aggregate_type] || 'bg-muted text-muted-foreground';
          return (
            <div key={ev.id} className="flex items-start gap-3 py-2 pl-1">
              <div className="w-3 h-3 rounded-full bg-primary shrink-0 mt-1 ring-2 ring-background z-10 ml-[6px]" />
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-sm font-medium">{humanise(ev)}</span>
                  <Badge variant="secondary" className={`text-[9px] ${tone}`}>{ev.aggregate_type}</Badge>
                  {ev.status !== 'processed' && (
                    <Badge variant="outline" className="text-[9px]">{ev.status}</Badge>
                  )}
                </div>
                <p className="text-[10px] text-muted-foreground/60 mt-0.5 font-mono">
                  {ev.event_type} · {formatDateTime(ev.occurred_at)}
                </p>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
