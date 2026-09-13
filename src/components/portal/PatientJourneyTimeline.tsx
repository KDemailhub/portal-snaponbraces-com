/**
 * Patient-facing journey timeline.
 * Reads `domain_events` filtered by the patient-safe allowlist and renders
 * friendly, grouped, deep-linkable entries.
 */
import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import {
  Calendar, ClipboardCheck, Receipt, Truck, Smile, FileText, AlertTriangle, Activity,
} from 'lucide-react';
import { format, isToday, isThisWeek, parseISO } from 'date-fns';
import {
  PATIENT_EVENT_TYPES, humanisePatientEvent, type PatientEventCopy,
} from '@/lib/patient-event-allowlist';
import { ReadFailure } from '@/components/ui/read-failure';
import { readErrorMessage } from '@/lib/read-error';

interface JourneyEvent {
  id: string;
  event_type: string;
  occurred_at: string;
  payload: Record<string, unknown> | null;
}

const TAB_ICONS: Record<NonNullable<PatientEventCopy['tab']>, typeof Activity> = {
  appointments: Calendar,
  consents: ClipboardCheck,
  invoices: Receipt,
  aligners: Smile,
  plans: FileText,
  progress: Activity,
};

function iconFor(eventType: string, tab?: PatientEventCopy['tab']) {
  if (eventType.endsWith('overdue')) return AlertTriangle;
  if (eventType.startsWith('shipment')) return Truck;
  if (tab) return TAB_ICONS[tab] || Activity;
  return Activity;
}

function bucketLabel(d: Date) {
  if (isToday(d)) return 'Today';
  if (isThisWeek(d, { weekStartsOn: 1 })) return 'This week';
  return 'Earlier';
}

export default function PatientJourneyTimeline({
  patientIds,
  onNavigateTab,
}: {
  patientIds: string[];
  onNavigateTab?: (tab: NonNullable<PatientEventCopy['tab']>) => void;
}) {
  const [events, setEvents] = useState<JourneyEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [readError, setReadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (patientIds.length === 0) { setLoading(false); return; }
    let cancelled = false;
    (async () => {
      setLoading(true);
      setReadError(null);
      const { data, error } = await supabase
        .from('domain_events')
        .select('id, event_type, occurred_at, payload')
        .in('patient_id', patientIds)
        .in('event_type', Array.from(PATIENT_EVENT_TYPES))
        .order('occurred_at', { ascending: false })
        .limit(60);
      if (!cancelled) {
        if (error) setReadError(readErrorMessage(error));
        else setEvents((data || []) as JourneyEvent[]);
        setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [patientIds.join(','), reloadKey]);

  if (loading) {
    return <Card className="p-6"><div className="h-24 animate-pulse bg-muted rounded" /></Card>;
  }

  if (readError) {
    // A patient must not be told "nothing has happened yet" when the read failed.
    return <ReadFailure what="your treatment updates" detail={readError} onRetry={() => setReloadKey(k => k + 1)} />;
  }

  if (events.length === 0) {
    return (
      <Card className="p-8 text-center">
        <Activity className="w-10 h-10 mx-auto text-muted-foreground/40 mb-3" />
        <p className="text-muted-foreground text-sm">Your journey will appear here as your treatment progresses.</p>
      </Card>
    );
  }

  // Group by bucket while preserving order
  const buckets: Record<string, JourneyEvent[]> = { Today: [], 'This week': [], Earlier: [] };
  for (const ev of events) {
    const b = bucketLabel(parseISO(ev.occurred_at));
    buckets[b].push(ev);
  }

  return (
    <div className="space-y-5">
      {(['Today', 'This week', 'Earlier'] as const).map((bucket) => {
        const list = buckets[bucket];
        if (!list.length) return null;
        return (
          <div key={bucket}>
            <p className="text-xs font-semibold text-muted-foreground mb-2 uppercase tracking-wide">{bucket}</p>
            <div className="relative pl-6">
              <div className="absolute left-3 top-1 bottom-1 w-px bg-border" />
              <div className="space-y-2">
                {list.map((ev) => {
                  const copy = humanisePatientEvent(ev.event_type, ev.payload);
                  if (!copy) return null;
                  const Icon = iconFor(ev.event_type, copy.tab);
                  return (
                    <div key={ev.id} className="relative flex items-start gap-3">
                      <div className="absolute -left-6 w-6 h-6 rounded-full bg-background border-2 border-primary flex items-center justify-center">
                        <Icon className="w-3 h-3 text-primary" />
                      </div>
                      <Card className="flex-1">
                        <CardContent className="p-3 flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-sm font-medium">{copy.title}</p>
                            {copy.body && <p className="text-xs text-muted-foreground mt-0.5">{copy.body}</p>}
                            <p className="text-[10px] text-muted-foreground/70 mt-1">
                              {format(parseISO(ev.occurred_at), 'dd/MM/yyyy HH:mm')}
                            </p>
                          </div>
                          {copy.tab && onNavigateTab && (
                            <Button size="sm" variant="ghost" className="h-7 text-xs shrink-0"
                              onClick={() => onNavigateTab(copy.tab!)}>
                              View
                            </Button>
                          )}
                        </CardContent>
                      </Card>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
