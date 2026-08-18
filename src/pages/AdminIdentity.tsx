import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from '@/lib/router-compat';
import { supabase } from '@/integrations/supabase/client';
import { PageHeader } from '@/components/layout/PageHeader';
import EntityMembershipCard from '@/components/admin/EntityMembershipCard';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { EmptyState } from '@/components/ui/empty-state';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { toast } from 'sonner';
import { CheckCircle2, Link2, RefreshCw, ShieldCheck, TriangleAlert } from 'lucide-react';
import WorkspaceSetupBanner from '@/components/WorkspaceSetupBanner';

type Health = {
  projects_total: number;
  projects_unlinked_clinic: number;
  projects_unlinked_doctor: number;
  projects_unlinked_lab: number;
  projects_unlinked_company: number;
  assignments_unlinked: number;
  appointments_unlinked: number;
  review_open: number;
  name_fallback_enabled: boolean;
};

type QueueRow = {
  id: string;
  kind: string;
  source_table: string;
  source_id: string;
  source_label: string | null;
  field: string;
  raw_value: string | null;
  reason: string;
  status: string;
  created_at: string;
};

type EntityOption = { id: string; entity_name: string; entity_type: string; city: string | null };

const FIELD_LABEL: Record<string, string> = {
  clinic_id: 'Clinic',
  doctor_id: 'Doctor',
  lab_id: 'Lab',
  company_id: 'Company',
  doctor_entity_id: 'Doctor',
  performed_by_entity_id: 'Performed by',
};

const SOURCE_LABEL: Record<string, string> = {
  patients: 'Project',
  case_requests: 'Case request',
  appointments: 'Appointment',
  procedure_records: 'Procedure',
};

function sourceLink(row: QueueRow): string | null {
  if (row.source_table === 'patients') return `/patients/${row.source_id}`;
  if (row.source_table === 'case_requests') return `/submitted-cases`;
  if (row.source_table === 'appointments') return `/calendar`;
  return null;
}

