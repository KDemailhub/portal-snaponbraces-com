/**
 * TermAutosuggest — input + dropdown for picking terminology presets.
 * Used by SectionedTermEditor and any module that wants a quick chip picker.
 */
import { useEffect, useRef, useState } from 'react';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useTerminology } from '@/hooks/useTerminology';
import { toPresetTag, type TerminologyScope, type TerminologyTerm, type PresetTag } from '@/lib/terminology';

interface Props {
  scope: TerminologyScope;
  section?: string | null;
  placeholder?: string;
  onAccept: (tag: PresetTag, term: TerminologyTerm) => void;
  disabled?: boolean;
  className?: string;
}

export default function TermAutosuggest({ scope, section, placeholder, onAccept, disabled, className }: Props) {
  const { enabled, search } = useTerminology(scope, section);
  const [value, setValue] = useState('');
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const results = enabled ? search(value, 8) : [];

  useEffect(() => { setHi(0); }, [value]);

  if (!enabled) return null;

  const accept = (t: TerminologyTerm) => {
    onAccept(toPresetTag(t), t);
    setValue('');
    setOpen(false);
    setTimeout(() => inputRef.current?.focus(), 0);
  };

  return (
    <Popover open={open && results.length > 0} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Input
          ref={inputRef}
          value={value}
          onChange={(e) => { setValue(e.target.value); setOpen(true); }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 120)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setHi((h) => Math.min(h + 1, results.length - 1)); }
            else if (e.key === 'ArrowUp') { e.preventDefault(); setHi((h) => Math.max(h - 1, 0)); }
            else if ((e.key === 'Enter' || e.key === 'Tab') && results[hi]) {
              e.preventDefault();
              accept(results[hi]);
            } else if (e.key === 'Escape') {
              setOpen(false);
            }
          }}
          placeholder={placeholder ?? 'Add term…'}
          disabled={disabled}
          className={`h-8 text-xs ${className ?? ''}`}
        />
      </PopoverTrigger>
      <PopoverContent
        align="start"
        sideOffset={4}
        className="p-1 w-72"
        onOpenAutoFocus={(e) => e.preventDefault()}
      >
        <ul className="max-h-64 overflow-auto text-sm">
          {results.map((t, i) => (
            <li
              key={t.id}
              onMouseDown={(e) => { e.preventDefault(); accept(t); }}
              onMouseEnter={() => setHi(i)}
              className={`px-2 py-1.5 rounded cursor-pointer ${i === hi ? 'bg-accent' : ''}`}
            >
              <div className="font-medium truncate">{t.name}</div>
              {t.aliases.length > 0 && (
                <div className="text-[10px] text-muted-foreground truncate">aka {t.aliases.join(', ')}</div>
              )}
            </li>
          ))}
          {results.length === 0 && <li className="px-2 py-1.5 text-muted-foreground text-xs">No matches</li>}
        </ul>
      </PopoverContent>
    </Popover>
  );
}