/**
 * RecordHistoryPanel — read-only "who changed what, when" for one record.
 *
 * Merges the two trails already recorded by the app:
 *   • edit_history — field-level edits
 *   • audit_logs   — state changes and privileged actions
 *
 * Nothing here writes, and both tables are RLS-scoped, so a user only sees the
 * history they were already allowed to read.
 */
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { History, Loader2 } from 'lucide-react';
import { formatProjectDateTime } from '@/lib/format';

interface Entry {
  id: string;
  at: string;
  who: string;
  what: string;
  detail?: string | null;
  kind: 'edit' | 'audit';
}

export default function RecordHistoryPanel({
  entityType,
  entityId,
  className,
}: { entityType: string; entityId: string; className?: string }) {
  const { data, isLoading } = useQuery({
    queryKey: ['record-history', entityType, entityId],
    enabled: !!entityId,
    staleTime: 30_000,
    queryFn: async (): Promise<Entry[]> => {
      const [edits, audits] = await Promise.all([
        supabase.from('edit_history').select('id, field_name, old_value, new_value, edited_by, edited_at')
          .eq('entity_type', entityType).eq('entity_id', entityId)
          .order('edited_at', { ascending: false }).limit(50),
        supabase.from('audit_logs').select('id, action, user_id, user_name, created_at, details, old_value, new_value')
          .eq('target_type', entityType).eq('target_id', entityId)
          .order('created_at', { ascending: false }).limit(50),
      ]);

      const actorIds = [
        ...(edits.data ?? []).map((e: any) => e.edited_by),
        ...(audits.data ?? []).map((a: any) => a.user_id),
      ].filter(Boolean);
      const names: Record<string, string> = {};
      if (actorIds.length) {
        const { data: profiles } = await supabase
          .from('profiles_public').select('user_id, display_name').in('user_id', [...new Set(actorIds)]).limit(500);
        for (const p of profiles ?? []) if (p.user_id) names[p.user_id] = p.display_name || 'Unknown';
      }

      const rows: Entry[] = [
        ...(edits.data ?? []).map((e: any) => ({
          id: `e-${e.id}`, at: e.edited_at, kind: 'edit' as const,
          who: names[e.edited_by] || 'Unknown',
          what: `Changed ${String(e.field_name || 'field').replace(/_/g, ' ')}`,
          detail: `${e.old_value ?? '—'} → ${e.new_value ?? '—'}`,
        })),
        ...(audits.data ?? []).map((a: any) => ({
          id: `a-${a.id}`, at: a.created_at, kind: 'audit' as const,
          who: names[a.user_id] || a.user_name || 'System',
          what: String(a.action || 'action').replace(/_/g, ' '),
          detail: a.old_value || a.new_value
            ? `${a.old_value ?? '—'} → ${a.new_value ?? '—'}`
            : (typeof a.details === 'string' ? a.details : a.details?.note ?? null),
        })),
      ].sort((x, y) => new Date(y.at).getTime() - new Date(x.at).getTime());

      return rows.slice(0, 80);
    },
  });

  return (
    <Card className={`p-4 space-y-3 ${className ?? ''}`}>
      <div className="flex items-center gap-2">
        <History className="h-4 w-4 text-muted-foreground" />
        <h3 className="text-sm font-semibold">History</h3>
      </div>
      {isLoading && (
        <p className="flex items-center gap-2 text-xs text-muted-foreground">
          <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading history…
        </p>
      )}
      {!isLoading && (data?.length ?? 0) === 0 && (
        <p className="text-xs text-muted-foreground">No recorded changes yet.</p>
      )}
      <ol className="space-y-2">
        {(data ?? []).map((e) => (
          <li key={e.id} className="rounded-md border bg-muted/20 px-3 py-2 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium capitalize">{e.what}</span>
              <Badge variant="outline" className="text-[9px] shrink-0">{e.kind === 'edit' ? 'edit' : 'event'}</Badge>
            </div>
            {e.detail && <p className="text-muted-foreground mt-0.5 break-words">{e.detail}</p>}
            <p className="text-[10px] text-muted-foreground mt-0.5">
              {e.who} · {e.at ? formatProjectDateTime(e.at) : '—'}
            </p>
          </li>
        ))}
      </ol>
    </Card>
  );
}