export default function AdminIdentity() {
  const [health, setHealth] = useState<Health | null>(null);
  const [queue, setQueue] = useState<QueueRow[]>([]);
  const [entities, setEntities] = useState<EntityOption[]>([]);
  const [choice, setChoice] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const [h, q, e] = await Promise.all([
      supabase.rpc('identity_health' as never),
      supabase
        .from('identity_review_queue')
        .select('id, kind, source_table, source_id, source_label, field, raw_value, reason, status, created_at')
        .eq('status', 'open')
        .order('created_at', { ascending: true })
        .limit(500),
      supabase
        .from('settings_entities')
        .select('id, entity_name, entity_type, city')
        .in('entity_type', ['clinic', 'doctor', 'lab', 'company'])
        .order('entity_name')
        .limit(1000),
    ]);
    if (h.error) toast.error(h.error.message);
    setHealth((h.data as unknown as Health) ?? null);
    setQueue((q.data as QueueRow[]) ?? []);
    setEntities(((e.data as EntityOption[]) ?? []).filter(x => !(x as unknown as { is_deleted?: boolean }).is_deleted));
    setLoading(false);
  }, []);

  useEffect(() => { void load(); }, [load]);

  const optionsFor = useCallback(
    (kind: string) => entities.filter(x => x.entity_type === kind),
    [entities],
  );

  const resolve = async (row: QueueRow) => {
    const entityId = choice[row.id];
    if (!entityId) { toast.error('Pick a record to link to first'); return; }
    setBusy(row.id);
    const { error } = await supabase.rpc('identity_resolve_review' as never, {
      _queue_id: row.id,
      _entity_id: entityId,
    } as never);
    setBusy(null);
    if (error) { toast.error(error.message); return; }
    toast.success('Linked');
    void load();
  };

  const ignore = async (row: QueueRow) => {
    setBusy(row.id);
    const { error } = await supabase
      .from('identity_review_queue')
      .update({ status: 'ignored', resolved_at: new Date().toISOString() } as never)
      .eq('id', row.id);
    setBusy(null);
    if (error) { toast.error(error.message); return; }
    void load();
  };

  const unlinkedTotal = useMemo(() => {
    if (!health) return 0;
    return (
      health.projects_unlinked_clinic +
      health.projects_unlinked_doctor +
      health.projects_unlinked_lab +
      health.projects_unlinked_company +
      health.assignments_unlinked +
      health.appointments_unlinked
    );
  }, [health]);

  return (
    <div className="space-y-4">
      <WorkspaceSetupBanner tab="identity" label="Identity Links" />
      <PageHeader
        title="Identity links"
        description="Every clinic, doctor and lab reference should point at a real record — not just a typed name."
        actions={
          <Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
            <RefreshCw className="h-4 w-4 mr-1.5" /> Refresh
          </Button>
        }
      />

      {loading && !health ? (
        <div className="grid gap-3 sm:grid-cols-3">
          <Skeleton className="h-24" /><Skeleton className="h-24" /><Skeleton className="h-24" />
        </div>
      ) : health ? (
        <div className="grid gap-3 sm:grid-cols-3">
          <Card className="p-4">
            <div className="text-xs text-muted-foreground">Unlinked references</div>
            <div className="text-2xl font-semibold mt-1">{unlinkedTotal}</div>
            <div className="text-xs text-muted-foreground mt-1">
              Projects {health.projects_unlinked_clinic + health.projects_unlinked_doctor + health.projects_unlinked_lab + health.projects_unlinked_company}
              {' · '}Assignments {health.assignments_unlinked}
              {' · '}Appointments {health.appointments_unlinked}
            </div>
          </Card>
          <Card className="p-4">
            <div className="text-xs text-muted-foreground">Waiting for review</div>
            <div className="text-2xl font-semibold mt-1">{health.review_open}</div>
            <div className="text-xs text-muted-foreground mt-1">{health.projects_total} projects total</div>
          </Card>
          <Card className="p-4">
            <div className="text-xs text-muted-foreground">Name matching</div>
            <div className="mt-1">
              {health.name_fallback_enabled ? (
                <Badge variant="outline" className="gap-1"><TriangleAlert className="h-3 w-3" /> Still on (transitional)</Badge>
              ) : (
                <Badge variant="outline" className="gap-1"><ShieldCheck className="h-3 w-3" /> Off — links only</Badge>
              )}
            </div>
            <div className="text-xs text-muted-foreground mt-2">
              Access still falls back to matching names while this is on. It can be switched off once the queue is clear.
            </div>
          </Card>
        </div>
      ) : null}

      <Card className="p-0 overflow-hidden">
        <div className="px-4 py-3 border-b flex items-center gap-2">
          <Link2 className="h-4 w-4 text-muted-foreground" />
          <div className="text-sm font-medium">Review queue</div>
          <Badge variant="secondary" className="ml-auto">{queue.length}</Badge>
        </div>

        {loading ? (
          <div className="p-4 space-y-2"><Skeleton className="h-12" /><Skeleton className="h-12" /></div>
        ) : queue.length === 0 ? (
          <EmptyState
            icon={CheckCircle2}
            title="Nothing to review"
            description="Every clinic, doctor and lab reference resolves to a real record."
          />
        ) : (
          <div className="divide-y">
            {queue.map(row => {
              const opts = optionsFor(row.kind);
              const link = sourceLink(row);
              return (
                <div key={row.id} className="p-4 flex flex-col gap-3 sm:flex-row sm:items-center">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="outline" className="text-xs">{SOURCE_LABEL[row.source_table] ?? row.source_table}</Badge>
                      <Badge variant="outline" className="text-xs">{FIELD_LABEL[row.field] ?? row.field}</Badge>
                      <Badge
                        variant="outline"
                        className={row.reason === 'ambiguous_match' ? 'text-xs border-warning/40' : 'text-xs border-destructive/40'}
                      >
                        {row.reason === 'ambiguous_match' ? 'More than one match' : 'No matching record'}
                      </Badge>
                    </div>
                    <div className="mt-1.5 text-sm font-medium truncate">
                      {link ? (
                        <Link to={link} className="hover:underline">{row.source_label || 'Untitled'}</Link>
                      ) : (
                        row.source_label || 'Untitled'
                      )}
                    </div>
                    <div className="text-xs text-muted-foreground truncate">Typed name: “{row.raw_value || '—'}”</div>
                  </div>

                  <div className="flex items-center gap-2 sm:w-[420px]">
                    <Select
                      value={choice[row.id] ?? ''}
                      onValueChange={v => setChoice(p => ({ ...p, [row.id]: v }))}
                    >
                      <SelectTrigger className="h-9 flex-1">
                        <SelectValue placeholder={`Link to a ${row.kind}…`} />
                      </SelectTrigger>
                      <SelectContent>
                        {opts.length === 0 ? (
                          <div className="px-2 py-1.5 text-xs text-muted-foreground">No {row.kind} records yet</div>
                        ) : (
                          opts.map(o => (
                            <SelectItem key={o.id} value={o.id}>
                              {o.entity_name}{o.city ? ` · ${o.city}` : ''}
                            </SelectItem>
                          ))
                        )}
                      </SelectContent>
                    </Select>
                    <Button size="sm" onClick={() => void resolve(row)} disabled={busy === row.id}>Link</Button>
                    <Button size="sm" variant="ghost" onClick={() => void ignore(row)} disabled={busy === row.id}>Ignore</Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      <EntityMembershipCard />
    </div>
  );
}
