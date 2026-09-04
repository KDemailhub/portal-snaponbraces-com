/**
 * LifecycleTimeline — patient-scoped event-bus narrative.
 * Reads the latest 100 domain_events for a patient and renders a humanised
 * cross-module timeline (plan, job, invoice, appointment, consent, etc.).
 */
import { useEffect, useMemo, useState } from 'react';
import { Link } from '@/lib/router-compat';
import { supabase } from '@/integrations/supabase/client';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { formatDateTime } from '@/lib/utils';
import {
  Activity, Loader2, Calendar, ClipboardCheck, Truck, Receipt, AlertTriangle,
  Stethoscope, Package, FileText, ShoppingCart, Smile, Factory, ArrowUpRight, UserCog,
} from 'lucide-react';

interface DomainEventRow {
  id: string;
  event_type: string;
  aggregate_type: string;
  aggregate_id: string;
  occurred_at: string;
  status: string;
  payload: Record<string, unknown> | null;
}

interface AuditRow {
  id: string;
  action: string;
  target_name?: string | null;
  user_name?: string | null;
  details?: string | null;
  created_at: string;
}

type Lane = 'all' | 'system' | 'user' | 'clinical';

interface MergedItem {
  id: string;
  kind: 'event' | 'audit';
  at: string;
  title: string;
  subtitle: string;
  agg?: string;
  tone?: string;
  jumpTo?: string | null;
  raw: DomainEventRow | AuditRow;
}

const EVENT_TONE: Record<string, string> = {
  'treatment_plan': 'bg-info/15 text-info',
  'production_job': 'bg-warning/15 text-warning',
  'invoice': 'bg-success/15 text-success',
  'appointment': 'bg-primary/15 text-primary',
  'consent': 'bg-primary/15 text-primary',
  'inventory_item': 'bg-warning/15 text-warning',
  'case_request': 'bg-info/15 text-info',
  'clinical_finding': 'bg-destructive/15 text-destructive',
};

const COMPLETION_SUFFIXES = ['completed', 'paid', 'delivered', 'approved', 'signed', 'converted'];
function isCompletion(ev: DomainEventRow) {
  const last = ev.event_type.split('.').pop() || '';
  return COMPLETION_SUFFIXES.includes(last);
}

const STAGE_LABELS: Record<string, string> = {
  queued: 'queued',
  in_progress: 'in production',
  qc: 'quality check',
  ready_dispatch: 'ready to ship',
  dispatched: 'shipped',
  delivered: 'delivered',
};

function humanise(ev: DomainEventRow): string {
  const p = (ev.payload || {}) as Record<string, unknown>;
  const action = ev.event_type.split('.').slice(1).join('.') || ev.event_type;
  const aggLabel = ev.aggregate_type.replace(/_/g, ' ');
  const newStage = p.new_stage as string | undefined;
  const newValue = p.new_value as string | undefined;

  switch (ev.event_type) {
    case 'job.stage_changed':
      return newStage ? `Production job: ${STAGE_LABELS[newStage] || newStage.replace(/_/g, ' ')}` : 'Production job updated';
    case 'invoice.paid': return 'Invoice marked paid';
    case 'invoice.overdue': return 'Invoice overdue';
    case 'appointment.confirmed': return 'Appointment confirmed';
    case 'appointment.cancelled': return 'Appointment cancelled';
    case 'appointment.no_show': return 'Appointment marked no-show';
    case 'appointment.checked_in': return 'Patient checked in';
    case 'appointment.completed': return 'Appointment completed';
    case 'appointment.rescheduled':
      return `Appointment rescheduled to ${p.new_date || ''} ${String(p.new_time || '').substring(0,5)}`.trim();
    case 'consent.signed': return 'Consent signed by patient';
    case 'clinical_finding.created': return 'Clinical finding logged';
    case 'case_request.submitted': {
      const who = (p.user_name as string) || '';
      const what = (p.request_type as string) || '';
      const ref = (p.display_id as string) || '';
      return `Case request submitted${ref ? ` (${ref})` : ''}${what ? ` — ${what}` : ''}${who ? ` by ${who}` : ''}`;
    }
    case 'case_request.converted': {
      const ref = (p.display_id as string) || '';
      return `Case request${ref ? ` ${ref}` : ''} converted to project`;
    }
    case 'shipment.created': return 'Shipment created';
    case 'shipment.delivered': return 'Shipment delivered';
    case 'aligner.change_overdue': return `Aligner #${p.aligner_number || ''} overdue`.trim();
    case 'inventory.low_stock': return `Low stock: ${p.item_name || 'item'}`;
    case 'production.capacity_overload': return 'Production capacity overload';
    case 'treatment_plan.approve': return 'Treatment plan approved';
    case 'treatment_plan.completed': return 'Treatment plan completed';
  }
  if (newValue) return `${aggLabel} ${action}: ${newValue}`;
  return `${aggLabel} ${action.replace(/_/g, ' ')}`;
}

const AGGREGATE_ICONS: Record<string, typeof Activity> = {
  appointment: Calendar,
  consent: ClipboardCheck,
  shipment: Truck,
  invoice: Receipt,
  clinical_finding: Stethoscope,
  inventory_item: Package,
  treatment_plan: FileText,
  case_request: ShoppingCart,
  aligner_treatment: Smile,
  production_job: Factory,
};

function iconFor(ev: DomainEventRow) {
  if (ev.event_type.endsWith('overdue') || ev.event_type.includes('overload')) return AlertTriangle;
  return AGGREGATE_ICONS[ev.aggregate_type] || Activity;
}

