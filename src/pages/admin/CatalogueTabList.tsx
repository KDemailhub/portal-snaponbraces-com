/**
 * CatalogueTabList — live row list for a single Catalogue kind.
 *
 * Reads from the registry's source table (presets / inventory_items /
 * consent_templates) using the same filters as the bulk exporter, so what
 * the user sees here is exactly what a bulk download would emit. Search is
 * client-side. Editing routes to the existing single-row editor (PresetForms,
 * Inventory, ConsentForms, or ProcedureBOMDialog) — this list is not a writer,
 * so validation stays in one place.
 */
import { useEffect, useMemo, useState } from 'react';
import { Link } from '@/lib/router-compat';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Loader2, ExternalLink, Pencil, Plus, Package, Link2, Trash2 } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { CATALOG_REGISTRY, type CatalogKind } from '@/lib/catalog-xlsx';
import { CATALOG_NAV } from '@/lib/catalogue-nav';
import ProcedureBOMDialog from '@/components/inventory/ProcedureBOMDialog';
import CatalogueEditSheet from '@/components/catalogue/CatalogueEditSheet';
import WhereUsedDialog from '@/components/catalogue/WhereUsedDialog';
import { toast } from 'sonner';

interface Props {
  kind: CatalogKind;
}

interface Row { id: string; raw: any; sheet: Record<string, any> }

const PAGE_SIZE = 50;

