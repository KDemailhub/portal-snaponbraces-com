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
import { Loader2, AlertTriangle, ExternalLink, RefreshCw, Download, Wrench } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { Link } from '@/lib/router-compat';
import CatalogueEditSheet from '@/components/catalogue/CatalogueEditSheet';
import type { CatalogKind } from '@/lib/catalog-xlsx';

type Issue = {
  kind: string;
  id: string;
  name: string;
  problem: string;
  fixTo?: string;
  /** When set, "Fix" opens the inline CatalogueEditSheet instead of routing away. */
  fixSheet?: { kind: CatalogKind; editId: string };
  severity: 'warn' | 'info';
};

const KIND_LABEL: Record<string, string> = {
  procedure_no_bom: 'Procedure · no BOM',
  procedure_no_icd: 'Procedure · no diagnosis link',
  procedure_no_consent: 'Procedure · no consent template',
  bom_orphan: 'BOM · orphan item',
  item_unused: 'Inventory · unused',
  service_no_link: 'Service · no procedure link',
  service_no_fee: 'Service · no fee or price',
  expense_no_category: 'Expense item · no category',
  request_no_wo: 'Request type · no work order',
  procedure_no_fee: 'Procedure · no default fee',
  no_specialty: 'No specialty group',
  consent_empty: 'Consent · empty body',
  consent_orphan: 'Consent · never linked to procedure',
  tag_bad_scope: 'Tag · invalid scope',
  tag_unused: 'Tag · never used (warn)',
  low_stock: 'Inventory · low stock',
};

