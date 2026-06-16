/**
 * usePresetsLive — shared realtime hook for any consumer that picks from the
 * presets / inventory_items / consent_templates tables (Inventory, Plan
 * Editor, Invoice editor, BOM dialog, file tagger, Kanban, etc.).
 *
 * Why a hook? Every consumer used to spin up its own postgres_changes
 * subscription, which (a) duplicated reconnects on every render and (b) made
 * it easy to forget the teardown. This hook returns a `tick` that bumps
 * whenever a row changes for the requested kind — drop it into a query key
 * or effect dep array to auto-refresh.
 */
import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';

type Source = 'presets' | 'inventory_items' | 'consent_templates';

/**
 * @param source which table to listen to.
 * @param filterType optional `presets.type` filter (e.g. 'procedure') — when
 *   provided the tick only bumps for rows of that type (best-effort: postgres
 *   filters on UPDATE/INSERT only, DELETE always bumps).
 */
export function usePresetsLive(source: Source, filterType?: string): number {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const ch = supabase
      .channel(`live-${source}-${filterType || 'all'}-${Math.random().toString(36).slice(2, 8)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: source }, (payload: any) => {
        if (filterType && source === 'presets') {
          const t = payload?.new?.type ?? payload?.old?.type;
          if (t && t !== filterType) return;
        }
        setTick((n) => n + 1);
      })
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [source, filterType]);
  return tick;
}