export default function CatalogueTabList({ kind }: Props) {
  const def = CATALOG_REGISTRY[kind];
  const nav = CATALOG_NAV[kind];
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const [bomFor, setBomFor] = useState<{ id: string; name: string } | null>(null);
  // For inventory tab: count of procedures using each item id.
  const [usedByItem, setUsedByItem] = useState<Map<string, number>>(new Map());
  // Inline editor sheet — opens for the row, no route navigation.
  const [editSheet, setEditSheet] = useState<{ open: boolean; editId: string | null }>({ open: false, editId: null });
  // Safe-delete dialog — checks references before archiving.
  const [delTarget, setDelTarget] = useState<{ id: string; name: string } | null>(null);

  const load = async () => {
    setLoading(true);
    if (kind === 'procedure_bom') {
      // Fan out presets.mappings.bom into one row per (procedure, item).
      const [procs, items] = await Promise.all([
        (supabase as any).from('presets').select('id,code,name,mappings').eq('type', 'procedure').eq('is_deleted', false).limit(10000),
        (supabase as any).from('inventory_items').select('id,name').eq('is_deleted', false).limit(10000),
      ]);
      const itemById = new Map<string, string>((items.data || []).map((i: any) => [i.id, i.name]));
      const out: Row[] = [];
      (procs.data || []).forEach((p: any) => {
        const bom = Array.isArray(p.mappings?.bom) ? p.mappings.bom : [];
        bom.forEach((line: any) => {
          out.push({
            id: `${p.id}:${line.inventory_item_id || ''}`,
            raw: { procedure_id: p.id, procedure_name: p.name, procedure_code: p.code, ...line },
            sheet: {
              procedure_code: p.code || '',
              procedure_name: p.name || '',
              item_name: itemById.get(line.inventory_item_id) || '— missing —',
              qty: line.qty ?? '',
              notes: line.notes || '',
            },
          });
        });
      });
      setRows(out);
      setLoading(false);
      return;
    }

    const sb: any = supabase;
    let q = sb.from(def.table).select('*').limit(10000);
    if (def.table === 'presets' || def.table === 'inventory_items') q = q.eq('is_deleted', false);
    for (const [col, val] of Object.entries(def.readFilter)) {
      q = Array.isArray(val) ? q.in(col, val) : q.eq(col, val);
    }
    const { data, error } = await q;
    if (error) { toast.error(`Could not load ${def.sheet}`); setLoading(false); return; }
    const mapped: Row[] = (data || []).map((r: any) => ({ id: r.id, raw: r, sheet: def.toSheet(r) }));
    setRows(mapped);

    // Inventory tab — compute "used by N procedures" from BOM.
    if (kind === 'item') {
      const { data: procs } = await (supabase as any).from('presets').select('mappings').eq('type', 'procedure').eq('is_deleted', false).limit(10000);
      const counts = new Map<string, number>();
      (procs || []).forEach((p: any) => {
        const bom = Array.isArray(p.mappings?.bom) ? p.mappings.bom : [];
        bom.forEach((l: any) => { if (l.inventory_item_id) counts.set(l.inventory_item_id, (counts.get(l.inventory_item_id) || 0) + 1); });
      });
      setUsedByItem(counts);
    }
    setLoading(false);
  };

  useEffect(() => { setPage(0); load(); }, [kind]);

  // Realtime: refresh on any change to the underlying table so live-edits
  // anywhere in the app are reflected here without a manual reload.
  useEffect(() => {
    const channels = [
      supabase.channel(`cat-list-${kind}-presets`).on('postgres_changes', { event: '*', schema: 'public', table: 'presets' }, () => load()).subscribe(),
      supabase.channel(`cat-list-${kind}-inv`).on('postgres_changes', { event: '*', schema: 'public', table: 'inventory_items' }, () => load()).subscribe(),
      supabase.channel(`cat-list-${kind}-consent`).on('postgres_changes', { event: '*', schema: 'public', table: 'consent_templates' }, () => load()).subscribe(),
    ];
    return () => { channels.forEach((c) => supabase.removeChannel(c)); };
  }, [kind]);

  const filtered = useMemo(() => {
    if (!search.trim()) return rows;
    const q = search.toLowerCase();
    return rows.filter((r) => Object.values(r.sheet).some((v) => String(v ?? '').toLowerCase().includes(q)));
  }, [rows, search]);

  const paged = filtered.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));

  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div className="space-y-1">
            <CardTitle className="text-base flex items-center gap-2">
              {def.sheet} <Badge variant="secondary" className="text-[10px]">{filtered.length} row{filtered.length === 1 ? '' : 's'}</Badge>
            </CardTitle>
            <p className="text-[11px] text-muted-foreground max-w-2xl">{nav.blurb}</p>
            <div className="text-[10px] text-muted-foreground flex flex-wrap items-center gap-1">
              <Link2 className="h-3 w-3" /> <span className="font-medium">Used by:</span>
              {nav.usedBy.map((u) => <Badge key={u} variant="outline" className="text-[9px] font-normal">{u}</Badge>)}
            </div>
          </div>
          <div className="flex gap-2">
            <Button size="sm" variant="outline" className="gap-1" onClick={() => setEditSheet({ open: true, editId: null })}>
              <Plus className="h-3.5 w-3.5" /> Add new
            </Button>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-2">
        <Input placeholder={`Search ${def.sheet}…`} value={search} onChange={(e) => { setSearch(e.target.value); setPage(0); }} className="h-8 text-xs" />

        {loading ? (
          <div className="text-xs text-muted-foreground flex items-center gap-2 py-8 justify-center"><Loader2 className="h-3 w-3 animate-spin" /> Loading…</div>
        ) : filtered.length === 0 ? (
          <div className="text-sm text-muted-foreground text-center py-8">
            No rows. <Link to={nav.editorPath} className="text-primary hover:underline">{nav.editorLabel}</Link> to add one.
          </div>
        ) : (
          <>
            <div className="rounded-md border max-h-[60vh] overflow-auto">
              <table className="w-full text-xs">
                <thead className="bg-muted/40 sticky top-0">
                  <tr>
                    {def.cols.slice(0, 5).map((c) => <th key={c} className="text-left p-2 font-medium">{c}</th>)}
                    {kind === 'item' && <th className="text-left p-2 font-medium">Used by</th>}
                    {kind === 'procedure' && <th className="text-left p-2 font-medium">BOM</th>}
                    <th className="p-2"></th>
                  </tr>
                </thead>
                <tbody>
                  {paged.map((r) => {
                    const bomCount = kind === 'procedure' ? (Array.isArray(r.raw?.mappings?.bom) ? r.raw.mappings.bom.length : 0) : 0;
                    const itemUseCount = kind === 'item' ? (usedByItem.get(r.id) || 0) : 0;
                    return (
                      <tr key={r.id} className="border-t hover:bg-muted/30">
                        {def.cols.slice(0, 5).map((c) => (
                          <td key={c} className="p-2 truncate max-w-[220px]">
                            {typeof r.sheet[c] === 'boolean'
                              ? <Badge variant={r.sheet[c] ? 'secondary' : 'outline'} className="text-[9px]">{r.sheet[c] ? 'active' : 'inactive'}</Badge>
                              : String(r.sheet[c] ?? '')}
                          </td>
                        ))}
                        {kind === 'item' && (
                          <td className="p-2">
                            {itemUseCount > 0
                              ? <Badge variant="secondary" className="text-[10px]">{itemUseCount} procedure{itemUseCount === 1 ? '' : 's'}</Badge>
                              : <span className="text-muted-foreground text-[10px]">— unused —</span>}
                          </td>
                        )}
                        {kind === 'procedure' && (
                          <td className="p-2">
                            <Button size="sm" variant="ghost" className="h-6 gap-1 text-[10px]" onClick={() => setBomFor({ id: r.id, name: r.raw.name })}>
                              <Package className="h-3 w-3" />
                              {bomCount > 0 ? `${bomCount} item${bomCount === 1 ? '' : 's'}` : 'Map BOM'}
                            </Button>
                          </td>
                        )}
                        <td className="p-2 text-right">
                          {kind === 'procedure_bom' ? (
                            <Button size="sm" variant="ghost" className="h-6 gap-1 text-[10px]" onClick={() => setBomFor({ id: r.raw.procedure_id, name: r.raw.procedure_name })}>
                              <Pencil className="h-3 w-3" /> Edit
                            </Button>
                          ) : (
                            <div className="flex gap-1 justify-end">
                              <Button size="sm" variant="ghost" className="h-6 gap-1 text-[10px]" onClick={() => setEditSheet({ open: true, editId: r.id })}>
                                <Pencil className="h-3 w-3" /> Edit
                              </Button>
                              <Button size="sm" variant="ghost" className="h-6 gap-1 text-[10px] text-destructive hover:text-destructive" onClick={() => setDelTarget({ id: r.id, name: String(r.sheet[def.cols[0]] || r.sheet.name || r.id) })}>
                                <Trash2 className="h-3 w-3" />
                              </Button>
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {totalPages > 1 && (
              <div className="flex items-center justify-between text-[11px] text-muted-foreground pt-1">
                <span>Page {page + 1} of {totalPages}</span>
                <div className="flex gap-1">
                  <Button size="sm" variant="outline" className="h-6 text-[10px]" onClick={() => setPage((p) => Math.max(0, p - 1))} disabled={page === 0}>Prev</Button>
                  <Button size="sm" variant="outline" className="h-6 text-[10px]" onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))} disabled={page >= totalPages - 1}>Next</Button>
                </div>
              </div>
            )}
          </>
        )}
      </CardContent>

      {bomFor && (
        <ProcedureBOMDialog
          presetId={bomFor.id}
          presetName={bomFor.name}
          open={!!bomFor}
          onOpenChange={(o) => { if (!o) setBomFor(null); }}
          onSaved={() => { setBomFor(null); load(); }}
        />
      )}

      <CatalogueEditSheet
        kind={kind}
        editId={editSheet.editId}
        open={editSheet.open}
        onOpenChange={(o) => setEditSheet((s) => ({ ...s, open: o }))}
        onSaved={() => load()}
      />

      {delTarget && (
        <WhereUsedDialog
          open={!!delTarget}
          onOpenChange={(o) => { if (!o) setDelTarget(null); }}
          kind={kind}
          rowId={delTarget.id}
          rowName={delTarget.name}
          onArchive={async () => {
            const sb: any = supabase;
            const table = def.table;
            // Each table records "archived" its own way; organisations use a
            // timestamp, the lexicon uses an active flag.
            const patch = table === 'consent_templates' ? { is_active: false }
              : table === 'kb_lexicon' ? { active: false }
              : table === 'organisations' ? { archived_at: new Date().toISOString() }
              : { is_deleted: true };
            const { error } = await sb.from(table).update(patch).eq('id', delTarget.id);
            if (error) { toast.error(error.message || 'Could not archive'); return; }
            toast.success('Archived');
            setDelTarget(null);
            load();
          }}
        />
      )}
    </Card>
  );
}