export default function CatalogueUnresolved() {
  const [loading, setLoading] = useState(true);
  const [issues, setIssues] = useState<Issue[]>([]);
  const [filter, setFilter] = useState<string>('all');
  const [editSheet, setEditSheet] = useState<{ kind: CatalogKind; editId: string } | null>(null);

  const load = async () => {
    setLoading(true);
    const sb: any = supabase;
    const [procs, items, services, requestTypes, consents, tags, lowStock, expenseItems] = await Promise.all([
      sb.from('presets').select('id,code,name,mappings,unit_price,specialty_group').eq('type', 'procedure').eq('is_deleted', false).eq('active', true).limit(10000),
      sb.from('inventory_items').select('id,name,current_stock,min_stock').eq('is_deleted', false).limit(10000),
      sb.from('presets').select('id,code,name,mappings,unit_price,tax_rate').eq('type', 'service').eq('is_deleted', false).eq('active', true).limit(10000),
      sb.from('presets').select('id,name,mappings').eq('category', 'request_type').eq('is_deleted', false).eq('active', true).limit(10000),
      sb.from('consent_templates').select('id,name,body_html').limit(10000),
      sb.from('presets').select('id,name,description').eq('category', 'tag').eq('is_deleted', false).limit(10000),
      sb.from('inventory_items').select('id,name,current_stock,min_stock').eq('is_deleted', false).limit(10000),
      sb.from('presets').select('id,name,category').eq('category', 'expense_item').eq('is_deleted', false).limit(10000),
    ]);

    const out: Issue[] = [];
    const itemById = new Map<string, any>((items.data || []).map((i: any) => [i.id, i]));
    const referencedItems = new Set<string>();
    const consentRefs = new Set<string>();

    (procs.data || []).forEach((p: any) => {
      const bom = Array.isArray(p.mappings?.bom) ? p.mappings.bom : [];
      const nm = `${p.code || ''} ${p.name}`.trim();
      if (bom.length === 0) {
        out.push({ kind: 'procedure_no_bom', id: p.id, name: nm, problem: 'No materials mapped — inventory will not auto-deduct', fixSheet: { kind: 'procedure', editId: p.id }, severity: 'info' });
      } else {
        bom.forEach((l: any) => {
          if (l.inventory_item_id) {
            referencedItems.add(l.inventory_item_id);
            if (!itemById.has(l.inventory_item_id)) {
              out.push({ kind: 'bom_orphan', id: `${p.id}:${l.inventory_item_id}`, name: nm, problem: 'BOM line points to a deleted inventory item', fixSheet: { kind: 'procedure', editId: p.id }, severity: 'warn' });
            }
          }
        });
      }
      if (p.unit_price == null) {
        out.push({ kind: 'procedure_no_fee', id: p.id, name: nm, problem: 'No default fee set', fixSheet: { kind: 'procedure', editId: p.id }, severity: 'info' });
      }
      if (!p.specialty_group) {
        out.push({ kind: 'no_specialty', id: p.id, name: nm, problem: 'Specialty group missing — colour coding broken', fixSheet: { kind: 'procedure', editId: p.id }, severity: 'info' });
      }
      // New: procedures should ideally map to one or more ICD-10 diagnoses.
      const dx = Array.isArray(p.mappings?.diagnosis_codes) ? p.mappings.diagnosis_codes : [];
      if (dx.length === 0) {
        out.push({ kind: 'procedure_no_icd', id: p.id, name: nm, problem: 'No diagnosis (ICD-10) linked', fixSheet: { kind: 'procedure', editId: p.id }, severity: 'info' });
      }
      // New: procedures performed on patients typically need a consent template.
      const consentId = p.mappings?.consent_template_id;
      if (!consentId) {
        out.push({ kind: 'procedure_no_consent', id: p.id, name: nm, problem: 'No consent template linked', fixSheet: { kind: 'procedure', editId: p.id }, severity: 'info' });
      } else {
        consentRefs.add(consentId);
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
      const nm = `${s.code || ''} ${s.name}`.trim();
      if (!s.mappings?.linked_code) {
        out.push({ kind: 'service_no_link', id: s.id, name: nm, problem: 'Not linked to a procedure', fixSheet: { kind: 'service', editId: s.id }, severity: 'info' });
      }
      if (s.unit_price == null) {
        out.push({ kind: 'service_no_fee', id: s.id, name: nm, problem: 'No price set — invoices will need manual entry', fixSheet: { kind: 'service', editId: s.id }, severity: 'info' });
      }
    });

    (requestTypes.data || []).forEach((r: any) => {
      if (!r.mappings?.work_order_preset_id && !r.mappings?.linked_code) {
        out.push({ kind: 'request_no_wo', id: r.id, name: r.name, problem: 'No linked work-order preset — kanban will stall', fixSheet: { kind: 'request_type', editId: r.id }, severity: 'info' });
      }
    });

    (consents.data || []).forEach((c: any) => {
      if (!c.body_html || !String(c.body_html).trim()) {
        out.push({ kind: 'consent_empty', id: c.id, name: c.name, problem: 'Empty consent body', fixTo: '/consent-forms', severity: 'warn' });
      }
      if (!consentRefs.has(c.id)) {
        out.push({ kind: 'consent_orphan', id: c.id, name: c.name, problem: 'Never linked to a procedure', fixTo: '/consent-forms', severity: 'info' });
      }
    });

    (tags.data || []).forEach((t: any) => {
      const scope = String(t.description || '').trim();
      if (scope && !['case', 'patient', 'job', 'plan'].includes(scope)) {
        out.push({ kind: 'tag_bad_scope', id: t.id, name: t.name, problem: `Invalid scope "${scope}"`, fixSheet: { kind: 'tag', editId: t.id }, severity: 'warn' });
      }
    });

    (expenseItems.data || []).forEach((e: any) => {
      if (!e.category || !String(e.category).trim()) {
        out.push({ kind: 'expense_no_category', id: e.id, name: e.name, problem: 'No category — P&L groups will be wrong', fixSheet: { kind: 'expense_item', editId: e.id }, severity: 'info' });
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
                      {i.fixSheet ? (
                        <button onClick={() => setEditSheet(i.fixSheet!)} className="inline-flex items-center gap-1 text-primary hover:underline">
                          <Wrench className="h-3 w-3" /> Fix
                        </button>
                      ) : i.fixTo ? (
                        <Link to={i.fixTo} className="inline-flex items-center gap-1 text-primary hover:underline"><ExternalLink className="h-3 w-3" /> Fix</Link>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {visible.length > 500 && <div className="p-2 text-[11px] text-muted-foreground text-center">Showing first 500 of {visible.length}.</div>}
          </div>
        )}
      </CardContent>

      {editSheet && (
        <CatalogueEditSheet
          kind={editSheet.kind}
          editId={editSheet.editId}
          open={!!editSheet}
          onOpenChange={(o) => { if (!o) setEditSheet(null); }}
          onSaved={() => { setEditSheet(null); load(); }}
        />
      )}
    </Card>
  );
}