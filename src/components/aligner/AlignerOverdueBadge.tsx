/**
 * AlignerOverdueBadge — pulsing alert when a patient has at least one active
 * aligner treatment with an unconfirmed change whose `due_date` is in the
 * past. Cached for 60s, refreshes on realtime aligner_changes events.
 *
 * Use inline next to a patient name in kanban cards, inbox rows, or the
 * patient workbench header.
 */
import { useEffect, useRef, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { AlertTriangle } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';

interface Props {
  patientId: string;
  className?: string;
}

// Tiny in-module cache so multiple badges on the same screen share one query
const cache = new Map<string, { count: number; ts: number }>();
const TTL = 60_000;

export default function AlignerOverdueBadge({ patientId, className }: Props) {
  const [count, setCount] = useState<number>(() => cache.get(patientId)?.count ?? 0);
  const channelIdRef = useRef<string>(Math.random().toString(36).slice(2));

  useEffect(() => {
    let alive = true;
    const load = async () => {
      const cached = cache.get(patientId);
      if (cached && Date.now() - cached.ts < TTL) { setCount(cached.count); return; }
      const { data: treatments } = await supabase
        .from('aligner_treatments')
        .select('id')
        .eq('patient_id', patientId)
        .eq('status', 'active');
      const ids = (treatments ?? []).map((t: { id: string }) => t.id);
      if (ids.length === 0) {
        cache.set(patientId, { count: 0, ts: Date.now() });
        if (alive) setCount(0);
        return;
      }
      const today = new Date().toISOString().slice(0, 10);
      const { count: c } = await supabase
        .from('aligner_changes')
        .select('id', { head: true, count: 'exact' })
        .in('treatment_id', ids)
        .lt('due_date', today)
        .is('confirmed_at', null);
      const next = c ?? 0;
      cache.set(patientId, { count: next, ts: Date.now() });
      if (alive) setCount(next);
    };
    load();

    const ch = supabase
      .channel(`aligner-overdue-${patientId}-${channelIdRef.current}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'aligner_changes' }, () => {
        cache.delete(patientId);
        load();
      })
      .subscribe();

    return () => { alive = false; supabase.removeChannel(ch); };
  }, [patientId]);

  if (count === 0) return null;
  return (
    <Badge
      variant="outline"
      className={`gap-1 text-[10px] font-normal border-destructive/30 text-destructive dark:text-destructive bg-destructive/10 dark:bg-destructive ${className ?? ''}`}
      title={`${count} aligner stage${count === 1 ? '' : 's'} overdue`}
    >
      <span className="relative flex h-1.5 w-1.5">
        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-destructive/10 opacity-75" />
        <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-destructive" />
      </span>
      <AlertTriangle className="h-2.5 w-2.5" /> {count} overdue
    </Badge>
  );
}
