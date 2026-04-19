/**
 * CapacityWidget — wraps the existing CapacityHeatmap inside a projected card.
 */
import { CapacityHeatmap } from '@/components/agentic/CapacityHeatmap';
import type { WidgetProps } from '@/lib/intent-registry';

export default function CapacityWidget(_props: WidgetProps) {
  return (
    <div>
      <h3 className="text-sm font-medium mb-2">Production Capacity</h3>
      <CapacityHeatmap />
    </div>
  );
}
