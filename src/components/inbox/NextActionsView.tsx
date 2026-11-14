/**
 * NextActionsView — body of the unified "next on your plate" feed.
 * Extracted from the InboxNext page so it can mount inside the canonical
 * /inbox tabbed shell without duplicating logic.
 */
import { useMemo, useState } from 'react';
import { useNavigate } from '@/lib/router-compat';
import { AlertTriangle, Clock, Inbox as InboxIcon, Bot, Receipt, CheckCircle2, Smile, Filter, CalendarClock, CalendarPlus, Send } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { useInbox, type InboxItem, type InboxSource, type InboxDirection } from '@/hooks/useInbox';
import { formatProjectDateTime } from '@/lib/format';
import RelationalChip from '@/components/RelationalChip';
import { useOpenLink } from '@/hooks/useOpenLink';

const SOURCE_META: Record<InboxSource, { label: string; icon: typeof InboxIcon; tint: string }> = {
  journey_step:               { label: 'Care step',     icon: CheckCircle2,  tint: 'text-primary' },
  task:                       { label: 'Task',        icon: InboxIcon,     tint: 'text-foreground' },
  delegation:                 { label: 'Hand-over',   icon: Send,          tint: 'text-primary' },
  agent_alert:                { label: 'Alert',       icon: Bot,           tint: 'text-accent-foreground' },
  overdue_invoice:            { label: 'Invoice',     icon: Receipt,       tint: 'text-destructive' },
  overdue_aligner:            { label: 'Aligner',     icon: Clock,         tint: 'text-warning' },
  appointment_change_request: { label: 'Appointment change', icon: CalendarClock, tint: 'text-warning' },
  booking_request:            { label: 'Booking',     icon: CalendarPlus,  tint: 'text-primary' },
};

const FALLBACK_META = { label: 'Item', icon: InboxIcon, tint: 'text-muted-foreground' } as const;

/** Two sides of the same list: what I owe, and what I am waiting on. */
const DIRECTION_META: Record<InboxDirection, { label: string }> = {
  assigned:         { label: 'Given to me' },
  delegated_by_me:  { label: 'I handed over' },
};

const SEVERITY_TINT: Record<string, string> = {
  critical: 'border-l-destructive bg-destructive/5',
  warning:  'border-l-warning bg-warning/5',
  info:     'border-l-muted-foreground/40',
};
const DEFAULT_SEVERITY = 'border-l-muted-foreground/40';

function fmtDue(due_at: string | null) {
  if (!due_at) return null;
  const d = new Date(due_at);
  const overdue = d < new Date();
  return (
    <span className={overdue ? 'text-destructive font-medium' : 'text-muted-foreground'}>
      {overdue ? 'Overdue · ' : 'Due · '}
      {formatProjectDateTime(d)}
    </span>
  );
}

