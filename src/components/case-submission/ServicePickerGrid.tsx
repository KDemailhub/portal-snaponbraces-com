/**
 * ServicePickerGrid — chip-card grid of `request_type` presets, grouped by
 * subcategory ("Orthodontic services" / "Dental lab services" / Other).
 *
 * Selecting a card adds the service to `selectedRequestTypes`; tapping again
 * removes it. Per-card qty stepper updates qty in place. The base unit price
 * shows as a badge for transparency. Pure presentation — all state changes
 * are routed through callbacks so CaseSubmission remains the source of truth.
 */
import React, { useMemo } from 'react';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Plus, Minus, Check } from 'lucide-react';
import type { Preset } from '@/types';
import { cn } from '@/lib/utils';

export interface SelectedService {
  id: string;
  presetId: string;
  name: string;
  qty: number;
  fee: number;
}

interface Props {
  presets: Preset[];
  selected: SelectedService[];
  onToggle: (preset: Preset) => void;
  onQtyChange: (id: string, qty: number) => void;
  currency?: string;
}

const ServicePickerGrid: React.FC<Props> = ({ presets, selected, onToggle, onQtyChange, currency = 'USD' }) => {
  const groups = useMemo(() => {
    const requestTypes = presets.filter(
      (p) => p.category === 'request_type' && p.name && (p.unit_price ?? p.fee_usd) != null,
    );
    const map = new Map<string, Preset[]>();
    requestTypes.forEach((p) => {
      const key = (p as any).subcategory || 'Other services';
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(p);
    });
    return Array.from(map.entries()).sort(([a], [b]) => a.localeCompare(b));
  }, [presets]);

  const selectedByPresetId = useMemo(() => {
    const map = new Map<string, SelectedService>();
    selected.forEach((s) => { if (s.presetId) map.set(s.presetId, s); });
    return map;
  }, [selected]);

  if (groups.length === 0) {
    return (
      <p className="text-xs text-muted-foreground italic">
        No service presets configured. Visit Settings → Presets to add request types.
      </p>
    );
  }

  return (
    <div className="space-y-4">
      {groups.map(([group, items]) => (
        <div key={group} className="space-y-2">
          <div className="flex items-center gap-2">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{group}</h4>
            <Badge variant="outline" className="text-[10px] h-5">{items.length}</Badge>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
            {items.map((p) => {
              const sel = selectedByPresetId.get(p.id);
              const isSelected = !!sel;
              const baseRate = p.unit_price ?? p.fee_usd ?? 0;
              return (
                <Card
                  key={p.id}
                  className={cn(
                    'p-2.5 cursor-pointer transition-all border-2 relative',
                    isSelected
                      ? 'border-primary bg-primary/5 shadow-sm'
                      : 'border-border/50 hover:border-primary/40 hover:bg-muted/30',
                  )}
                  onClick={() => !isSelected && onToggle(p)}
                >
                  {isSelected && (
                    <div className="absolute top-1 right-1 w-4 h-4 rounded-full bg-primary flex items-center justify-center">
                      <Check className="w-2.5 h-2.5 text-primary-foreground" />
                    </div>
                  )}
                  <div className="space-y-1.5">
                    <div className="font-medium text-xs leading-tight pr-4">{p.name}</div>
                    <div className="flex items-center gap-1 flex-wrap">
                      <Badge variant="secondary" className="text-[9px] h-4 px-1">
                        {currency} {baseRate}
                      </Badge>
                      {p.unit && p.unit.length < 12 && (
                        <span className="text-[9px] text-muted-foreground">/ {p.unit}</span>
                      )}
                    </div>
                    {isSelected && sel && (
                      <div
                        className="flex items-center gap-1 pt-1 border-t border-border/40"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <Button
                          variant="ghost" size="icon" className="h-5 w-5 shrink-0"
                          onClick={() => onQtyChange(sel.id, Math.max(1, sel.qty - 1))}
                        >
                          <Minus className="w-2.5 h-2.5" />
                        </Button>
                        <span className="text-[10px] font-medium flex-1 text-center">Qty {sel.qty}</span>
                        <Button
                          variant="ghost" size="icon" className="h-5 w-5 shrink-0"
                          onClick={() => onQtyChange(sel.id, sel.qty + 1)}
                        >
                          <Plus className="w-2.5 h-2.5" />
                        </Button>
                        <Button
                          variant="ghost" size="icon" className="h-5 w-5 shrink-0 text-destructive"
                          onClick={() => onToggle(p)}
                        >
                          <Check className="w-2.5 h-2.5 rotate-45" />
                        </Button>
                      </div>
                    )}
                  </div>
                </Card>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
};

export default ServicePickerGrid;
