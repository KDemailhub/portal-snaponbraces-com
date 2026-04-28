/**
 * InboxNext — Universal "what's next on my plate" feed.
 * Aggregates open journey steps, tasks, agent alerts, overdue invoices,
 * and overdue aligner stages into one prioritized list.
 *
 * Route: /inbox/next  (sibling of the existing /inbox triage screen)
 */
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, AlertTriangle, Clock, Inbox, Bot, Receipt, CheckCircle2, Smile, Filter } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { useInbox, type InboxItem, type InboxSource } from '@/hooks/useInbox';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';

const SOURCE_META: Record<InboxSource, { label: string; icon: typeof Inbox; tint: string }> = {
  journey_step:    { label: 'Journey',  icon: CheckCircle2, tint: 'text-primary' },
  task:            { label: 'Task',     icon: Inbox,        tint: 'text-foreground' },
  agent_alert:     { label: 'Agent',    icon: Bot,          tint: 'text-accent-foreground' },
  overdue_invoice: { label: 'Invoice',  icon: Receipt,      tint: 'text-destructive' },
  overdue_aligner: { label: 'Aligner',  icon: Clock,        tint: 'text-warning' },
};

const SEVERITY_TINT: Record<InboxItem['severity'], string> = {
  critical: 'border-l-destructive bg-destructive/5',
  warning:  'border-l-warning bg-warning/5',
  info:     'border-l-muted-foreground/40',
};

function fmtDue(due_at: string | null) {
  if (!due_at) return null;
  const d = new Date(due_at);
  const now = new Date();
  const overdue = d < now;
  return (
    <span className={overdue ? 'text-destructive font-medium' : 'text-muted-foreground'}>
      {overdue ? 'Overdue · ' : 'Due · '}
      {d.toLocaleDateString('en-GB')} {d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}
    </span>
  );
}

export default function InboxNext() {
  useDocumentTitle('Next Actions');
  const navigate = useNavigate();
  const { data, isLoading, isError, refetch } = useInbox(100);
  const [filter, setFilter] = useState<'all' | InboxSource>('all');

  const items = useMemo(
    () => (data ?? []).filter((i) => filter === 'all' || i.source === filter),
    [data, filter],
  );

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: data?.length ?? 0 };
    (data ?? []).forEach((i) => { c[i.source] = (c[i.source] ?? 0) + 1; });
    return c;
  }, [data]);

  return (
    <div className="container mx-auto p-4 md:p-6 max-w-4xl">
      <div className="flex items-center gap-2 mb-4">
        <Button variant="ghost" size="icon" onClick={() => navigate(-1)} aria-label="Back">
          <ArrowLeft className="h-4 w-4" />
        </Button>
        <div className="flex-1">
          <h1 className="text-2xl font-semibold tracking-tight">Next on your plate</h1>
          <p className="text-sm text-muted-foreground">
            One feed across journeys, tasks, agent alerts, billing and aligners.
          </p>
        </div>
      </div>

      <div className="flex items-center gap-2 mb-4 overflow-x-auto pb-1">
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
                <Icon className="h-3.5 w-3.5" /> {meta.label}
                <Badge variant="secondary" className="h-4 px-1.5 text-[10px]">{n}</Badge>
              </ToggleGroupItem>
            );
          })}
        </ToggleGroup>
      </div>

      {isLoading ? (
        <div className="space-y-2">
          {Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} className="h-20 w-full" />
          ))}
        </div>
      ) : isError ? (
        <Card>
          <CardContent className="p-6 text-center space-y-2">
            <AlertTriangle className="h-6 w-6 text-destructive mx-auto" />
            <p className="text-sm">Couldn't load your inbox.</p>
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
            const meta = SOURCE_META[item.source];
            const Icon = meta.icon;
            return (
              <Card
                key={`${item.source}-${item.ref_id}`}
                className={`border-l-4 ${SEVERITY_TINT[item.severity]} hover:shadow-sm transition cursor-pointer`}
                onClick={() => navigate(item.link)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => { if (e.key === 'Enter') navigate(item.link); }}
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
