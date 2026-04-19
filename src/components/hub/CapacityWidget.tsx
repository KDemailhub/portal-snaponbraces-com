/**
 * CapacityWidget — fetches live production_jobs counts per assignee and renders the heatmap.
 */
import { useEffect, useState } from 'react';
import { CapacityHeatmap } from '@/components/agentic/CapacityHeatmap';
import { supabase } from '@/integrations/supabase/client';
import type { WidgetProps } from '@/lib/intent-registry';

interface Cell { label: string; count: number; capacity: number }
const DEFAULT_CAPACITY = 8;

export default function CapacityWidget(_props: WidgetProps) {
  const [data, setData] = useState<Cell[]>([]);

  useEffect(() => {
    (async () => {
      const { data: jobs } = await supabase
        .from('production_jobs')
        .select('assigned_designer, assigned_technician, status, is_deleted')
        .eq('is_deleted', false)
        .neq('status', 'completed');
      const tally = new Map<string, number>();
      (jobs ?? []).forEach((j: any) => {
        const id = j.assigned_designer || j.assigned_technician || 'unassigned';
        tally.set(id, (tally.get(id) ?? 0) + 1);
      });
      setData(Array.from(tally.entries()).map(([label, count]) => ({
        label: label === 'unassigned' ? 'Unassigned' : label.slice(0, 8),
        count,
        capacity: DEFAULT_CAPACITY,
      })));
    })();
  }, []);

  return (
    <div>
      <h3 className="text-sm font-medium mb-2">Production Capacity</h3>
      <CapacityHeatmap data={data} />
    </div>
  );
}
