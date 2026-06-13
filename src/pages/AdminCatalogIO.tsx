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
import { useEffect, useMemo, useState } from 'react';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Loader2, Database, RefreshCw, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { SPECIALTIES, specialtyColor } from '@/lib/specialty-colors';
import { toast } from 'sonner';

interface SpecCount { specialty_group: string | null; type: string; n: number }

export default function AdminCatalogIO() {
  useDocumentTitle('Clinical Catalog · Admin');
  const [counts, setCounts] = useState<SpecCount[]>([]);
  const [loading, setLoading] = useState(true);
  const [seeding, setSeeding] = useState(false);

  const loadCounts = async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from('presets')
      .select('specialty_group, type')
      .in('type', ['icd10', 'procedure'])
      .eq('is_deleted', false)
      .limit(2000);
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

  const totals = useMemo(() => {
    let icd = 0, cdt = 0, unassigned = 0;
    counts.forEach((c) => {
      if (c.type === 'icd10') icd += c.n;
      if (c.type === 'procedure') cdt += c.n;
      if (!c.specialty_group) unassigned += c.n;
    });
    return { icd, cdt, unassigned };
  }, [counts]);

  const runSeed = async () => {
    if (!confirm('Hard-replace all ICD-10 + CDT presets? Existing rows will be permanently deleted and reseeded from the bundled colour-coded catalog.')) return;
    setSeeding(true);
    try {
      const { data, error } = await supabase.functions.invoke('seed-clinical-catalog', { body: {} });
      if (error) throw error;
      const d = data as { ok?: boolean; icd10_count?: number; cdt_count?: number; total_inserted?: number; error?: string };
      if (!d.ok) throw new Error(d.error || 'Seed failed');
      toast.success(`Catalog rebuilt: ${d.icd10_count} ICD-10 + ${d.cdt_count} CDT = ${d.total_inserted} rows`);
      await loadCounts();
    } catch (e: any) {
      toast.error(e?.message || 'Failed to seed catalog');
    } finally {
      setSeeding(false);
    }
  };

  return (
    <div className="p-4 md:p-6 max-w-5xl mx-auto space-y-4">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold flex items-center gap-2"><Database className="h-5 w-5" /> Clinical Catalog</h1>
        <p className="text-sm text-muted-foreground">Manage ICD-10 diagnostic findings and CDT procedure / fee presets. Colour-coded by the 10 dental specialty groups.</p>
      </header>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Catalog status</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid grid-cols-3 gap-3">
            <div className="rounded-md border p-3"><div className="text-[11px] text-muted-foreground">ICD-10 findings</div><div className="text-xl font-semibold">{totals.icd}</div></div>
            <div className="rounded-md border p-3"><div className="text-[11px] text-muted-foreground">CDT procedures</div><div className="text-xl font-semibold">{totals.cdt}</div></div>
            <div className="rounded-md border p-3"><div className="text-[11px] text-muted-foreground flex items-center gap-1">{totals.unassigned > 0 && <AlertTriangle className="h-3 w-3 text-amber-600" />}Unassigned specialty</div><div className="text-xl font-semibold">{totals.unassigned}</div></div>
          </div>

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
            <Badge variant="outline" className="gap-1 text-[10px]"><CheckCircle2 className="h-3 w-3 text-green-600" />Catalog populated</Badge>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-base">Bulk import / export</CardTitle></CardHeader>
        <CardContent className="space-y-2 text-xs text-muted-foreground">
          <p>Coming next: download the current catalog as an XLSX template, edit pricing or codes, and upload to apply changes. Duplicate codes will trigger a conflict resolution dialog (Keep existing / Replace / Skip per row).</p>
        </CardContent>
      </Card>
    </div>
  );
}