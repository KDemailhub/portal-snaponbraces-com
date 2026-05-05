import { useState, useEffect, useMemo } from 'react';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Search, X, Star } from 'lucide-react';
import { listPresets, PresetRow } from '@/lib/preset-catalog';

interface ICD10PickerProps {
  selectedCodes: string[];
  onCodesChange: (codes: string[]) => void;
  readOnly?: boolean;
}

/**
 * ICD-10 picker — sources from the unified `presets` table (kind='icd10',
 * module='clinical') so the admin Preset Forms editor and this picker show
 * the same rows. Falls back to "common" mappings when no search is entered.
 */
export default function ICD10Picker({ selectedCodes, onCodesChange, readOnly }: ICD10PickerProps) {
  const [codes, setCodes] = useState<PresetRow[]>([]);
  const [search, setSearch] = useState('');

  useEffect(() => {
    listPresets({ kind: 'icd10', module: 'clinical', activeOnly: true })
      .then((rows) => setCodes(rows))
      .catch(() => setCodes([]));
  }, []);

  const filtered = useMemo(() => {
    const list = codes;
    if (!search) {
      const common = list.filter((c) => (c.mappings as any)?.is_common);
      return common.length > 0 ? common : list.slice(0, 50);
    }
    const s = search.toLowerCase();
    return list.filter(
      (c) =>
        (c.code ?? '').toLowerCase().includes(s) ||
        (c.description ?? '').toLowerCase().includes(s) ||
        (c.name ?? '').toLowerCase().includes(s),
    );
  }, [codes, search]);

  const toggle = (code: string) => {
    if (readOnly) return;
    onCodesChange(
      selectedCodes.includes(code) ? selectedCodes.filter((c) => c !== code) : [...selectedCodes, code],
    );
  };

  const codeDetails = (code: string) => codes.find((c) => c.code === code);
  const labelFor = (c: PresetRow) => c.description ?? c.name ?? '';

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1">
        {selectedCodes.map((c) => {
          const detail = codeDetails(c);
          return (
            <Badge key={c} variant="default" className="gap-1 text-xs">
              {c} {detail && `- ${labelFor(detail).substring(0, 30)}`}
              {!readOnly && (
                <button onClick={() => toggle(c)} aria-label={`Remove ${c}`}>
                  <X className="w-3 h-3" />
                </button>
              )}
            </Badge>
          );
        })}
      </div>
      {!readOnly && (
        <>
          <div className="relative">
            <Search className="absolute left-2 top-2 h-3.5 w-3.5 text-muted-foreground" />
            <Input
              className="pl-8 h-8 text-xs"
              placeholder="Search ICD-10 codes…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <ScrollArea className="h-40 border rounded-md">
            <div className="p-1 space-y-0.5">
              {filtered.map((c) => {
                const isCommon = (c.mappings as any)?.is_common;
                const code = c.code ?? '';
                return (
                  <button
                    key={c.id}
                    onClick={() => toggle(code)}
                    className={`w-full text-left px-2 py-1.5 rounded text-xs flex items-center gap-2 hover:bg-accent transition-colors ${
                      selectedCodes.includes(code) ? 'bg-primary/10 text-primary font-medium' : ''
                    }`}
                  >
                    {isCommon && <Star className="w-3 h-3 text-yellow-500 fill-yellow-500 shrink-0" />}
                    <span className="font-mono shrink-0">{code}</span>
                    <span className="text-muted-foreground truncate">{labelFor(c)}</span>
                    {c.subcategory && (
                      <Badge variant="outline" className="text-[9px] shrink-0">
                        {c.subcategory}
                      </Badge>
                    )}
                  </button>
                );
              })}
              {filtered.length === 0 && (
                <p className="text-xs text-muted-foreground text-center py-4">No codes found</p>
              )}
            </div>
          </ScrollArea>
        </>
      )}
    </div>
  );
}
