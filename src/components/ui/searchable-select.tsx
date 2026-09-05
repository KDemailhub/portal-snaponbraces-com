/**
 * SearchableSelect — THE one searchable dropdown for the whole application.
 *
 * Rule (enforced by scripts/lint-searchable-select.mjs): any dropdown with more
 * than 8 options, or whose options come from live data, uses this component.
 * Short fixed lists keep the plain shadcn <Select> — search on a 4-item list is
 * noise.
 *
 * Presentation only. It is a drop-in for <Select value onValueChange>: same
 * selected value, same saved value, same validation behaviour. It does not
 * transform, sort away or filter out options; the search box only narrows what
 * is *displayed*.
 *
 *   <SearchableSelect
 *     value={eventType}
 *     onValueChange={setEventType}
 *     options={events.map((e) => ({ value: e.key, label: e.label, hint: e.count }))}
 *     placeholder="Pick an event"
 *   />
 */
import * as React from 'react';
import { Check, ChevronsUpDown, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList,
} from '@/components/ui/command';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';

export interface SearchableOption {
  value: string;
  label: string;
  /** Optional right-aligned secondary text (count, code, status). */
  hint?: string;
  /** Optional group heading; options sharing a group are listed together. */
  group?: string;
  /** Extra words that should match the search (codes, aliases). */
  keywords?: string;
  disabled?: boolean;
}

export interface SearchableSelectProps {
  value?: string | null;
  onValueChange: (value: string) => void;
  options: SearchableOption[];
  placeholder?: string;
  searchPlaceholder?: string;
  emptyText?: string;
  disabled?: boolean;
  /** Applied to the trigger button, so existing sizing classes carry over. */
  className?: string;
  contentClassName?: string;
  align?: 'start' | 'center' | 'end';
  id?: string;
  'aria-label'?: string;
}

export function SearchableSelect({
  value,
  onValueChange,
  options,
  placeholder = 'Select…',
  searchPlaceholder = 'Type to search…',
  emptyText = 'No matches.',
  disabled,
  className,
  contentClassName,
  align = 'start',
  id,
  ...rest
}: SearchableSelectProps) {
  const [open, setOpen] = React.useState(false);
  const selected = React.useMemo(
    () => options.find((o) => o.value === value) ?? null,
    [options, value],
  );

  // Preserve author order inside each group; ungrouped options come first.
  const groups = React.useMemo(() => {
    const map = new Map<string, SearchableOption[]>();
    for (const o of options) {
      const key = o.group ?? '';
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(o);
    }
    return Array.from(map.entries());
  }, [options]);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          id={id}
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          aria-label={rest['aria-label'] ?? placeholder}
          disabled={disabled}
          className={cn(
            'w-full justify-between gap-2 font-normal',
            !selected && 'text-muted-foreground',
            className,
          )}
        >
          <span className="truncate text-left">{selected ? selected.label : placeholder}</span>
          <ChevronsUpDown className="h-4 w-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align={align}
        sideOffset={4}
        className={cn('p-0 w-[calc(100vw-2rem)] sm:w-[var(--radix-popover-trigger-width)] sm:min-w-[240px]', contentClassName)}
      >
        <Command
          filter={(itemValue, search, keywords) => {
            const haystack = `${itemValue} ${(keywords ?? []).join(' ')}`.toLowerCase();
            return haystack.includes(search.toLowerCase()) ? 1 : 0;
          }}
        >
          <div className="flex items-center border-b px-3">
            <Search className="mr-2 h-4 w-4 shrink-0 opacity-50" />
            <CommandInput
              placeholder={searchPlaceholder}
              className="h-10 border-0 focus:ring-0"
              autoFocus
            />
          </div>
          <CommandList className="max-h-[50vh]">
            <CommandEmpty>{emptyText}</CommandEmpty>
            {groups.map(([group, items]) => (
              <CommandGroup key={group || '_'} heading={group || undefined}>
                {items.map((o) => (
                  <CommandItem
                    key={o.value}
                    value={o.label}
                    keywords={[o.value, o.keywords ?? '', o.hint ?? '']}
                    disabled={o.disabled}
                    onSelect={() => {
                      if (o.disabled) return;
                      onValueChange(o.value);
                      setOpen(false);
                    }}
                    className="gap-2"
                  >
                    <Check
                      className={cn(
                        'h-4 w-4 shrink-0',
                        o.value === value ? 'opacity-100' : 'opacity-0',
                      )}
                    />
                    <span className="flex-1 truncate">{o.label}</span>
                    {o.hint && (
                      <span className="text-[11px] text-muted-foreground shrink-0">{o.hint}</span>
                    )}
                  </CommandItem>
                ))}
              </CommandGroup>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

export default SearchableSelect;
