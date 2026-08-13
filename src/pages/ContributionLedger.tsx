/**
 * ContributionLedger — read-only reconciliation view for the Unified
 * Contribution Ledger while it runs in SHADOW MODE.
 *
 * Nothing on this screen moves money. Every claim here was written by the
 * database's `shadow_sync_invoice` trigger when an invoice or a payment was
 * saved, using the rate card that was effective on the invoice date. Postings
 * are append-only: an over-accrual is corrected by a negative counter-entry,
 * never by an edit.
 *
 * Read this page as: "if these rate cards had been live, this is what each
 * party would have earned on cash actually collected."
 */
import { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import Header from '@/components/Header';
import RelationalChip from '@/components/RelationalChip';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { formatBase } from '@/lib/money';
import { formatDate } from '@/lib/utils';
import { Info, Layers, TrendingUp, Users } from 'lucide-react';

type ClaimRow = {
  id: string;
  claim_type: string;
  party_entity_id: string | null;
  party_name_snapshot: string;
  party_kind_snapshot: string | null;
  basis: string;
  rate_percent: number | null;
  rate_amount: number | null;
  rate_effective_on: string;
  billed_base: number;
  currency: string;
  state: string;
  invoice_id: string | null;
  patient_id: string | null;
  created_at: string;
};

type PostingRow = {
  id: string;
  claim_id: string;
  posting_type: string;
  amount: number;
  is_shadow: boolean;
};

const TYPE_LABEL: Record<string, string> = {
  consultant_share: 'Consultant share',
  referral_fee: 'Referral fee',
  production_cost: 'Production cost',
  material_consumption: 'Material',
  vendor_charge: 'Vendor charge',
  other: 'Other',
};

export default function ContributionLedger() {
  const [claims, setClaims] = useState<ClaimRow[]>([]);
  const [postings, setPostings] = useState<PostingRow[]>([]);
  const [cardCount, setCardCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [c, p, s] = await Promise.all([
        supabase
          .from('contribution_claims')
          .select(
            'id, claim_type, party_entity_id, party_name_snapshot, party_kind_snapshot, basis, rate_percent, rate_amount, rate_effective_on, billed_base, currency, state, invoice_id, patient_id, created_at',
          )
          .order('created_at', { ascending: false })
          .limit(500),
        supabase
          .from('contribution_postings')
          .select('id, claim_id, posting_type, amount, is_shadow')
          .limit(2000),
        supabase.from('fee_schedules').select('id', { count: 'exact', head: true }).eq('is_active', true),
      ]);
      if (cancelled) return;
      if (c.error || p.error) setError(c.error?.message || p.error?.message || null);
      setClaims((c.data as ClaimRow[]) ?? []);
      setPostings((p.data as PostingRow[]) ?? []);
      setCardCount(s.count ?? 0);
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const accruedByClaim = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of postings) {
      if (p.posting_type !== 'accrual' && p.posting_type !== 'reversal') continue;
      m.set(p.claim_id, (m.get(p.claim_id) ?? 0) + Number(p.amount || 0));
    }
    return m;
  }, [postings]);

  const live = useMemo(() => claims.filter((c) => c.state !== 'void'), [claims]);

  const byParty = useMemo(() => {
    const m = new Map<string, { name: string; kind: string | null; entitlement: number; accrued: number; count: number; entityId: string | null }>();
    for (const c of live) {
      const key = c.party_entity_id ?? c.party_name_snapshot;
      const entitlement =
        c.basis === 'fixed'
          ? Number(c.rate_amount || 0)
          : Number(c.billed_base || 0) * (Number(c.rate_percent || 0) / 100);
      const cur = m.get(key) ?? {
        name: c.party_name_snapshot,
        kind: c.party_kind_snapshot,
        entitlement: 0,
        accrued: 0,
        count: 0,
        entityId: c.party_entity_id,
      };
      cur.entitlement += entitlement;
      cur.accrued += accruedByClaim.get(c.id) ?? 0;
      cur.count += 1;
      m.set(key, cur);
    }
    return [...m.values()].sort((a, b) => b.accrued - a.accrued);
  }, [live, accruedByClaim]);

  const totals = useMemo(
    () => ({
      accrued: byParty.reduce((s, p) => s + p.accrued, 0),
      entitlement: byParty.reduce((s, p) => s + p.entitlement, 0),
      parties: byParty.length,
    }),
    [byParty],
  );

  return (
    <div className="space-y-6 pb-16">
      <Header title="Contribution ledger" />

      <div className="px-4 space-y-6">
        <Alert>
          <Info className="h-4 w-4" />
          <AlertTitle>Shadow mode — nothing here is payable</AlertTitle>
          <AlertDescription>
            Figures are calculated automatically from invoices and cleared payments using the rate card
            effective on each invoice&apos;s date. Historical records are never re-priced, corrections are
            posted as counter-entries, and no payout can be made from this screen.
          </AlertDescription>
        </Alert>

        {cardCount === 0 && (
          <Alert>
            <Layers className="h-4 w-4" />
            <AlertTitle>No active rate cards yet</AlertTitle>
            <AlertDescription>
              Until a rate card exists for a consultant or clinic, nothing is recorded at all — which is why
              this ledger is empty. Add rate cards to start observing shadow figures.
            </AlertDescription>
          </Alert>
        )}

        {error && (
          <Alert variant="destructive">
            <AlertTitle>Could not load the ledger</AlertTitle>
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        <div className="grid gap-4 sm:grid-cols-3">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2">
                <TrendingUp className="h-4 w-4" /> Accrued on cleared cash
              </CardTitle>
            </CardHeader>
            <CardContent className="text-2xl font-semibold">{formatBase(totals.accrued)}</CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2">
                <Layers className="h-4 w-4" /> Full entitlement if collected
              </CardTitle>
            </CardHeader>
            <CardContent className="text-2xl font-semibold">{formatBase(totals.entitlement)}</CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2">
                <Users className="h-4 w-4" /> Parties tracked
              </CardTitle>
            </CardHeader>
            <CardContent className="text-2xl font-semibold">{totals.parties}</CardContent>
          </Card>
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">By party</CardTitle>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            {loading ? (
              <p className="text-sm text-muted-foreground">Loading…</p>
            ) : byParty.length === 0 ? (
              <p className="text-sm text-muted-foreground">No shadow claims recorded.</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Party</TableHead>
                    <TableHead>Kind</TableHead>
                    <TableHead className="text-right">Claims</TableHead>
                    <TableHead className="text-right">Entitlement</TableHead>
                    <TableHead className="text-right">Accrued</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {byParty.map((p) => (
                    <TableRow key={p.entityId ?? p.name}>
                      <TableCell className="font-medium">{p.name}</TableCell>
                      <TableCell className="text-muted-foreground">{p.kind ?? '—'}</TableCell>
                      <TableCell className="text-right">{p.count}</TableCell>
                      <TableCell className="text-right">{formatBase(p.entitlement)}</TableCell>
                      <TableCell className="text-right">{formatBase(p.accrued)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Claim detail</CardTitle>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            {live.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nothing to reconcile yet.</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Party</TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead>Rate (frozen)</TableHead>
                    <TableHead>Effective</TableHead>
                    <TableHead className="text-right">Invoice base</TableHead>
                    <TableHead className="text-right">Accrued</TableHead>
                    <TableHead>Linked</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {live.map((c) => (
                    <TableRow key={c.id}>
                      <TableCell className="font-medium">{c.party_name_snapshot}</TableCell>
                      <TableCell>
                        <Badge variant="secondary">{TYPE_LABEL[c.claim_type] ?? c.claim_type}</Badge>
                      </TableCell>
                      <TableCell>
                        {c.basis === 'fixed'
                          ? formatBase(c.rate_amount)
                          : `${Number(c.rate_percent ?? 0)}%`}
                      </TableCell>
                      <TableCell className="text-muted-foreground">{formatDate(c.rate_effective_on)}</TableCell>
                      <TableCell className="text-right">{formatBase(c.billed_base)}</TableCell>
                      <TableCell className="text-right">{formatBase(accruedByClaim.get(c.id) ?? 0)}</TableCell>
                      <TableCell className="space-x-1 whitespace-nowrap">
                        {c.invoice_id && (
                          <RelationalChip type="invoice" id={c.invoice_id} label="Invoice" variant="outline" />
                        )}
                        {c.patient_id && (
                          <RelationalChip type="patient" id={c.patient_id} label="Project" variant="outline" />
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