export default function LifecycleTimeline({ patientId, auditLogs = [] }: { patientId: string; auditLogs?: AuditRow[] }) {
  const [events, setEvents] = useState<DomainEventRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [lane, setLane] = useState<Lane>('all');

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

  const merged: MergedItem[] = useMemo(() => {
    const fromEvents: MergedItem[] = events.map((ev) => {
      const jumpTo = ev.aggregate_type === 'case_request'
        ? `/case-submission/${ev.aggregate_id}`
        : ev.aggregate_type === 'aligner_treatment'
        ? `/patient/${patientId}?tab=aligners`
        : ev.aggregate_type === 'treatment_plan'
          ? `/patient/${patientId}?tab=workbench`
          : ev.aggregate_type === 'production_job'
            ? `/patient/${patientId}?tab=production`
            : ev.aggregate_type === 'invoice'
              ? `/patient/${patientId}?tab=billing`
              : ev.aggregate_type === 'appointment'
                ? `/patient/${patientId}?tab=appointments`
                : null;
      return {
        id: `ev_${ev.id}`,
        kind: 'event',
        at: ev.occurred_at,
        title: humanise(ev),
        subtitle: `${ev.event_type} · ${formatDateTime(ev.occurred_at)}`,
        agg: ev.aggregate_type,
        tone: EVENT_TONE[ev.aggregate_type] || 'bg-muted text-muted-foreground',
        jumpTo,
        raw: ev,
      };
    });
    const fromAudit: MergedItem[] = (auditLogs || []).map((a) => ({
      id: `au_${a.id}`,
      kind: 'audit',
      at: a.created_at,
      title: a.action,
      subtitle: `${a.user_name || 'Unknown'} · ${formatDateTime(a.created_at)}${a.details ? ` — ${a.details}` : ''}`,
      agg: a.target_name || 'action',
      tone: 'bg-muted text-muted-foreground-foreground',
      raw: a,
    }));
    return [...fromEvents, ...fromAudit].sort((a, b) => +new Date(b.at) - +new Date(a.at));
  }, [events, auditLogs, patientId]);

  const CLINICAL_AGGS = new Set([
    'clinical_finding', 'aligner_treatment', 'treatment_plan',
    'treatment_plan_option', 'procedure_record', 'consent',
  ]);
  const filtered = merged.filter((m) => {
    if (lane === 'all') return true;
    if (lane === 'system') return m.kind === 'event';
    if (lane === 'user') return m.kind === 'audit';
    if (lane === 'clinical') return m.agg && CLINICAL_AGGS.has(m.agg);
    return true;
  });

  const counts = {
    all: merged.length,
    system: merged.filter(m => m.kind === 'event').length,
    user: merged.filter(m => m.kind === 'audit').length,
    clinical: merged.filter(m => m.agg && CLINICAL_AGGS.has(m.agg)).length,
  };

  if (loading) {
    return (
      <Card className="p-8 text-center">
        <Loader2 className="w-6 h-6 mx-auto text-muted-foreground/40 animate-spin" />
      </Card>
    );
  }

  if (merged.length === 0) {
    return (
      <Card className="p-8 text-center">
        <Activity className="w-10 h-10 mx-auto text-muted-foreground/40 mb-3" />
        <p className="text-muted-foreground text-sm">No lifecycle activity yet for this project.</p>
        <p className="text-xs text-muted-foreground/70 mt-1">
          Cross-module events and user actions will appear here as the project progresses.
        </p>
      </Card>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex gap-1 flex-wrap">
        {([
          ['all', 'All', counts.all],
          ['system', 'System events', counts.system],
          ['user', 'User actions', counts.user],
          ['clinical', 'Clinical', counts.clinical],
        ] as Array<[Lane, string, number]>).map(([k, label, n]) => (
          <Button
            key={k}
            size="sm"
            variant={lane === k ? 'default' : 'outline'}
            className="h-6 text-[10px] px-2"
            onClick={() => setLane(k)}
          >
            {label} ({n})
          </Button>
        ))}
      </div>
      <div className="relative">
      <div className="absolute left-3 top-0 bottom-0 w-px bg-border" />
      <div className="space-y-0">
        {filtered.map((m) => {
          const tone = m.tone || 'bg-muted text-muted-foreground';
          const Icon = m.kind === 'audit' ? UserCog : iconFor(m.raw as DomainEventRow);
          const jumpTo = m.jumpTo;
          const ev = m.raw as DomainEventRow;
          const completed = m.kind === 'event' && isCompletion(ev);
          return (
            <div key={m.id} className="flex items-start gap-3 py-2 pl-1">
              <div className={`w-6 h-6 rounded-full bg-background border-2 shrink-0 mt-0.5 ring-2 ring-background z-10 flex items-center justify-center ${completed ? 'border-success/30' : 'border-primary'}`}>
                <Icon className={`w-3 h-3 ${completed ? 'text-success' : 'text-primary'}`} />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-sm font-medium">{m.title}</span>
                  <Badge variant="secondary" className={`text-[9px] ${tone}`}>{m.agg}</Badge>
                  {m.kind === 'event' && ev.status === 'failed' && (
                    <Badge variant="outline" className="text-[9px] border-destructive text-destructive">failed</Badge>
                  )}
                  {jumpTo && (
                    <Button asChild size="sm" variant="ghost" className="h-5 px-1.5 text-[10px] gap-0.5">
                      <Link to={jumpTo}>
                        Open <ArrowUpRight className="h-2.5 w-2.5" />
                      </Link>
                    </Button>
                  )}
                </div>
                <p className="text-[10px] text-muted-foreground/60 mt-0.5 font-mono">
                  {m.subtitle}
                </p>
              </div>
            </div>
          );
        })}
      </div>
      </div>
    </div>
  );
}
