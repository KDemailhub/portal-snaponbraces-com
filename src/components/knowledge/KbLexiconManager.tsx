/**
 * KbLexiconManager — admin console for the speech/AI lexicon.
 *
 * Terms added here are injected into voice transcription and clinical
 * extraction prompts so the AI spells practice-specific words correctly
 * (doctor names, brands, appliances, local procedure slang).
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Loader2, Plus, Trash2, RefreshCw, SpellCheck2, Search, Download, Upload, Pencil, Check, X } from 'lucide-react';
import { toast } from 'sonner';
import { parseCsvRecords, toCsv, downloadCsv, splitMultiValue } from '@/lib/csv';

interface LexRow {
  id: string;
  term: string;
  spoken_variants: string[];
  category: string;
  categories: string[] | null;
  active: boolean;
  note: string | null;
}

const CATEGORIES = ['general', 'people', 'procedure', 'product', 'appliance', 'code'];
const PAGE_SIZE = 25;
const CSV_HEADERS = ['term', 'categories', 'spoken_variants', 'active', 'note'];

const catsOf = (r: LexRow) => (r.categories?.length ? r.categories : [r.category || 'general']);

export default function KbLexiconManager() {
  const [rows, setRows] = useState<LexRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [term, setTerm] = useState('');
  const [variants, setVariants] = useState('');
  const [category, setCategory] = useState('general');
  const [query, setQuery] = useState('');
  const [filterCat, setFilterCat] = useState('all');
  const [page, setPage] = useState(0);
  const [editId, setEditId] = useState<string | null>(null);
  const [editTerm, setEditTerm] = useState('');
  const [editVariants, setEditVariants] = useState('');
  const [editCats, setEditCats] = useState('');
  const [pendingDelete, setPendingDelete] = useState<LexRow | null>(null);
  const [importMode, setImportMode] = useState<'merge' | 'add' | 'replace'>('merge');
  const [replaceConfirm, setReplaceConfirm] = useState('');
  const [pendingImport, setPendingImport] = useState<Array<{ term: string; categories: string[]; spoken_variants: string[]; active: boolean; note: string | null }> | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = async () => {
    setLoading(true);
    const { data } = await supabase
      .from('kb_lexicon')
      .select('id, term, spoken_variants, category, categories, active, note')
      .order('term')
      .limit(2000);
    setRows((data ?? []) as LexRow[]);
    setLoading(false);
  };

  useEffect(() => { load(); }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((r) => {
      if (filterCat !== 'all' && !catsOf(r).includes(filterCat)) return false;
      if (!q) return true;
      return r.term.toLowerCase().includes(q) || r.spoken_variants.some((v) => v.toLowerCase().includes(q));
    });
  }, [rows, query, filterCat]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const pageRows = filtered.slice(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE);
  useEffect(() => { setPage(0); }, [query, filterCat]);

  const duplicate = useMemo(
    () => !!term.trim() && rows.some((r) => r.term.toLowerCase() === term.trim().toLowerCase()),
    [term, rows],
  );

  const add = async () => {
    if (!term.trim()) { toast.error('Enter the correct spelling first'); return; }
    if (duplicate) { toast.error('That term already exists — edit it instead'); return; }
    setSaving(true);
    const { error } = await supabase.from('kb_lexicon').insert({
      term: term.trim(),
      spoken_variants: splitMultiValue(variants),
      category,
      categories: [category],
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

  const remove = async () => {
    if (!pendingDelete) return;
    const { error } = await supabase.from('kb_lexicon').delete().eq('id', pendingDelete.id);
    setPendingDelete(null);
    if (error) { toast.error(error.message); return; }
    toast.success('Term removed');
    load();
  };

  const startEdit = (r: LexRow) => {
    setEditId(r.id);
    setEditTerm(r.term);
    setEditVariants(r.spoken_variants.join(', '));
    setEditCats(catsOf(r).join(', '));
  };

  const saveEdit = async () => {
    if (!editId) return;
    if (!editTerm.trim()) { toast.error('Term cannot be empty'); return; }
    const cats = splitMultiValue(editCats);
    const { error } = await supabase.from('kb_lexicon').update({
      term: editTerm.trim(),
      spoken_variants: splitMultiValue(editVariants),
      categories: cats.length ? cats : ['general'],
      category: cats[0] ?? 'general',
    }).eq('id', editId);
    if (error) { toast.error(error.message); return; }
    setEditId(null);
    toast.success('Term updated');
    load();
  };

  const exportCsv = () => {
    const content = toCsv(CSV_HEADERS, filtered.map((r) => ({
      term: r.term,
      categories: catsOf(r).join('|'),
      spoken_variants: r.spoken_variants.join('|'),
      active: r.active ? 'yes' : 'no',
      note: r.note ?? '',
    })));
    downloadCsv(`ai_lexicon_${new Date().toISOString().slice(0, 10)}.csv`, content);
  };

  const pickFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const { records } = parseCsvRecords(reader.result as string);
      const parsed = records
        .filter((r) => (r.term ?? '').trim())
        .map((r) => ({
          term: r.term.trim(),
          categories: splitMultiValue(r.categories || r.category || 'general'),
          spoken_variants: splitMultiValue(r.spoken_variants || r.variants || ''),
          active: !/^(no|false|0|off)$/i.test((r.active ?? '').trim() || 'yes'),
          note: r.note ? r.note : null,
        }));
      if (parsed.length === 0) { toast.error('No rows with a "term" column found'); return; }
      setPendingImport(parsed);
      setReplaceConfirm('');
    };
    reader.readAsText(file);
  };

  const runImport = async () => {
    if (!pendingImport) return;
    if (importMode === 'replace' && replaceConfirm.trim().toUpperCase() !== 'REPLACE') {
      toast.error('Type REPLACE to confirm');
      return;
    }
    setSaving(true);
    const existing = new Map(rows.map((r) => [r.term.toLowerCase(), r]));
    let written = 0, skipped = 0, failed = 0;

    if (importMode === 'replace') {
      const { error } = await supabase.from('kb_lexicon').delete().neq('id', '00000000-0000-0000-0000-000000000000');
      if (error) { setSaving(false); toast.error(error.message); return; }
      existing.clear();
    }

    for (const row of pendingImport) {
      const hit = existing.get(row.term.toLowerCase());
      const payload = {
        term: row.term,
        categories: row.categories.length ? row.categories : ['general'],
        category: row.categories[0] ?? 'general',
        spoken_variants: row.spoken_variants,
        active: row.active,
        note: row.note,
      };
      if (hit) {
        if (importMode === 'add') { skipped++; continue; }
        const mergedVariants = Array.from(new Set([...hit.spoken_variants, ...row.spoken_variants]));
        const { error } = await supabase.from('kb_lexicon')
          .update({ ...payload, spoken_variants: mergedVariants })
          .eq('id', hit.id);
        if (error) failed++; else written++;
      } else {
        const { error } = await supabase.from('kb_lexicon').insert(payload);
        if (error) failed++; else written++;
      }
    }

    setSaving(false);
    setPendingImport(null);
    toast.success(`Imported ${written} term${written === 1 ? '' : 's'}${skipped ? `, ${skipped} skipped` : ''}${failed ? `, ${failed} failed` : ''}`);
    load();
  };

  return (
    <Card className="p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <SpellCheck2 className="w-4 h-4 text-primary" />
          <h2 className="text-sm font-semibold">AI lexicon ({rows.length})</h2>
        </div>
        <div className="flex items-center gap-1">
          <Button size="sm" variant="ghost" className="gap-1 text-xs" onClick={exportCsv}>
            <Download className="h-3.5 w-3.5" /> Export
          </Button>
          <Button size="sm" variant="ghost" className="gap-1 text-xs" onClick={() => fileRef.current?.click()}>
            <Upload className="h-3.5 w-3.5" /> Import
          </Button>
          <input ref={fileRef} type="file" accept=".csv,text/csv" className="hidden" onChange={pickFile} />
          <Button size="sm" variant="ghost" onClick={load}><RefreshCw className="h-3.5 w-3.5" /></Button>
        </div>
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
