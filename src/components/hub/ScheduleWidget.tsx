/**
 * ScheduleWidget — shows today's appointment count and routes to /appointments.
 */
import { useEffect, useState } from 'react';
import { useNavigate } from '@/lib/router-compat';
import { Button } from '@/components/ui/button';
import { supabase } from '@/integrations/supabase/client';
import type { WidgetProps } from '@/lib/intent-registry';

export default function ScheduleWidget({ onDone }: WidgetProps) {
  const navigate = useNavigate();
  const [count, setCount] = useState<number | null>(null);

  useEffect(() => {
    (async () => {
      const today = new Date().toISOString().slice(0, 10);
      const { count: c } = await supabase
        .from('appointments')
        .select('id', { count: 'exact', head: true })
        .eq('appointment_date', today)
        .eq('is_deleted', false);
      setCount(c ?? 0);
    })();
  }, []);

  return (
    <div className="space-y-3">
      <div className="text-sm">
        Today's schedule: <strong>{count ?? '…'}</strong> appointment(s).
      </div>
      <div className="flex justify-end gap-2">
        <Button variant="outline" onClick={onDone}>Close</Button>
        <Button onClick={() => { navigate('/appointments'); onDone?.(); }}>Open calendar</Button>
      </div>
    </div>
  );
}
