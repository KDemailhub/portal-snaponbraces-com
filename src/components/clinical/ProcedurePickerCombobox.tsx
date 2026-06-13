/**
 * ProcedurePickerCombobox — live-search picker for CDT procedure presets.
 *
 * Replaces the previous fixed `<Select>` (which only listed the first ~30
 * items at a time and made it impossible to find a code without scrolling).
 *
 * Uses the shadcn Command primitive (cmdk) for:
 *   - instant fuzzy filter across name, CDT code and specialty group label
 *   - grouping by specialty with a colour dot for visual scanning
 *   - keyboard navigation and accessible roles
 */
import React, { useMemo, useState } from 'react';
import {
  Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList,
} from '@/components/ui/command';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Button } from '@/components/ui/button';
import { Check, ChevronsUpDown, Search } from 'lucide-react';
import { cn } from '@/lib/utils';
import { SPECIALTIES, specialtyColor, specialtyLabel } from '@/lib/specialty-colors';

export interface ProcedurePresetOption {
  id: string;
  name: string;
  code: string | null;
  unit_price: number | null;
  specialty_group?: string | null;
}

interface Props {
  options: ProcedurePresetOption[];
  value: string;                              // selected preset id
  onSelect: (preset: ProcedurePresetOption) => void;
  disabled?: boolean;
  placeholder?: string;
  triggerClassName?: string;
  currency?: string;
}

const SPECIALTY_ORDER = SPECIALTIES.map((s) => s.code);
const OTHER_KEY = 'other';

const ProcedurePickerCombobox: React.FC<Props> = ({
  options, value, onSelect, disabled, placeholder = 'Pick from catalog…', triggerClassName, currency = '$',
}) => {
  const [open, setOpen] = useState(false);

  const selected = useMemo(() => options.find((o) => o.id === value), [options, value]);

  const grouped = useMemo(() => {
    const map = new Map<string, ProcedurePresetOption[]>();
    options.forEach((o) => {
      const key = o.specialty_group || OTHER_KEY;
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(o);
    });
    // sort each bucket by code then name
    map.forEach((arr) => arr.sort((a, b) => (a.code || '').localeCompare(b.code || '') || a.name.localeCompare(b.name)));
    // ordered list of [key, label, color, items]
    const out: Array<{ key: string; label: string; color?: string; items: ProcedurePresetOption[] }> = [];
    for (const key of SPECIALTY_ORDER) {
      const items = map.get(key);
      if (items?.length) out.push({ key, label: specialtyLabel(key) || key, color: specialtyColor(key), items });
    }
    const other = map.get(OTHER_KEY);
    if (other?.length) out.push({ key: OTHER_KEY, label: 'Other', items: other });
    return out;
  }, [options]);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          role="combobox"
          disabled={disabled}
          className={cn('h-8 justify-between text-xs font-normal w-full', triggerClassName)}
        >
          {selected ? (
            <span className="flex items-center gap-2 truncate">
              {selected.specialty_group && (
                <span
                  className="inline-block h-2 w-2 rounded-full shrink-0"
                  style={{ backgroundColor: specialtyColor(selected.specialty_group) }}
                />
              )}
              <span className="truncate">{selected.name}</span>
              {selected.code && <span className="text-muted-foreground">· {selected.code}</span>}
            </span>
          ) : (
            <span className="text-muted-foreground flex items-center gap-1"><Search className="w-3 h-3" />{placeholder}</span>
          )}
          <ChevronsUpDown className="ml-2 h-3.5 w-3.5 opacity-50 shrink-0" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[min(560px,calc(100vw-2rem))] p-0" align="start">
        <Command
          filter={(itemValue, search) => {
            // itemValue is "id|code|name|specialty" — searchable as a single string
            return itemValue.toLowerCase().includes(search.toLowerCase()) ? 1 : 0;
          }}
        >
          <CommandInput placeholder="Search by name, CDT code or specialty…" className="h-9" />
          <CommandList className="max-h-80">
            <CommandEmpty>No procedure matches.</CommandEmpty>
            {grouped.map((group) => (
              <CommandGroup
                key={group.key}
                heading={
                  <span className="flex items-center gap-1.5 text-[10px] uppercase tracking-wide">
                    {group.color && <span className="inline-block h-2 w-2 rounded-full" style={{ backgroundColor: group.color }} />}
                    {group.label}
                  </span>
                }
              >
                {group.items.map((item) => {
                  const codeStr = item.code || '';
                  const searchKey = `${item.id}|${codeStr}|${item.name}|${group.label}`;
                  const isSelected = item.id === value;
                  return (
                    <CommandItem
                      key={item.id}
                      value={searchKey}
                      onSelect={() => { onSelect(item); setOpen(false); }}
                      className="text-xs"
                    >
                      <Check className={cn('mr-2 h-3 w-3', isSelected ? 'opacity-100' : 'opacity-0')} />
                      <span className="flex-1 truncate">{item.name}</span>
                      {codeStr && <span className="text-muted-foreground mx-2 text-[10px]">{codeStr}</span>}
                      {item.unit_price != null && (
                        <span className="text-muted-foreground tabular-nums">{currency}{Number(item.unit_price).toLocaleString()}</span>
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
  );
};

export default ProcedurePickerCombobox;