export default function NextActionsView() {
  const navigate = useNavigate();
  const { openLink } = useOpenLink();
  const { data, isLoading, isError, refetch } = useInbox(100);
  const [filter, setFilter] = useState<'all' | InboxSource>('all');
  const [direction, setDirection] = useState<'all' | InboxDirection>('all');

  const byDirection = useMemo(
    () => (data ?? []).filter((i) => direction === 'all' || (i.mine_as ?? 'assigned') === direction),
    [data, direction],
  );
  const items = useMemo(
    () => byDirection.filter((i) => filter === 'all' || i.source === filter),
    [byDirection, filter],
  );
  const counts = useMemo(() => {
    const c: Record<string, number> = { all: byDirection.length };
    byDirection.forEach((i) => { c[i.source] = (c[i.source] ?? 0) + 1; });
    return c;
  }, [byDirection]);
  const directionCounts = useMemo(() => {
    const c: Record<string, number> = { all: data?.length ?? 0, assigned: 0, delegated_by_me: 0 };
    (data ?? []).forEach((i) => { const k = i.mine_as ?? 'assigned'; c[k] = (c[k] ?? 0) + 1; });
    return c;
  }, [data]);

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        <ToggleGroup
          type="single"
          value={direction}
          onValueChange={(v) => v && setDirection(v as 'all' | InboxDirection)}
          className="flex-wrap"
        >
          <ToggleGroupItem value="all" className="text-xs gap-1.5">
            Everything <Badge variant="secondary" className="h-4 px-1.5 text-[10px]">{directionCounts.all ?? 0}</Badge>
          </ToggleGroupItem>
          {(Object.keys(DIRECTION_META) as InboxDirection[]).map((dir) => (
            <ToggleGroupItem key={dir} value={dir} className="text-xs gap-1.5">
              {DIRECTION_META[dir].label}
              <Badge variant="secondary" className="h-4 px-1.5 text-[10px]">{directionCounts[dir] ?? 0}</Badge>
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        <Filter className="h-4 w-4 text-muted-foreground shrink-0" />
        <ToggleGroup
          type="single"
          value={filter}
          onValueChange={(v) => v && setFilter(v as 'all' | InboxSource)}
          className="flex-wrap"
        >
          <ToggleGroupItem value="all" className="text-xs gap-1.5">
            All <Badge variant="secondary" className="h-4 px-1.5 text-[10px]">{counts.all ?? 0}</Badge>
          </ToggleGroupItem>
          {(Object.keys(SOURCE_META) as InboxSource[]).map((src) => {
            const meta = SOURCE_META[src];
            const Icon = meta.icon;
            const n = counts[src] ?? 0;
            return (
              <ToggleGroupItem key={src} value={src} className="text-xs gap-1.5" disabled={n === 0}>
                <Icon className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">{meta.label}</span>
                <Badge variant="secondary" className="h-4 px-1.5 text-[10px]">{n}</Badge>
              </ToggleGroupItem>
            );
          })}
        </ToggleGroup>
      </div>

      {isLoading ? (
        <div className="space-y-2">
          {Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-20 w-full" />)}
        </div>
      ) : isError ? (
        <Card>
          <CardContent className="p-6 text-center space-y-2">
            <AlertTriangle className="h-6 w-6 text-destructive mx-auto" />
            <p className="text-sm">Couldn't load your to-do list.</p>
            <Button size="sm" variant="outline" onClick={() => refetch()}>Retry</Button>
          </CardContent>
        </Card>
      ) : items.length === 0 ? (
        <Card>
          <CardContent className="p-10 text-center space-y-3">
            <Smile className="h-8 w-8 text-muted-foreground mx-auto" />
            <p className="text-sm">All clear. Nothing needs your attention right now.</p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-2">
          {items.map((item) => {
            const meta = SOURCE_META[item.source] ?? FALLBACK_META;
            const Icon = meta.icon;
            return (
              <Card
                key={`${item.source}-${item.ref_id}`}
                className={`border-l-4 ${SEVERITY_TINT[item.severity] ?? DEFAULT_SEVERITY} hover:shadow-xs transition cursor-pointer`}
                onClick={() => openLink(item.link)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => { if (e.key === 'Enter') openLink(item.link); }}
              >
                <CardContent className="p-3 md:p-4 flex items-start gap-3">
                  <div className={`mt-0.5 ${meta.tint}`}>
                    <Icon className="h-4 w-4" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <Badge variant="outline" className="text-[10px] uppercase tracking-wide">
                        {meta.label}
                      </Badge>
                      <p className="text-sm font-medium truncate">{item.title}</p>
                      {item.patient_id && (
                        <RelationalChip
                          type="patient"
                          id={item.patient_id}
                          label={item.title}
                          className="text-[10px] h-4 px-1.5 ml-auto"
                        />
                      )}
                    </div>
                    {item.detail && (
                      <p className="text-xs text-muted-foreground mt-1 line-clamp-2">{item.detail}</p>
                    )}
                    {fmtDue(item.due_at) && (
                      <p className="text-xs mt-1">{fmtDue(item.due_at)}</p>
                    )}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
