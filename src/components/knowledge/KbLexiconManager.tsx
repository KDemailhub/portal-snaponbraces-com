/**
 * KbLexiconManager — admin console for the speech/AI lexicon.
 *
 * Terms added here are injected into voice transcription and clinical
 * extraction prompts so the AI spells practice-specific words correctly
 * (doctor names, brands, appliances, local procedure slang).
 */
import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Loader2, Plus, Trash2, RefreshCw, SpellCheck2 } from 'lucide-react';
import { toast } from 'sonner';

interface LexRow {
  id: string;
  term: string;
  spoken_variants: string[];
  category: string;
  active: boolean;
  note: string | null;
}

const CATEGORIES = ['general', 'people', 'procedure', 'product', 'appliance', 'code'];

export default function KbLexiconManager() {
  const [rows, setRows] = useState<LexRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [term, setTerm] = useState('');
  const [variants, setVariants] = useState('');
  const [category, setCategory] = useState('general');

  const load = async () => {
    setLoading(true);
    const { data } = await supabase
      .from('kb_lexicon')
      .select('id, term, spoken_variants, category, active, note')
      .order('term')
      .limit(500);
    setRows((data ?? []) as LexRow[]);
    setLoading(false);
  };

  useEffect(() => { load(); }, []);

  const add = async () => {
    if (!term.trim()) { toast.error('Enter the correct spelling first'); return; }
    setSaving(true);
    const { error } = await supabase.from('kb_lexicon').insert({
      term: term.trim(),
      spoken_variants: variants.split(',').map((v) => v.trim()).filter(Boolean),
      category,
    });
    setSaving(false);
    if (error) { toast.error(error.message); return; }
    toast.success('Term added');
    setTerm(''); setVariants('');
    load();
  };

  const toggle = async (row: LexRow) => {
    const { error } = await supabase.from('kb_lexicon').update({ active: !row.active }).eq('id', row.id);
    if (error) { toast.error(error.message); return; }
    load();
  };

  const remove = async (row: LexRow) => {
    const { error } = await supabase.from('kb_lexicon').delete().eq('id', row.id);
    if (error) { toast.error(error.message); return; }
    load();
  };

  return (
    <Card className="p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <SpellCheck2 className="w-4 h-4 text-primary" />
          <h2 className="text-sm font-semibold">AI lexicon ({rows.length})</h2>
        </div>
        <Button size="sm" variant="ghost" onClick={load}><RefreshCw className="h-3.5 w-3.5" /></Button>
      </div>
      <p className="text-[11px] text-muted-foreground">
        Words the AI should always spell correctly in voice notes and clinical extraction. Add the misheard versions as
        variants (comma separated) — e.g. term <span className="font-medium">Invisalign</span>, variants
        <span className="font-medium"> invisiline, invisible line</span>.
      </p>

      <div className="grid gap-2 sm:grid-cols-[1fr_1.4fr_auto_auto] sm:items-end">
        <div className="space-y-1">
          <Label className="text-[11px]">Correct term</Label>
          <Input className="h-9 text-xs" value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Invisalign" />
        </div>
        <div className="space-y-1">
          <Label className="text-[11px]">Spoken variants</Label>
          <Input className="h-9 text-xs" value={variants} onChange={(e) => setVariants(e.target.value)} placeholder="invisiline, invisible line" />
        </div>
        <div className="space-y-1">
          <Label className="text-[11px]">Category</Label>
          <Select value={category} onValueChange={setCategory}>
            <SelectTrigger className="h-9 text-xs w-[130px]"><SelectValue /></SelectTrigger>
            <SelectContent>
              {CATEGORIES.map((c) => <SelectItem key={c} value={c} className="text-xs">{c}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <Button size="sm" onClick={add} disabled={saving} className="gap-1">
          {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />} Add
        </Button>
      </div>

      {loading ? (
        <div className="flex justify-center py-6"><Loader2 className="w-5 h-5 animate-spin text-primary" /></div>
      ) : rows.length === 0 ? (
        <p className="text-center text-xs text-muted-foreground py-6">No terms yet.</p>
      ) : (
        <ul className="divide-y border rounded-md">
          {rows.map((r) => (
            <li key={r.id} className="px-3 py-2 flex items-center gap-2 text-xs">
              <div className="flex-1 min-w-0">
                <p className="font-medium truncate">{r.term}</p>
                {r.spoken_variants.length > 0 && (
                  <p className="text-[10px] text-muted-foreground truncate">heard as: {r.spoken_variants.join(', ')}</p>
                )}
              </div>
              <Badge variant="outline" className="h-4 text-[9px]">{r.category}</Badge>
              <button
                type="button"
                onClick={() => toggle(r)}
                className={`text-[10px] px-1.5 py-0.5 rounded border ${r.active ? 'border-primary text-primary' : 'border-border text-muted-foreground'}`}
              >
                {r.active ? 'active' : 'off'}
              </button>
              <Button size="sm" variant="ghost" className="h-7 px-2 text-destructive" onClick={() => remove(r)}>
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
