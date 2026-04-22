/**
 * ServicePickerCombobox — single live-search dropdown that replaces the older
 * chip-card grid (`ServicePickerGrid`). Lists every `request_type` preset
 * grouped by subcategory, filterable by name / item code / subcategory, and
 * keyboard-navigable via the shadcn Command primitive.
 *
 * Selecting a service appends one item card; selecting the same service again
 * is a no-op (use the per-item Duplicate button to add a second instance).
 */
import React, { useMemo, useState } from 'react';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Search, Plus, Check, ListFilter } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { Preset } from '@/types';
import { getItemSpec } from '@/lib/item-spec';

interface Props {
  presets: Preset[];
  /** preset.id values currently in the items list (to mark as added). */
  selectedPresetIds: string[];
  onPick: (preset: Preset) => void;
  currency?: string;
  disabled?: boolean;
}

const ServicePickerCombobox: React.FC<Props> = ({ presets, selectedPresetIds, onPick, currency = 'USD', disabled }) => {
  const [open, setOpen] = useState(false);

  const services = useMemo(() => {
    return presets.filter((p) => p.category === 'request_type' && p.name);
  }, [presets]);

  const groups = useMemo(() => {
    const map = new Map<string, Preset[]>();
    services.forEach((p) => {
      const key = (p as any).subcategory || 'Other services';
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(p);
    });
    return Array.from(map.entries()).sort(([a], [b]) => a.localeCompare(b));
  }, [services]);

  const selectedSet = useMemo(() => new Set(selectedPresetIds), [selectedPresetIds]);

  const handlePick = (preset: Preset) => {
    onPick(preset);
    setOpen(false);
  };

  return (
    <div className="flex flex-col sm:flex-row gap-2">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="outline"
            disabled={disabled}
            className="flex-1 justify-between gap-2 h-10 text-sm font-normal"
          >
            <span className="flex items-center gap-2 text-muted-foreground">
              <Search className="w-4 h-4" />
              Search services — aligners, crown, ipr…
            </span>
            <Plus className="w-4 h-4 text-primary shrink-0" />
          </Button>
        </PopoverTrigger>
        <PopoverContent
          className="p-0 w-[calc(100vw-2rem)] sm:w-[420px]"
          align="start"
          sideOffset={4}
        >
          <Command>
            <CommandInput placeholder="Type to search…" autoFocus />
            <CommandList className="max-h-[60vh]">
              <CommandEmpty>No services found.</CommandEmpty>
              {groups.map(([group, items]) => (
                <CommandGroup key={group} heading={group}>
                  {items.map((p) => {
                    const spec = getItemSpec(p);
                    const isSelected = selectedSet.has(p.id);
                    const baseRate = p.unit_price ?? p.fee_usd ?? 0;
                    const keywords = [p.name, spec.code, spec.subcategory, spec.group].filter(Boolean) as string[];
                    return (
                      <CommandItem
                        key={p.id}
                        value={`${p.name} ${keywords.join(' ')}`}
                        onSelect={() => handlePick(p)}
                        className="flex items-center gap-2 cursor-pointer"
                      >
                        <span className={cn('w-4 h-4 shrink-0 flex items-center justify-center rounded border', isSelected ? 'border-primary bg-primary text-primary-foreground' : 'border-border')}>
                          {isSelected && <Check className="w-3 h-3" />}
                        </span>
                        <span className="flex-1 truncate text-sm">{p.name}</span>
                        <Badge variant="secondary" className="text-[10px] h-5 px-1 tabular-nums">
                          {currency} {baseRate}
                        </Badge>
                        {spec.billing.unit && spec.billing.unit !== 'unit' && (
                          <span className="text-[10px] text-muted-foreground hidden sm:inline">
                            / {spec.billing.unit}
                          </span>
                        )}
                      </CommandItem>
                    );
                  })}
                </CommandGroup>
              ))}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>

      {selectedSet.size > 0 && (
        <Badge variant="outline" className="self-center text-[11px] h-7 gap-1">
          <ListFilter className="w-3 h-3" />
          {selectedSet.size} added
        </Badge>
      )}
    </div>
  );
};

export default ServicePickerCombobox;
