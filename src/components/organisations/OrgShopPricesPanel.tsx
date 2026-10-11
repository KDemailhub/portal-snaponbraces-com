/**
 * Organisation Shop prices — what this organisation pays for catalogue items
 * (USD, same as Shop orders). Only the internal catalogue team may set them
 * (database enforces can_manage_catalogue); members see their prices read-only.
 * Product-level price applies to every variant of the item.
 */
import { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { toast } from 'sonner';
import { formatMoney } from '@/lib/money';
import { useCanManageCatalogue } from '@/hooks/useCanManageCatalogue';

type Product = { id: string; name: string; base_price: number | null };
type Row = { id: string; product_id: string; unit_price: number };

export default function OrgShopPricesPanel({ orgId }: { orgId: string }) {
  const { allowed: canEdit } = useCanManageCatalogue();
  const [products, setProducts] = useState<Product[]>([]);
  const [rows, setRows] = useState<Map<string, Row>>(new Map());
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  const load = async () => {
    const [p, o] = await Promise.all([
      supabase.from('products').select('id, name, base_price').eq('is_active', true).order('name').limit(2000),
      supabase.from('org_product_prices').select('id, product_id, unit_price').eq('org_id', orgId).is('variant_id', null).limit(2000),
    ]);
    setProducts((p.data as Product[]) ?? []);
    setRows(new Map(((o.data as Row[]) ?? []).map((r) => [r.product_id, r])));
  };
  useEffect(() => { load(); }, [orgId]);

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    const list = canEdit ? products : products.filter((p) => rows.has(p.id));
    return list.filter((p) => !s || p.name.toLowerCase().includes(s)).slice(0, 200);
  }, [products, rows, q, canEdit]);

  const save = async (p: Product) => {
    const value = Number(drafts[p.id]);
    if (drafts[p.id] === undefined || drafts[p.id] === '' || !Number.isFinite(value) || value < 0) { toast.error('Enter a price of 0 or more'); return; }
    setBusy(p.id);
    const existing = rows.get(p.id);
    const { error } = existing
      ? await supabase.from('org_product_prices').update({ unit_price: value, is_active: true }).eq('id', existing.id)
      : await supabase.from('org_product_prices').insert({ org_id: orgId, product_id: p.id, variant_id: null, unit_price: value });
    setBusy(null);
    if (error) { toast.error(error.message); return; }
    toast.success(`${p.name}: organisation price saved`);
    setDrafts((d) => { const n = { ...d }; delete n[p.id]; return n; });
    load();
  };

  const reset = async (p: Product) => {
    const r = rows.get(p.id); if (!r) return;
    setBusy(p.id);
    const { error } = await supabase.from('org_product_prices').delete().eq('id', r.id);
    setBusy(null);
    if (error) { toast.error(error.message); return; }
    toast.success(`${p.name}: back to catalogue price`);
    load();
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Shop prices</CardTitle>
        <p className="text-sm text-muted-foreground">What this organisation pays in the Shop, in USD. Blank uses the catalogue price. Set by the internal team only.</p>
      </CardHeader>
      <CardContent className="space-y-3">
        <Input placeholder="Search product" value={q} onChange={(e) => setQ(e.target.value)} className="max-w-xs" />
        {shown.length === 0 ? <p className="text-sm text-muted-foreground">{canEdit ? 'No products found.' : 'This organisation pays catalogue prices.'}</p> : (
          <Table>
            <TableHeader><TableRow><TableHead>Product</TableHead><TableHead className="text-right">Catalogue</TableHead><TableHead className="text-right">This organisation</TableHead><TableHead /></TableRow></TableHeader>
            <TableBody>
              {shown.map((p) => {
                const o = rows.get(p.id);
                return (
                  <TableRow key={p.id}>
                    <TableCell className="font-medium">{p.name}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatMoney(Number(p.base_price ?? 0), 'USD')}</TableCell>
                    <TableCell className="text-right">
                      {canEdit ? (
                        <Input type="number" min={0} step="0.01" className="ml-auto h-8 w-32 text-right" placeholder="catalogue"
                          value={drafts[p.id] ?? (o ? String(o.unit_price) : '')}
                          onChange={(e) => setDrafts((d) => ({ ...d, [p.id]: e.target.value }))} />
                      ) : o ? <span className="tabular-nums">{formatMoney(o.unit_price, 'USD')}</span> : <Badge variant="outline">Catalogue</Badge>}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-right">
                      {canEdit && <>
                        <Button size="sm" variant="outline" disabled={busy === p.id || drafts[p.id] === undefined} onClick={() => save(p)}>Save</Button>
                        {o && <Button size="sm" variant="ghost" disabled={busy === p.id} onClick={() => reset(p)}>Use catalogue</Button>}
                      </>}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}
