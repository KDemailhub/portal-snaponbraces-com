/**
 * AdminCatalogIO — admin-only console for the clinical catalog
 * (ICD-10 findings + CDT procedures + fees).
 *
 * MVP scope (Phase 1):
 *   - Hard-replace seed button → invokes `seed-clinical-catalog` edge function.
 *   - Live counts of presets per specialty group.
 *
 * Phase 2 (planned, see plan.md):
 *   - Download current catalog as XLSX template.
 *   - Upload XLSX → dry-run preview with conflict resolution (Keep / Replace / Skip).
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from '@/lib/router-compat';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Loader2, Database, RefreshCw, AlertTriangle, CheckCircle2, Download, Upload, FileSpreadsheet, Copy, Scissors } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useServerFn } from '@tanstack/react-start';
import { seedClinicalCatalog } from '@/lib/seed-clinical-catalog.functions';
import { SPECIALTIES, specialtyColor } from '@/lib/specialty-colors';
import { toast } from 'sonner';
import { exportCatalog, exportBlankTemplate, parseCatalogWorkbook, buildImportPreview, applyImport, CATALOG_REGISTRY, CATALOG_KINDS, type ImportPreviewRow, type ConflictDecision, type CatalogKind } from '@/lib/catalog-xlsx';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import CatalogueUnresolved from '@/pages/admin/CatalogueUnresolved';
import CatalogueTabList from '@/pages/admin/CatalogueTabList';
import { Info, X } from 'lucide-react';

interface SpecCount { specialty_group: string | null; type: string; n: number }

// Reference cards are derived directly from the registry so they can never
// drift from the actual import/export columns.
const SHEET_HINTS: Record<string, { sheet: string; key: string; summary: string; cols: string[]; notes?: string }> =
  Object.fromEntries(CATALOG_KINDS.map((k) => {
    const def = CATALOG_REGISTRY[k];
    return [k, { sheet: def.sheet, key: def.keyCol, cols: def.cols, summary: def.summary, notes: def.notes }];
  }));

const TAB_LABELS: Record<CatalogKind, string> = {
  icd10: 'Findings', procedure: 'Procedures', service: 'Services',
  fee: 'Fees', tax: 'Taxes', discount: 'Discounts',
  request_type: 'Request types', work_order: 'Work orders', plan_preset: 'Plan presets',
  expense_item: 'Expenses', tag: 'Tags', item: 'Inventory', consent: 'Consents',
  procedure_bom: 'Procedure BOM',
  organisation: 'Organisations', record: 'Records', circle: 'Circles', lexicon: 'Lexicon',
};

function Stat({ label, n }: { label: string; n: number }) {
  return (
    <div className="rounded-md border p-3"><div className="text-[11px] text-muted-foreground">{label}</div><div className="text-xl font-semibold tabular-nums">{n}</div></div>
  );
}

export default function AdminCatalogIO() {
  const callSeedClinicalCatalog = useServerFn(seedClinicalCatalog);
  useDocumentTitle('Catalogue · Admin');
  const [sp, setSp] = useSearchParams();
  const tab = sp.get('tab') || 'overview';
  const setTab = (v: string) => { sp.set('tab', v); setSp(sp, { replace: true }); };
  const [helpDismissed, setHelpDismissed] = useState<boolean>(() => {
    try { return localStorage.getItem('catalogue.help.dismissed') === '1'; } catch { return false; }
  });
  const dismissHelp = () => {
    setHelpDismissed(true);
    try { localStorage.setItem('catalogue.help.dismissed', '1'); } catch {}
  };
  const [counts, setCounts] = useState<SpecCount[]>([]);
  const [loading, setLoading] = useState(true);
  const [seeding, setSeeding] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [importBusy, setImportBusy] = useState(false);
  const [preview, setPreview] = useState<ImportPreviewRow[] | null>(null);
  const [decisions, setDecisions] = useState<Record<string, ConflictDecision['action']>>({});
  const fileRef = useRef<HTMLInputElement>(null);

  // Dedupe + slug-backfill state
  const [dupBusy, setDupBusy] = useState(false);
  const [dupReport, setDupReport] = useState<{
    total_groups: number; total_losers: number; total_repointed?: number;
    groups: Array<{ type: string; category: string; key: string; survivor_id: string; survivor_name: string; loser_ids: string[]; loser_names: string[] }>;
  } | null>(null);
  const [dupApplied, setDupApplied] = useState(false);

  const loadCounts = async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from('presets')
      .select('specialty_group, type')
      .in('type', ['icd10', 'procedure', 'service', 'fee', 'item', 'expense_item', 'request_type', 'tag'])
      .eq('is_deleted', false)
      .limit(10000);
    if (error) { toast.error('Could not load preset counts'); setLoading(false); return; }
    const map = new Map<string, SpecCount>();
    (data || []).forEach((r: any) => {
      const key = `${r.specialty_group || 'unassigned'}|${r.type}`;
      const cur = map.get(key);
      if (cur) cur.n++;
      else map.set(key, { specialty_group: r.specialty_group, type: r.type, n: 1 });
    });
    setCounts(Array.from(map.values()));
    setLoading(false);
  };

  useEffect(() => { loadCounts(); }, []);

  // Keep the catalog totals + tab counts in sync when presets are added or
  // edited from anywhere (PresetForms CRUD, bulk import, another admin tab,
  // dedupe). Debounced so a bulk apply doesn't refetch per row.
  useEffect(() => {
    let pending: ReturnType<typeof setTimeout> | null = null;
    let lastNotifiedAt = 0;
    const bump = () => {
      if (pending) clearTimeout(pending);
      pending = setTimeout(() => {
        loadCounts();
        // Throttle the cross-module change toast so a bulk import doesn't spam.
        const now = Date.now();
        if (now - lastNotifiedAt > 4000) {
          lastNotifiedAt = now;
          toast.info('Catalogue refreshed — change detected from elsewhere');
        }
      }, 600);
    };
    const ch = supabase
      .channel('admin-catalog-presets')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'presets' }, bump)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'inventory_items' }, bump)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'consent_templates' }, bump)
      .subscribe();
    return () => {
      if (pending) clearTimeout(pending);
      supabase.removeChannel(ch);
    };
  }, []);

  const totals = useMemo(() => {
    const byType: Record<string, number> = {};
    let unassigned = 0;
    counts.forEach((c) => {
      byType[c.type] = (byType[c.type] || 0) + c.n;
      if ((c.type === 'icd10' || c.type === 'procedure') && !c.specialty_group) unassigned += c.n;
    });
    return {
      icd: byType.icd10 || 0,
      cdt: byType.procedure || 0,
      service: byType.service || 0,
      fee: byType.fee || 0,
      item: byType.item || 0,
      expense_item: byType.expense_item || 0,
      request_type: byType.request_type || 0,
      tag: byType.tag || 0,
      unassigned,
    };
  }, [counts]);

  const runSeed = async () => {
    if (!confirm('Hard-replace all ICD-10 + CDT presets? Existing rows will be permanently deleted and reseeded from the bundled colour-coded catalog.')) return;
    setSeeding(true);
    try {
      const d = await callSeedClinicalCatalog();
      if (!d.ok) throw new Error('Seed failed');
      toast.success(`Catalog rebuilt: ${d.icd10_count} ICD-10 + ${d.cdt_count} CDT = ${d.total_inserted} rows`);
      await loadCounts();
    } catch (e: any) {
      toast.error(e?.message || 'Failed to seed catalog');
    } finally {
      setSeeding(false);
    }
  };

  const onPickFile = async (file: File) => {
    setImportBusy(true);
    try {
      const buf = await file.arrayBuffer();
      const rows = await parseCatalogWorkbook(buf);
      if (!rows.length) { toast.error('No rows found in the workbook'); return; }
      const pv = await buildImportPreview(rows);
      setPreview(pv);
      // Default all conflicts to replace; user can flip individually.
      const def: Record<string, ConflictDecision['action']> = {};
      pv.forEach((r) => { if (r.status === 'conflict') def[`${r.kind}:${r.code}`] = 'replace'; });
      setDecisions(def);
    } catch (e: any) {
      toast.error(e?.message || 'Could not parse workbook');
    } finally {
      setImportBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const commitImport = async () => {
    if (!preview) return;
    setImportBusy(true);
    try {
      const res = await applyImport(preview, decisions);
      toast.success(`Imported: ${res.inserted} new, ${res.updated} updated, ${res.deleted} deleted, ${res.skipped} skipped${res.errors.length ? ` (${res.errors.length} errors)` : ''}`);
      if (res.errors.length) console.warn('Catalog import errors:', res.errors);
      setPreview(null);
      setDecisions({});
      await loadCounts();
    } catch (e: any) {
      toast.error(e?.message || 'Import failed');
    } finally {
      setImportBusy(false);
    }
  };

  const bulkSet = (action: ConflictDecision['action']) => {
    if (!preview) return;
    const next: Record<string, ConflictDecision['action']> = { ...decisions };
    preview.forEach((r) => { if (r.status === 'conflict') next[`${r.kind}:${r.code}`] = action; });
    setDecisions(next);
  };

  const scanDuplicates = async () => {
    setDupBusy(true);
    try {
      const { data, error } = await (supabase as any).rpc('admin_dedupe_presets', { dry_run: true });
      if (error) throw error;
      setDupReport(data); setDupApplied(false);
      if ((data?.total_groups ?? 0) === 0) toast.success('No duplicate presets found');
    } catch (e: any) { toast.error(e?.message || 'Duplicate scan failed'); }
    finally { setDupBusy(false); }
  };

  const applyDedupe = async () => {
    if (!dupReport || dupReport.total_groups === 0) return;
    if (!confirm(`Merge ${dupReport.total_losers} duplicate(s) across ${dupReport.total_groups} group(s)? The oldest entry in each group survives; references in procedure records and case items are repointed; the rest are soft-deleted. Audit-logged.`)) return;
    setDupBusy(true);
    try {
      const { data, error } = await (supabase as any).rpc('admin_dedupe_presets', { dry_run: false });
      if (error) throw error;
      setDupReport(data); setDupApplied(true);
      toast.success(`Merged ${data?.total_losers ?? 0} duplicate(s); repointed ${data?.total_repointed ?? 0} reference(s)`);
      await loadCounts();
    } catch (e: any) { toast.error(e?.message || 'Dedupe failed'); }
    finally { setDupBusy(false); }
  };

  const backfillCodes = async () => {
    if (!confirm('Generate slug codes for every preset that is missing one? Slugs are derived from the name and made unique per category.')) return;
    setDupBusy(true);
    try {
      const { data, error } = await (supabase as any).rpc('admin_backfill_preset_codes');
      if (error) throw error;
      toast.success(`Backfilled ${data?.updated ?? 0} code(s)`);
    } catch (e: any) { toast.error(e?.message || 'Backfill failed'); }
    finally { setDupBusy(false); }
  };

  const previewSummary = useMemo(() => {
    if (!preview) return null;
    const s = { new: 0, update: 0, unchanged: 0, conflict: 0, invalid: 0, delete: 0 };
    preview.forEach((r) => { s[r.status]++; });
    return s;
  }, [preview]);

  return (
    <div className="p-4 md:p-6 max-w-7xl mx-auto space-y-4">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold flex items-center gap-2"><Database className="h-5 w-5" /> Catalogue · Bulk I/O</h1>
        <p className="text-sm text-muted-foreground">One workspace for every bulk-managed catalogue — findings, procedures, services, fees, inventory, expense items, request types, tags, consent templates, and procedure→inventory BOM links. One workbook round-trip updates all of them.</p>
      </header>

      {!helpDismissed && (
        <Card className="border-primary/40 bg-primary/5">
          <CardContent className="p-3 text-xs space-y-2 relative">
            <button onClick={dismissHelp} className="absolute top-2 right-2 text-muted-foreground hover:text-foreground" aria-label="Dismiss"><X className="h-3.5 w-3.5" /></button>
            <div className="flex items-start gap-2 pr-6">
              <Info className="h-4 w-4 text-primary mt-0.5 shrink-0" />
              <div className="space-y-1.5">
                <p className="font-medium text-sm">How Catalogue works</p>
                <p className="text-muted-foreground">Catalogue is the single place to bulk-manage every list the rest of the app picks from: clinical codes, fees, inventory, request types, consents, and the links between procedures and the inventory they consume (BOM).</p>
                <ul className="list-disc pl-4 space-y-1 text-muted-foreground">
                  <li><strong>Every tab below is a live view of the same database the app uses.</strong> Edits made in Presets, Inventory, Consent Forms, or the BOM dialog show up here instantly — and edits made here show up there.</li>
                  <li><strong>To map a material to a procedure</strong>: open the <em>Procedures</em> tab → click <em>Map BOM</em> on the procedure row → pick the inventory items and quantities consumed (decimals OK). Stock auto-deducts on procedure completion.</li>
                  <li><strong>To find gaps</strong> (procedures without BOM, orphan items, services missing a procedure link, etc.) open the <em>Unresolved</em> tab and click <em>Fix</em> on any row.</li>
                  <li><strong>Adding a new item later</strong>: create it in its native editor (Presets / Inventory / Consents). It appears here automatically; no extra step needed. Use Map BOM if it's an inventory item that gets consumed by a procedure.</li>
                </ul>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="flex flex-wrap h-auto">
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="unresolved">Unresolved</TabsTrigger>
          {CATALOG_KINDS.map((k) => (
            <TabsTrigger key={k} value={k}>{TAB_LABELS[k]}</TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value={tab} className="mt-4 space-y-4">
      {tab === 'unresolved' && <CatalogueUnresolved />}
      {tab !== 'unresolved' && tab !== 'overview' && CATALOG_KINDS.includes(tab as any) && (
        <CatalogueTabList kind={tab as any} />
      )}
      {tab !== 'unresolved' && (<>

      {tab !== 'overview' && SHEET_HINTS[tab] && (
        <Card className="border-primary/30 bg-primary/5">
          <CardHeader className="pb-2"><CardTitle className="text-sm">Sheet reference · {SHEET_HINTS[tab].sheet}</CardTitle></CardHeader>
          <CardContent className="text-[11px] space-y-1.5">
            <p className="text-muted-foreground">{SHEET_HINTS[tab].summary}</p>
            <p><span className="font-semibold">Key column:</span> <code className="font-mono bg-muted px-1 rounded">{SHEET_HINTS[tab].key}</code></p>
            <p className="flex flex-wrap gap-1 items-center"><span className="font-semibold">Columns:</span> {SHEET_HINTS[tab].cols.map((c) => <code key={c} className="font-mono bg-muted px-1 rounded">{c}</code>)}</p>
            {SHEET_HINTS[tab].notes && <p className="text-muted-foreground italic">{SHEET_HINTS[tab].notes}</p>}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Catalog status</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <Stat label="ICD-10 findings" n={totals.icd} />
            <Stat label="CDT procedures" n={totals.cdt} />
            <Stat label="Services" n={totals.service} />
            <Stat label="Fees" n={totals.fee} />
            <Stat label="Inventory items" n={totals.item} />
            <Stat label="Expense items" n={totals.expense_item} />
            <Stat label="Request types" n={totals.request_type} />
            <Stat label="Tags" n={totals.tag} />
          </div>
          {totals.unassigned > 0 && (
            <div className="text-[11px] text-warning flex items-center gap-1"><AlertTriangle className="h-3 w-3" />{totals.unassigned} clinical row(s) without a specialty group</div>
          )}

          {loading ? (
            <div className="text-xs text-muted-foreground flex items-center gap-2"><Loader2 className="h-3 w-3 animate-spin" />Loading…</div>
          ) : (
            <div className="rounded-md border overflow-hidden">
              <table className="w-full text-xs">
                <thead className="bg-muted/40"><tr><th className="text-left p-2">Specialty</th><th className="text-right p-2">ICD-10</th><th className="text-right p-2">CDT</th></tr></thead>
                <tbody>
                  {SPECIALTIES.map((s) => {
                    const icd = counts.find((c) => c.specialty_group === s.code && c.type === 'icd10')?.n || 0;
                    const cdt = counts.find((c) => c.specialty_group === s.code && c.type === 'procedure')?.n || 0;
                    return (
                      <tr key={s.code} className="border-t">
                        <td className="p-2 flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: specialtyColor(s.code) }} />{s.label}</td>
                        <td className="p-2 text-right tabular-nums">{icd || '—'}</td>
                        <td className="p-2 text-right tabular-nums">{cdt || '—'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-base">Replace catalog</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <p className="text-xs text-muted-foreground">
            Performs a <strong>hard replace</strong>: deletes every ICD-10 / CDT preset and reseeds from the bundled
            colour-coded catalog (255 findings + 323 procedures across 10 specialty groups).
          </p>
          <Button onClick={runSeed} disabled={seeding} className="gap-2">
            {seeding ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
            {seeding ? 'Seeding…' : 'Hard-replace catalog now'}
          </Button>
          {totals.icd > 0 && totals.cdt > 0 && (
            <Badge variant="outline" className="gap-1 text-[10px]"><CheckCircle2 className="h-3 w-3 text-success" />Catalog populated</Badge>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-base">Bulk import / export</CardTitle></CardHeader>
        <CardContent className="space-y-3 text-xs">
          <p className="text-muted-foreground">One XLSX, every managed list — Findings, Procedures, Services, Fees, Inventory, Expense items, Request types, Tags, Consent templates, plus Organisations, Records, Circles and Lexicon. Sheets you do not touch are left alone. Linked codes (procedure ↔ service ↔ fee) are validated before write.</p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" className="gap-1" disabled={exporting}
              onClick={async () => { setExporting(true); try { await exportCatalog(); toast.success('Exported current catalog'); } catch (e: any) { toast.error(e?.message || 'Export failed'); } finally { setExporting(false); } }}>
              <Download className="h-3.5 w-3.5" /> Download current
            </Button>
            <Button size="sm" variant="outline" className="gap-1" disabled={exporting}
              onClick={async () => { try { await exportBlankTemplate(); } catch (e: any) { toast.error(e?.message || 'Failed'); } }}>
              <FileSpreadsheet className="h-3.5 w-3.5" /> Download template
            </Button>
            <input ref={fileRef} type="file" accept=".xlsx" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) onPickFile(f); }} />
            <Button size="sm" className="gap-1" disabled={importBusy} onClick={() => fileRef.current?.click()}>
              {importBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />} Upload XLSX
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-base flex items-center gap-2"><Scissors className="h-4 w-4" /> Find &amp; merge duplicates</CardTitle></CardHeader>
        <CardContent className="space-y-3 text-xs">
          <p className="text-muted-foreground">Groups presets within each <code>(type, category)</code> by lower-cased <code>code</code> (or <code>name</code> when the code is blank). The oldest row in each group is kept; references in procedure records and case-request items are repointed to it; the rest are soft-deleted. Audit-logged with the full plan.</p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" className="gap-1" onClick={scanDuplicates} disabled={dupBusy}>
              {dupBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Copy className="h-3.5 w-3.5" />} Scan for duplicates
            </Button>
            <Button size="sm" variant="outline" className="gap-1" onClick={backfillCodes} disabled={dupBusy}>
              Backfill missing codes
            </Button>
            {dupReport && dupReport.total_groups > 0 && !dupApplied && (
              <Button size="sm" variant="destructive" className="gap-1" onClick={applyDedupe} disabled={dupBusy}>
                Merge {dupReport.total_losers} duplicate(s)
              </Button>
            )}
          </div>
          {dupReport && (
            <div className="space-y-2">
              <div className="flex gap-2 text-[11px]">
                <Badge variant="outline">{dupReport.total_groups} group(s)</Badge>
                <Badge variant="outline">{dupReport.total_losers} loser(s)</Badge>
                {dupApplied && <Badge className="bg-success">Applied · {dupReport.total_repointed ?? 0} refs repointed</Badge>}
              </div>
              {dupReport.groups.length > 0 && (
                <div className="max-h-72 overflow-auto border rounded">
                  <table className="w-full text-[11px]">
                    <thead className="bg-muted/40 sticky top-0">
                      <tr><th className="p-1.5 text-left">Category</th><th className="p-1.5 text-left">Key</th><th className="p-1.5 text-left">Survivor</th><th className="p-1.5 text-left">Will be merged</th></tr>
                    </thead>
                    <tbody>
                      {dupReport.groups.map((g, i) => (
                        <tr key={i} className="border-t">
                          <td className="p-1.5"><span className="font-mono">{g.category}</span></td>
                          <td className="p-1.5 font-mono">{g.key}</td>
                          <td className="p-1.5">{g.survivor_name}</td>
                          <td className="p-1.5 text-muted-foreground">{g.loser_names.join(' · ')}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>
      </>)}
        </TabsContent>
      </Tabs>

      <Dialog open={!!preview} onOpenChange={(o) => { if (!o) { setPreview(null); setDecisions({}); } }}>
        <DialogContent className="max-w-4xl max-h-[85vh] overflow-hidden flex flex-col">
          <DialogHeader>
            <DialogTitle>Review import</DialogTitle>
          </DialogHeader>
          {previewSummary && (
            <div className="flex flex-wrap gap-2 text-[11px]">
              <Badge variant="outline">New: {previewSummary.new}</Badge>
              <Badge variant="outline">Update: {previewSummary.update}</Badge>
              <Badge variant="outline">Unchanged: {previewSummary.unchanged}</Badge>
              <Badge variant="outline" className="border-warning/30 text-warning">Conflicts: {previewSummary.conflict}</Badge>
              {previewSummary.delete > 0 && <Badge variant="destructive">Delete: {previewSummary.delete}</Badge>}
              {previewSummary.invalid > 0 && <Badge variant="destructive">Invalid: {previewSummary.invalid}</Badge>}
              <div className="ml-auto flex gap-1">
                <Button size="sm" variant="ghost" className="h-6 text-[10px]" onClick={() => bulkSet('replace')}>Replace all conflicts</Button>
                <Button size="sm" variant="ghost" className="h-6 text-[10px]" onClick={() => bulkSet('keep')}>Keep all existing</Button>
                <Button size="sm" variant="ghost" className="h-6 text-[10px]" onClick={() => bulkSet('skip')}>Skip all</Button>
              </div>
            </div>
          )}
          <div className="flex-1 min-h-0 overflow-auto border rounded">
            <table className="w-full text-[11px]">
              <thead className="bg-muted/40 sticky top-0">
                <tr><th className="p-1.5 text-left">Type</th><th className="p-1.5 text-left">Code</th><th className="p-1.5 text-left">Name</th><th className="p-1.5 text-left">Status</th><th className="p-1.5 text-left">Action</th></tr>
              </thead>
              <tbody>
                {(preview || []).map((r, i) => {
                  const key = `${r.kind}:${r.code}`;
                  const action = r.status === 'conflict' ? (decisions[key] || 'replace') : (r.status === 'new' ? 'replace' : 'keep');
                  const displayName = String(r.incoming.data?.name ?? r.incoming.key ?? '');
                  return (
                    <tr key={i} className="border-t">
                      <td className="p-1.5">{r.kind}</td>
                      <td className="p-1.5 font-mono">{r.code}</td>
                      <td className="p-1.5 truncate max-w-[260px]">{displayName}</td>
                      <td className="p-1.5">
                        <Badge variant={r.status === 'conflict' ? 'outline' : r.status === 'invalid' ? 'destructive' : 'secondary'} className="text-[9px]">{r.status}</Badge>
                      </td>
                      <td className="p-1.5">
                        {r.status === 'conflict' ? (
                          <select value={action} onChange={(e) => setDecisions((d) => ({ ...d, [key]: e.target.value as any }))} className="text-[10px] border rounded px-1 py-0.5 bg-background">
                            <option value="replace">Replace</option>
                            <option value="keep">Keep existing</option>
                            <option value="skip">Skip</option>
                          </select>
                        ) : (
                          <span className="text-muted-foreground">{action}</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <DialogFooter>
            <Button variant="ghost" size="sm" onClick={() => { setPreview(null); setDecisions({}); }}>Cancel</Button>
            <Button size="sm" onClick={commitImport} disabled={importBusy} className="gap-1">
              {importBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />} Apply changes
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}