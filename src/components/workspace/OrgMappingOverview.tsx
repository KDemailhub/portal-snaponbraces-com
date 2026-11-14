/**
 * Super-admin overview: per organisation, what is mapped and priced —
 * clinic procedure prices, Shop prices, doctor share terms, fee schedules,
 * own stockroom items, bill prefix and currency. Read-only; each row links
 * to that organisation's Finance tab where the values are edited.
 */
import { useEffect, useState } from 'react';
import { Link } from '@/lib/router-compat';
import { supabase } from '@/integrations/supabase/client';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ChevronRight } from 'lucide-react';

type Row = {
  id: string; name: string; kind: string; currency: string | null; prefix: string | null;
  procedures: number; shop: number; terms: number; schedules: number; stock: number; modulesOn: number;
};

function countBy(rows: Array<{ org_id: string | null }> | null) {
  const m = new Map<string, number>();
  for (const r of rows ?? []) if (r.org_id) m.set(r.org_id, (m.get(r.org_id) ?? 0) + 1);
  return m;
}

export default function OrgMappingOverview() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const [o, pp, sp, pt, fs, inv, mods] = await Promise.all([
        supabase.from('organisations').select('id, name, kind, default_currency, invoice_prefix').is('archived_at', null).order('name').limit(500),
        supabase.from('org_procedure_prices').select('org_id').eq('is_active', true).limit(10000),
        supabase.from('org_product_prices').select('org_id').eq('is_active', true).limit(10000),
        supabase.from('party_finance_terms').select('org_id').eq('is_active', true).limit(10000),
        supabase.from('fee_schedules').select('org_id').eq('is_active', true).limit(10000),
        supabase.from('inventory_items').select('org_id').not('org_id', 'is', null).limit(10000),
        supabase.from('org_modules').select('org_id').eq('enabled', true).limit(10000),
      ]);
      const err = [o, pp, sp, pt, fs, inv, mods].find((r) => r.error)?.error;
      if (err) { setError(err.message); return; }
      const c = [pp, sp, pt, fs, inv, mods].map((r) => countBy(r.data as never));
      setRows(((o.data ?? []) as Array<{ id: string; name: string; kind: string; default_currency: string | null; invoice_prefix: string | null }>).map((x) => ({
        id: x.id, name: x.name, kind: x.kind, currency: x.default_currency, prefix: x.invoice_prefix,
        procedures: c[0].get(x.id) ?? 0, shop: c[1].get(x.id) ?? 0, terms: c[2].get(x.id) ?? 0,
        schedules: c[3].get(x.id) ?? 0, stock: c[4].get(x.id) ?? 0, modulesOn: c[5].get(x.id) ?? 0,
      })));
    })();
  }, []);

  if (error) return <Card className="p-4 text-sm text-destructive">Couldn't load the overview: {error}</Card>;
  if (!rows) return <Skeleton className="h-40 w-full" />;

  const n = (v: number, label: string) =>
    v ? <Badge variant="secondary">{v}</Badge> : <span className="text-xs text-muted-foreground" title={`No ${label} — uses the standard`}>Standard</span>;

  return (
    <Card className="overflow-x-auto">
      <div className="p-4 pb-2">
        <div className="font-medium">Pricing & mapping by organisation</div>
        <p className="text-sm text-muted-foreground">
          "Standard" means the organisation uses your app-wide price or setting. Open a row to change it on that organisation's Finance tab.
        </p>
      </div>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Organisation</TableHead>
            <TableHead>Currency</TableHead>
            <TableHead>Bill prefix</TableHead>
            <TableHead>Procedure prices</TableHead>
            <TableHead>Shop prices</TableHead>
            <TableHead>Doctor share terms</TableHead>
            <TableHead>Share rates</TableHead>
            <TableHead>Own stock items</TableHead>
            <TableHead>Features on</TableHead>
            <TableHead />
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r) => (
            <TableRow key={r.id}>
              <TableCell className="font-medium">{r.name}<div className="text-xs capitalize text-muted-foreground">{r.kind}</div></TableCell>
              <TableCell>{r.currency ?? 'USD'}</TableCell>
              <TableCell>{r.prefix ?? <span className="text-xs text-muted-foreground">INV</span>}</TableCell>
              <TableCell>{n(r.procedures, 'procedure prices')}</TableCell>
              <TableCell>{n(r.shop, 'shop prices')}</TableCell>
              <TableCell>{n(r.terms, 'share terms')}</TableCell>
              <TableCell>{n(r.schedules, 'rate cards')}</TableCell>
              <TableCell>{r.stock ? <Badge variant="secondary">{r.stock}</Badge> : <span className="text-xs text-muted-foreground">None</span>}</TableCell>
              <TableCell>{r.modulesOn}</TableCell>
              <TableCell>
                <Link to={`/organisations/${r.id}?tab=finance`} aria-label={`Open ${r.name} finance`} className="inline-flex rounded p-1 hover:bg-muted">
                  <ChevronRight className="h-4 w-4" />
                </Link>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Card>
  );
}
