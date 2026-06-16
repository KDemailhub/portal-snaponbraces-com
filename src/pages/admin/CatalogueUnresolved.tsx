/**
 * CatalogueUnresolved — surfaces catalogue rows that need attention:
 * missing cross-links, empty BOMs, orphan inventory references, etc.
 * Read-only; every row links to the right single-row editor (Presets,
 * Inventory, BOM dialog) so admins can fix without leaving Catalogue.
 */
import { useEffect, useMemo, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Loader2, AlertTriangle, ExternalLink, RefreshCw, Download } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { Link } from 'react-router-dom';

type Issue = {
  kind: string;
  id: string;
  name: string;
  problem: string;
  fixTo?: string;
  severity: 'warn' | 'info';
};

const KIND_LABEL: Record<string, string> = {
  procedure_no_bom: 'Procedure · no BOM',
  bom_orphan: 'BOM · orphan item',
  item_unused: 'Inventory · unused',
  service_no_link: 'Service · no procedure link',
  procedure_no_fee: 'Procedure · no default fee',
  no_specialty: 'No specialty group',
  request_no_wo: 'Request type · no work order',
  consent_empty: 'Consent · empty body',
  tag_bad_scope: 'Tag · invalid scope',
  low_stock: 'Inventory · low stock',
};

