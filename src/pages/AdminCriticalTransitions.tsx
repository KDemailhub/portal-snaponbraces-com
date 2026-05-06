/**
 * AdminCriticalTransitions — read-only ledger of every state transition that
 * required a reason (paused, cancelled, void, returned, no-show, backward
 * kanban moves, etc.). Source: communications rows of type='state_change'
 * (written by the `log_state_change` SECURITY DEFINER RPC).
 */
import { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Loader2, ShieldAlert } from 'lucide-react';
import { formatDate } from '@/lib/utils';
import RelationalChip from '@/components/RelationalChip';
import type { EntityType } from '@/hooks/useRelationalNav';

interface Row {
  id: string;
  subject: string | null;
  message: string | null;
  related_id: string | null;
  related_type: string | null;
  case_id: string | null;
  sender_name: string | null;
  created_at: string;
}

const TYPE_TO_ENTITY: Record<string, EntityType> = {
  aligner_treatment: 'aligner',
  production_job: 'production_job',
  treatment_plan: 'plan',
  invoice: 'invoice',
  appointment: 'appointment',
  case_request: 'case',
  consent: 'consent',
  phase: 'phase',
};

export default function AdminCriticalTransitions() {
  useDocumentTitle('Critical Transitions · Admin');
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState<string>('all');

  useEffect(() => {
    (async () => {
      const { data } = await supabase
        .from('communications')
        .select('id, subject, message, related_id, related_type, case_id, sender_name, created_at')
        .eq('type', 'state_change')
        .order('created_at', { ascending: false })
        .limit(500);
      setRows((data ?? []) as Row[]);
      setLoading(false);
    })();
  }, []);

  const types = useMemo(() => {
    const s = new Set<string>();
    rows.forEach((r) => r.related_type && s.add(r.related_type));
    return Array.from(s).sort();
  }, [rows]);

  const filtered = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return rows.filter((r) => {
      if (typeFilter !== 'all' && r.related_type !== typeFilter) return false;
      if (!q) return true;
      return (
        (r.subject ?? '').toLowerCase().includes(q) ||
        (r.message ?? '').toLowerCase().includes(q) ||
        (r.sender_name ?? '').toLowerCase().includes(q)
      );
    });
  }, [rows, filter, typeFilter]);

  return (
    <div className="container max-w-6xl py-6 space-y-4">
      <header className="flex items-center gap-3">
        <ShieldAlert className="w-6 h-6 text-warning" />
        <div>
          <h1 className="text-2xl font-bold">Critical Transitions</h1>
          <p className="text-xs text-muted-foreground">
            Every reasoned state change in the system — pauses, cancellations, voids, returns, no-shows, and backward kanban moves.
          </p>
        </div>
      </header>

      <div className="flex flex-wrap gap-2 items-center">
        <Input
          className="max-w-sm"
          placeholder="Search subject, reason, or actor…"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
        <select
          className="border rounded-md h-9 px-2 text-sm bg-background"
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
        >
          <option value="all">All entities</option>
          {types.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
        <span className="text-xs text-muted-foreground">{filtered.length} of {rows.length}</span>
      </div>

      <Card className="p-0 overflow-hidden">
        {loading ? (
          <div className="flex justify-center py-16"><Loader2 className="w-6 h-6 animate-spin text-primary" /></div>
        ) : filtered.length === 0 ? (
          <p className="text-center text-xs text-muted-foreground py-12">No transitions match.</p>
        ) : (
          <ul className="divide-y">
            {filtered.map((r) => {
              const ent = r.related_type ? TYPE_TO_ENTITY[r.related_type] : undefined;
              return (
                <li key={r.id} className="px-4 py-3 text-sm space-y-1">
                  <div className="flex items-start justify-between gap-2">
                    <p className="font-medium">{r.subject ?? r.related_type}</p>
                    <span className="text-[10px] text-muted-foreground shrink-0">{formatDate(r.created_at)}</span>
                  </div>
                  {r.message && (
                    <p className="text-xs text-muted-foreground whitespace-pre-wrap">{r.message}</p>
                  )}
                  <div className="flex flex-wrap gap-1.5 items-center text-[10px] text-muted-foreground">
                    {r.related_type && <Badge variant="outline" className="h-4 text-[9px]">{r.related_type}</Badge>}
                    {r.sender_name && <span>by {r.sender_name}</span>}
                    {r.case_id && <RelationalChip type="patient" id={r.case_id} label="Project" />}
                    {ent && r.related_id && <RelationalChip type={ent} id={r.related_id} label={r.related_type ?? ent} />}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </div>
  );
}
