/**
 * AssetCheckWidget — surfaces low-stock count and routes to inventory.
 */
import { useEffect, useState } from 'react';
import { useNavigate } from '@/lib/router-compat';
import { Button } from '@/components/ui/button';
import { supabase } from '@/integrations/supabase/client';
import type { WidgetProps } from '@/lib/intent-registry';

export default function AssetCheckWidget({ onDone }: WidgetProps) {
  const navigate = useNavigate();
  const [low, setLow] = useState<number | null>(null);

  useEffect(() => {
    (async () => {
      const { data } = await supabase
        .from('inventory_items')
        .select('id, current_stock, min_stock')
        .eq('is_deleted', false);
      const n = (data ?? []).filter((i: any) => (i.current_stock ?? 0) <= (i.min_stock ?? 0)).length;
      setLow(n);
    })();
  }, []);

  return (
    <div className="space-y-3">
      <div className="text-sm">
        Items at or below minimum stock: <strong>{low ?? '…'}</strong>
      </div>
      <div className="flex justify-end gap-2">
        <Button variant="outline" onClick={onDone}>Close</Button>
        <Button onClick={() => { navigate('/inventory'); onDone?.(); }}>Open inventory</Button>
      </div>
    </div>
  );
}