export default function CatalogueUnresolved() {
  const [loading, setLoading] = useState(true);
  const [issues, setIssues] = useState<Issue[]>([]);
  const [filter, setFilter] = useState<string>('all');

  const load = async () => {
    setLoading(true);
    const sb: any = supabase;
    const [procs, items, services, requestTypes, consents, tags, lowStock] = await Promise.all([
      sb.from('presets').select('id,code,name,mappings,unit_price,specialty_group').eq('type', 'procedure').eq('is_deleted', false).eq('active', true).limit(10000),
      sb.from('inventory_items').select('id,name,current_stock,min_stock').eq('is_deleted', false).limit(10000),
      sb.from('presets').select('id,code,name,mappings').eq('type', 'service').eq('is_deleted', false).eq('active', true).limit(10000),
      sb.from('presets').select('id,name,mappings').eq('category', 'request_type').eq('is_deleted', false).eq('active', true).limit(10000),
      sb.from('consent_templates').select('id,name,body_html').limit(10000),
      sb.from('presets').select('id,name,description').eq('category', 'tag').eq('is_deleted', false).limit(10000),
      sb.from('inventory_items').select('id,name,current_stock,min_stock').eq('is_deleted', false).limit(10000),
    ]);

    const out: Issue[] = [];
    const itemById = new Map<string, any>((items.data || []).map((i: any) => [i.id, i]));
    const referencedItems = new Set<string>();

    (procs.data || []).forEach((p: any) => {
      const bom = Array.isArray(p.mappings?.bom) ? p.mappings.bom : [];
      if (bom.length === 0) {
        out.push({ kind: 'procedure_no_bom', id: p.id, name: `${p.code || ''} ${p.name}`.trim(), problem: 'No materials mapped — inventory will not auto-deduct', fixTo: '/preset-forms', severity: 'info' });
      } else {
        bom.forEach((l: any) => {
          if (l.inventory_item_id) {
            referencedItems.add(l.inventory_item_id);
            if (!itemById.has(l.inventory_item_id)) {
              out.push({ kind: 'bom_orphan', id: `${p.id}:${l.inventory_item_id}`, name: `${p.code || ''} ${p.name}`.trim(), problem: 'BOM line points to a deleted inventory item', fixTo: '/preset-forms', severity: 'warn' });
            }
          }
        });
      }
      if (p.unit_price == null) {
        out.push({ kind: 'procedure_no_fee', id: p.id, name: `${p.code || ''} ${p.name}`.trim(), problem: 'No default fee set', fixTo: '/preset-forms', severity: 'info' });
      }
      if (!p.specialty_group) {
        out.push({ kind: 'no_specialty', id: p.id, name: `${p.code || ''} ${p.name}`.trim(), problem: 'Specialty group missing — colour coding broken', fixTo: '/preset-forms', severity: 'info' });
      }
    });

    (items.data || []).forEach((i: any) => {
      if (!referencedItems.has(i.id)) {
        out.push({ kind: 'item_unused', id: i.id, name: i.name, problem: 'Not referenced by any procedure BOM', fixTo: '/inventory', severity: 'info' });
      }
    });

    (lowStock.data || []).forEach((i: any) => {
      if ((i.min_stock ?? 0) > 0 && (i.current_stock ?? 0) <= (i.min_stock ?? 0)) {
        out.push({ kind: 'low_stock', id: i.id, name: i.name, problem: `Stock ${i.current_stock} ≤ min ${i.min_stock}`, fixTo: '/inventory', severity: 'warn' });
      }
    });

    (services.data || []).forEach((s: any) => {
      if (!s.mappings?.linked_code) {
        out.push({ kind: 'service_no_link', id: s.id, name: `${s.code || ''} ${s.name}`.trim(), problem: 'Not linked to a procedure', fixTo: '/preset-forms', severity: 'info' });
      }
    });

    (requestTypes.data || []).forEach((r: any) => {
      if (!r.mappings?.work_order_preset_id && !r.mappings?.linked_code) {
        out.push({ kind: 'request_no_wo', id: r.id, name: r.name, problem: 'No linked work-order preset', fixTo: '/preset-forms', severity: 'info' });
      }
    });

    (consents.data || []).forEach((c: any) => {
      if (!c.body_html || !String(c.body_html).trim()) {
        out.push({ kind: 'consent_empty', id: c.id, name: c.name, problem: 'Empty consent body', fixTo: '/consent-forms', severity: 'warn' });
      }
    });

    (tags.data || []).forEach((t: any) => {
      const scope = String(t.description || '').trim();
      if (scope && !['case', 'patient', 'job', 'plan'].includes(scope)) {
        out.push({ kind: 'tag_bad_scope', id: t.id, name: t.name, problem: `Invalid scope "${scope}"`, fixTo: '/preset-forms', severity: 'warn' });
      }
    });

    setIssues(out);
    setLoading(false);
  };

  useEffect(() => { load(); }, []);

  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    issues.forEach((i) => { c[i.kind] = (c[i.kind] || 0) + 1; });
    return c;
  }, [issues]);

  const visible = filter === 'all' ? issues : issues.filter((i) => i.kind === filter);

  const exportCsv = () => {
    const rows = [['kind', 'name', 'problem'], ...visible.map((i) => [KIND_LABEL[i.kind] || i.kind, i.name, i.problem])];
    const csv = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = 'catalogue-unresolved.csv';
    document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 0);
  };

  return (
    <Card>
      <CardHeader className="pb-2 flex flex-row items-center justify-between">
        <CardTitle className="text-base flex items-center gap-2"><AlertTriangle className="h-4 w-4 text-amber-600" /> Unresolved · {issues.length}</CardTitle>
        <div className="flex gap-2">
          <Button size="sm" variant="ghost" onClick={load} disabled={loading} className="gap-1"><RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Rescan</Button>
          <Button size="sm" variant="outline" onClick={exportCsv} disabled={!visible.length} className="gap-1"><Download className="h-3.5 w-3.5" /> CSV</Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-xs text-muted-foreground">Rows that need cross-wiring. Click <em>Fix</em> to open the right editor; the issue clears once saved and you rescan.</p>
        <div className="flex flex-wrap gap-1.5">
          <Badge variant={filter === 'all' ? 'default' : 'outline'} className="cursor-pointer" onClick={() => setFilter('all')}>All · {issues.length}</Badge>
          {Object.entries(counts).map(([k, n]) => (
            <Badge key={k} variant={filter === k ? 'default' : 'outline'} className="cursor-pointer text-[10px]" onClick={() => setFilter(k)}>
              {KIND_LABEL[k] || k} · {n}
            </Badge>
          ))}
        </div>
        {loading ? (
          <div className="text-xs text-muted-foreground flex items-center gap-2"><Loader2 className="h-3 w-3 animate-spin" /> Scanning…</div>
        ) : visible.length === 0 ? (
          <div className="text-sm text-muted-foreground text-center py-8">Nothing unresolved. 🎉</div>
        ) : (
          <div className="rounded-md border max-h-[60vh] overflow-auto">
            <table className="w-full text-xs">
              <thead className="bg-muted/40 sticky top-0">
                <tr><th className="text-left p-2">Kind</th><th className="text-left p-2">Item</th><th className="text-left p-2">Problem</th><th className="p-2"></th></tr>
              </thead>
              <tbody>
                {visible.slice(0, 500).map((i, idx) => (
                  <tr key={idx} className="border-t">
                    <td className="p-2"><Badge variant={i.severity === 'warn' ? 'destructive' : 'secondary'} className="text-[10px]">{KIND_LABEL[i.kind] || i.kind}</Badge></td>
                    <td className="p-2 truncate max-w-[260px]">{i.name}</td>
                    <td className="p-2 text-muted-foreground">{i.problem}</td>
                    <td className="p-2 text-right">
                      {i.fixTo && (
                        <Link to={i.fixTo} className="inline-flex items-center gap-1 text-primary hover:underline"><ExternalLink className="h-3 w-3" /> Fix</Link>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {visible.length > 500 && <div className="p-2 text-[11px] text-muted-foreground text-center">Showing first 500 of {visible.length}.</div>}
          </div>
        )}
      </CardContent>
    </Card>
  );
}