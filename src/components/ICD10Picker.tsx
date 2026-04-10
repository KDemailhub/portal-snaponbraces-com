import { useState, useEffect, useMemo } from 'react';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Search, X, Star } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';

interface ICD10PickerProps {
  selectedCodes: string[];
  onCodesChange: (codes: string[]) => void;
  readOnly?: boolean;
}

interface ClinicalCode {
  id: string;
  code: string;
  description: string;
  category: string;
  subcategory: string | null;
  is_common: boolean;
}

export default function ICD10Picker({ selectedCodes, onCodesChange, readOnly }: ICD10PickerProps) {
  const [codes, setCodes] = useState<ClinicalCode[]>([]);
  const [search, setSearch] = useState('');

  useEffect(() => {
    supabase.from('clinical_codes').select('*').eq('category', 'icd10').order('code').then(({ data }) => setCodes(data || []));
  }, []);

  const filtered = useMemo(() => {
    if (!search) return codes.filter(c => c.is_common);
    const s = search.toLowerCase();
    return codes.filter(c => c.code.toLowerCase().includes(s) || c.description.toLowerCase().includes(s));
  }, [codes, search]);

  const toggle = (code: string) => {
    if (readOnly) return;
    onCodesChange(selectedCodes.includes(code) ? selectedCodes.filter(c => c !== code) : [...selectedCodes, code]);
  };

  const codeDetails = (code: string) => codes.find(c => c.code === code);

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1">
        {selectedCodes.map(c => {
          const detail = codeDetails(c);
          return (
            <Badge key={c} variant="default" className="gap-1 text-xs">
              {c} {detail && `- ${detail.description.substring(0, 30)}`}
              {!readOnly && <button onClick={() => toggle(c)}><X className="w-3 h-3" /></button>}
            </Badge>
          );
        })}
      </div>
      {!readOnly && (
        <>
          <div className="relative">
            <Search className="absolute left-2 top-2 h-3.5 w-3.5 text-muted-foreground" />
            <Input className="pl-8 h-8 text-xs" placeholder="Search ICD-10 codes..." value={search} onChange={e => setSearch(e.target.value)} />
          </div>
          <ScrollArea className="h-40 border rounded-md">
            <div className="p-1 space-y-0.5">
              {filtered.map(c => (
                <button key={c.id} onClick={() => toggle(c.code)}
                  className={`w-full text-left px-2 py-1.5 rounded text-xs flex items-center gap-2 hover:bg-accent transition-colors ${selectedCodes.includes(c.code) ? 'bg-primary/10 text-primary font-medium' : ''}`}>
                  {c.is_common && <Star className="w-3 h-3 text-yellow-500 fill-yellow-500 shrink-0" />}
                  <span className="font-mono shrink-0">{c.code}</span>
                  <span className="text-muted-foreground truncate">{c.description}</span>
                  {c.subcategory && <Badge variant="outline" className="text-[9px] shrink-0">{c.subcategory}</Badge>}
                </button>
              ))}
              {filtered.length === 0 && <p className="text-xs text-muted-foreground text-center py-4">No codes found</p>}
            </div>
          </ScrollArea>
        </>
      )}
    </div>
  );
}
