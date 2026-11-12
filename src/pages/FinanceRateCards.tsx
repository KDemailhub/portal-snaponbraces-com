/**
 * FinanceRateCards — the admin surface for the Unified Contribution Ledger.
 *
 * Two things live here:
 *  1. Rate cards (`fee_schedules` + `fee_schedule_lines`) — the percentage or
 *     fixed fee a party earns, effective-dated so historical invoices are
 *     never re-priced.
 *  2. Settlement terms (`party_finance_terms`) — per-party rules: share model,
 *     accrual grain, TDS timing, who carries GST, how production cost and
 *     material consumption are treated, credit expiry and refundability.
 *
 * Multi-org: rows are scoped by organisation in the database. Admins see and
 * manage everything; the primary contact of an organisation manages only that
 * organisation's cards. Read-only viewers see the same lists without controls.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import Header from '@/components/Header';
import { useRole } from '@/hooks/useRole';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { formatDate } from '@/lib/utils';
import { safeNum, round2 } from '@/lib/money';
import { toast } from 'sonner';
import { Info, Plus, Percent, Users, ShieldCheck } from 'lucide-react';

const CLAIM_TYPES = [
  { v: 'consultant_share', l: 'Consultant share' },
  { v: 'referral_fee', l: 'Referral fee' },
  { v: 'production_cost', l: 'Production cost' },
  { v: 'material_consumption', l: 'Material consumption' },
  { v: 'vendor_charge', l: 'Vendor charge' },
  { v: 'other', l: 'Other' },
];

type Org = { id: string; name: string; is_default: boolean | null };
type Entity = { id: string; entity_name: string; entity_type: string | null; org_id: string | null };

type Line = {
  id: string;
  schedule_id: string;
  basis: string;
  percent: number | null;
  amount: number | null;
  tier_min: number | null;
  tier_max: number | null;
  service_label: string | null;
};

type Schedule = {
  id: string;
  org_id: string | null;
  layer: string;
  claim_type: string | null;
  party_entity_id: string | null;
  name: string;
  currency: string;
  effective_from: string;
  effective_to: string | null;
  is_active: boolean;
  notes: string | null;
};

type Terms = {
  id: string;
  org_id: string | null;
  party_entity_id: string | null;
  share_model: string;
  flat_percent: number | null;
  accrual_grain: string;
  payout_cycle: string;
  tds_percent: number | null;
  tds_timing: string;
  gst_liability: string;
  cost_treatment: string;
  material_attribution: string;
  credit_expiry_days: number | null;
  advance_refundable_to: string;
  is_active: boolean;
  notes: string | null;
};

const emptyCard = {
  name: '',
  org_id: '',
  claim_type: 'consultant_share',
  party_entity_id: '',
  effective_from: new Date().toISOString().slice(0, 10),
  basis: 'percent_of_collected',
  percent: '',
  amount: '',
  notes: '',
};

const emptyTerms = {
  org_id: '',
  party_entity_id: '',
  share_model: 'flat',
  flat_percent: '',
  accrual_grain: 'invoice',
  payout_cycle: 'monthly',
  tds_percent: '',
  tds_timing: 'at_payout',
  gst_liability: 'party',
  cost_treatment: 'per_case',
  material_attribution: 'job',
  credit_expiry_days: '365',
  advance_refundable_to: 'cash_or_credit',
  notes: '',
};

export default function FinanceRateCards() {
  const { isAdmin } = useRole();
  const [orgs, setOrgs] = useState<Org[]>([]);
  const [entities, setEntities] = useState<Entity[]>([]);
  const [schedules, setSchedules] = useState<Schedule[]>([]);
  const [lines, setLines] = useState<Line[]>([]);
  const [terms, setTerms] = useState<Terms[]>([]);
  const [manageOrgs, setManageOrgs] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [cardOpen, setCardOpen] = useState(false);
  const [termsOpen, setTermsOpen] = useState(false);
  const [card, setCard] = useState({ ...emptyCard });
  const [tf, setTf] = useState({ ...emptyTerms });
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const [o, e, s, l, t, mine] = await Promise.all([
      supabase.from('organisations').select('id, name, is_default').order('name'),
      supabase
        .from('settings_entities')
        .select('id, entity_name, entity_type, org_id')
        .eq('is_deleted', false)
        .in('entity_type', ['clinic', 'doctor', 'lab', 'company', 'vendor'])
        .order('entity_name')
        .limit(2000),
      supabase.from('fee_schedules').select('*').order('effective_from', { ascending: false }).limit(500),
      supabase.from('fee_schedule_lines').select('id, schedule_id, basis, percent, amount, tier_min, tier_max, service_label').limit(2000),
      supabase.from('party_finance_terms').select('*').order('created_at', { ascending: false }).limit(500),
      supabase.rpc('my_org_ids'),
    ]);
    const firstErr = o.error || e.error || s.error || l.error || t.error;
    setError(firstErr?.message ?? null);
    setOrgs((o.data as Org[]) ?? []);
    setEntities(((e.data as Entity[]) ?? []).filter((x) => x.entity_name));
    setSchedules((s.data as Schedule[]) ?? []);
    setLines((l.data as Line[]) ?? []);
    setTerms((t.data as Terms[]) ?? []);
    const ids = Array.isArray(mine.data)
      ? (mine.data as unknown[]).map((r) => (typeof r === 'string' ? r : (r as { my_org_ids?: string })?.my_org_ids)).filter(Boolean)
      : [];
    setManageOrgs(new Set(ids as string[]));
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const entityName = useCallback(
    (id: string | null) => (id ? entities.find((x) => x.id === id)?.entity_name ?? 'Unknown party' : 'Any party'),
    [entities],
  );
  const orgName = useCallback(
    (id: string | null) => (id ? orgs.find((x) => x.id === id)?.name ?? 'Unknown organisation' : 'All organisations'),
    [orgs],
  );

  /** Admins manage every org; an org primary manages only their own. */
  const canManage = useCallback(
    (orgId: string | null) => isAdmin || (!!orgId && manageOrgs.has(orgId)),
    [isAdmin, manageOrgs],
  );
  const canCreate = isAdmin || manageOrgs.size > 0;

  const lineFor = useCallback((scheduleId: string) => lines.filter((l) => l.schedule_id === scheduleId), [lines]);

  const orgOptions = useMemo(
    () => (isAdmin ? orgs : orgs.filter((o) => manageOrgs.has(o.id))),
    [isAdmin, orgs, manageOrgs],
  );

  useEffect(() => {
    // Default the org picker to the only organisation the user can manage.
    if (orgOptions.length === 1) {
      setCard((c) => (c.org_id ? c : { ...c, org_id: orgOptions[0].id }));
      setTf((c) => (c.org_id ? c : { ...c, org_id: orgOptions[0].id }));
    }
  }, [orgOptions]);

  async function saveCard() {
    if (!card.name.trim()) return toast.error('Give the rate card a name');
    if (!card.org_id) return toast.error('Choose the organisation this card belongs to');
    if (!card.party_entity_id) return toast.error('Choose the party this card applies to');
    const pct = card.basis === 'percent_of_collected' ? round2(safeNum(card.percent)) : null;
    const amt = card.basis === 'fixed' ? round2(safeNum(card.amount)) : null;
    if (card.basis === 'percent_of_collected' && (pct === null || pct <= 0 || pct > 100))
      return toast.error('Percentage must be between 0 and 100');
    if (card.basis === 'fixed' && (amt === null || amt <= 0)) return toast.error('Fixed fee must be greater than zero');

    setSaving(true);
    const { data, error: sErr } = await supabase
      .from('fee_schedules')
      .insert({
        org_id: card.org_id,
        layer: 'claim',
        claim_type: card.claim_type,
        party_entity_id: card.party_entity_id,
        name: card.name.trim(),
        effective_from: card.effective_from,
        is_active: true,
        notes: card.notes.trim() || null,
      })
      .select('id')
      .single();
    if (sErr || !data) {
      setSaving(false);
      return toast.error(sErr?.message ?? 'Could not save the rate card');
    }
    const { error: lErr } = await supabase.from('fee_schedule_lines').insert({
      schedule_id: data.id,
      basis: card.basis,
      percent: pct,
      amount: amt,
    });
    setSaving(false);
    if (lErr) return toast.error(lErr.message);
    toast.success('Rate card saved — shadow figures will use it from its effective date');
    setCardOpen(false);
    setCard({ ...emptyCard, org_id: card.org_id });
    void load();
  }

  async function toggleActive(s: Schedule) {
    const { error: uErr } = await supabase.from('fee_schedules').update({ is_active: !s.is_active }).eq('id', s.id);
    if (uErr) return toast.error(uErr.message);
    toast.success(s.is_active ? 'Rate card paused' : 'Rate card activated');
    void load();
  }

  async function saveTerms() {
    if (!tf.org_id) return toast.error('Choose the organisation');
    if (!tf.party_entity_id) return toast.error('Choose the party');
    setSaving(true);
    const { error: tErr } = await supabase.from('party_finance_terms').insert({
      org_id: tf.org_id,
      party_entity_id: tf.party_entity_id,
      share_model: tf.share_model,
      flat_percent: tf.share_model === 'flat' ? round2(safeNum(tf.flat_percent)) : null,
      accrual_grain: tf.accrual_grain,
      payout_cycle: tf.payout_cycle,
      tds_percent: tf.tds_percent ? round2(safeNum(tf.tds_percent)) : undefined,
      tds_timing: tf.tds_timing,
      gst_liability: tf.gst_liability,
      cost_treatment: tf.cost_treatment,
      material_attribution: tf.material_attribution,
      credit_expiry_days: tf.credit_expiry_days ? Number(tf.credit_expiry_days) : undefined,
      advance_refundable_to: tf.advance_refundable_to,
      is_active: true,
      notes: tf.notes.trim() || null,
    });
    setSaving(false);
    if (tErr) return toast.error(tErr.code === '23505'
      ? 'This party already has active terms at this organisation. Pause those first, then add new ones.'
      : tErr.message);
    toast.success('Settlement terms saved');
    setTermsOpen(false);
    setTf({ ...emptyTerms, org_id: tf.org_id });
    void load();
  }

  return (
    <div className="space-y-6 pb-16">
      <Header title="Share Rates & Terms" />

      <div className="px-4 space-y-6">
        <Alert>
          <Info className="h-4 w-4" />
          <AlertTitle>Each share keeps the rate that applied on its invoice date</AlertTitle>
          <AlertDescription>
            A rate applies only to invoices dated on or after its start date, so changing a rate never changes
            past work. This is a preview: nothing here makes a payment.
          </AlertDescription>
        </Alert>

        {error && (
          <Alert variant="destructive">
            <AlertTitle>Could not load this page</AlertTitle>
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        {!canCreate && !loading && (
          <Alert>
            <ShieldCheck className="h-4 w-4" />
            <AlertTitle>View only</AlertTitle>
            <AlertDescription>
              You can review rate cards for your organisation. Only an administrator or your organisation&apos;s
              primary contact can add or change them.
            </AlertDescription>
          </Alert>
        )}

        <Tabs defaultValue="cards">
          <TabsList>
            <TabsTrigger value="cards" className="gap-2">
              <Percent className="h-4 w-4" /> Rate cards
            </TabsTrigger>
            <TabsTrigger value="terms" className="gap-2">
              <Users className="h-4 w-4" /> Settlement terms
            </TabsTrigger>
          </TabsList>

          <TabsContent value="cards" className="mt-4">
            <Card>
              <CardHeader className="flex-row items-center justify-between gap-3 space-y-0">
                <CardTitle className="text-base">Rate cards ({schedules.length})</CardTitle>
                {canCreate && (
                  <Button size="sm" onClick={() => setCardOpen(true)} className="gap-1">
                    <Plus className="h-4 w-4" /> New rate card
                  </Button>
                )}
              </CardHeader>
              <CardContent className="overflow-x-auto">
                {loading ? (
                  <p className="text-sm text-muted-foreground py-6">Loading…</p>
                ) : schedules.length === 0 ? (
                  <p className="text-sm text-muted-foreground py-6">
                    No rate cards yet. Until one exists, the contribution ledger records nothing.
                  </p>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Card</TableHead>
                        <TableHead>Party</TableHead>
                        <TableHead>Organisation</TableHead>
                        <TableHead>Type</TableHead>
                        <TableHead>Rate</TableHead>
                        <TableHead>Effective</TableHead>
                        <TableHead className="text-right">Status</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {schedules.map((s) => {
                        const ls = lineFor(s.id);
                        return (
                          <TableRow key={s.id}>
                            <TableCell className="font-medium">{s.name}</TableCell>
                            <TableCell>{entityName(s.party_entity_id)}</TableCell>
                            <TableCell className="text-muted-foreground">{orgName(s.org_id)}</TableCell>
                            <TableCell className="text-muted-foreground">
                              {CLAIM_TYPES.find((c) => c.v === s.claim_type)?.l ?? s.claim_type ?? '—'}
                            </TableCell>
                            <TableCell>
                              {ls.length === 0
                                ? '—'
                                : ls
                                    .map((l) =>
                                      l.basis === 'fixed' ? `${l.amount ?? 0} fixed` : `${l.percent ?? 0}%`,
                                    )
                                    .join(', ')}
                            </TableCell>
                            <TableCell className="whitespace-nowrap">
                              {formatDate(s.effective_from)}
                              {s.effective_to ? ` → ${formatDate(s.effective_to)}` : ''}
                            </TableCell>
                            <TableCell className="text-right">
                              <div className="flex items-center justify-end gap-2">
                                <Badge variant={s.is_active ? 'default' : 'secondary'}>
                                  {s.is_active ? 'Active' : 'Paused'}
                                </Badge>
                                {canManage(s.org_id) && (
                                  <Switch
                                    checked={s.is_active}
                                    onCheckedChange={() => void toggleActive(s)}
                                    aria-label="Toggle rate card"
                                  />
                                )}
                              </div>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="terms" className="mt-4">
            <Card>
              <CardHeader className="flex-row items-center justify-between gap-3 space-y-0">
                <CardTitle className="text-base">Settlement terms ({terms.length})</CardTitle>
                {canCreate && (
                  <Button size="sm" onClick={() => setTermsOpen(true)} className="gap-1">
                    <Plus className="h-4 w-4" /> New terms
                  </Button>
                )}
              </CardHeader>
              <CardContent className="overflow-x-auto">
                {terms.length === 0 ? (
                  <p className="text-sm text-muted-foreground py-6">
                    No settlement terms recorded. Defaults apply: per-invoice accrual, tax deducted at payout,
                    credits expire after 365 days.
                  </p>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Party</TableHead>
                        <TableHead>Organisation</TableHead>
                        <TableHead>Share model</TableHead>
                        <TableHead>Accrual</TableHead>
                        <TableHead>Tax</TableHead>
                        <TableHead>Costs</TableHead>
                        <TableHead>Credits</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {terms.map((t) => (
                        <TableRow key={t.id}>
                          <TableCell className="font-medium">{entityName(t.party_entity_id)}</TableCell>
                          <TableCell className="text-muted-foreground">{orgName(t.org_id)}</TableCell>
                          <TableCell>
                            {String(t.share_model ?? '').replace(/_/g, ' ')}
                            {t.flat_percent != null ? ` · ${t.flat_percent}%` : ''}
                          </TableCell>
                          <TableCell className="text-muted-foreground">{String(t.accrual_grain ?? '').replace(/_/g, ' ')}</TableCell>
                          <TableCell className="text-muted-foreground">
                            TDS {t.tds_percent ?? 0}% {String(t.tds_timing ?? '').replace(/_/g, ' ')} · GST {String(t.gst_liability ?? '').replace(/_/g, ' ')}
                          </TableCell>
                          <TableCell className="text-muted-foreground">
                            {String(t.cost_treatment ?? '').replace(/_/g, ' ')} · {String(t.material_attribution ?? '').replace(/_/g, ' ')}
                          </TableCell>
                          <TableCell className="text-muted-foreground">
                            {t.credit_expiry_days ?? '—'}d · {t.advance_refundable_to}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      </div>

      {/* ---- New rate card ---- */}
      <Dialog open={cardOpen} onOpenChange={setCardOpen}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>New rate card</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div>
              <Label>Card name</Label>
              <Input
                value={card.name}
                onChange={(e) => setCard({ ...card, name: e.target.value })}
                placeholder="Dr Mehta — 10% consultant share"
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <Label>Organisation</Label>
                <SearchableSelect
                  value={card.org_id}
                  onValueChange={(v) => setCard({ ...card, org_id: v })}
                  options={[
                    ...orgOptions.map((o) => ({ value: o.id, label: String(o.name) })),
                  ]}
                  placeholder="Select"
                />
              </div>
              <div>
                <Label>Claim type</Label>
                <Select value={card.claim_type} onValueChange={(v) => setCard({ ...card, claim_type: v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {CLAIM_TYPES.map((c) => (
                      <SelectItem key={c.v} value={c.v}>{c.l}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div>
              <Label>Party</Label>
              <SearchableSelect
                value={card.party_entity_id}
                onValueChange={(v) => setCard({ ...card, party_entity_id: v })}
                placeholder="Doctor, clinic, lab or company"
                searchPlaceholder="Search records…"
                options={entities.map((x) => ({ value: x.id, label: x.entity_name, hint: x.entity_type ?? undefined }))}
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <Label>Basis</Label>
                <Select value={card.basis} onValueChange={(v) => setCard({ ...card, basis: v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="percent_of_collected">Percentage of collections</SelectItem>
                    <SelectItem value="fixed">Fixed fee</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label>{card.basis === 'fixed' ? 'Fixed fee' : 'Percentage'}</Label>
                {card.basis === 'fixed' ? (
                  <Input
                    type="number"
                    inputMode="decimal"
                    value={card.amount}
                    onChange={(e) => setCard({ ...card, amount: e.target.value })}
                  />
                ) : (
                  <Input
                    type="number"
                    inputMode="decimal"
                    value={card.percent}
                    onChange={(e) => setCard({ ...card, percent: e.target.value })}
                    placeholder="10"
                  />
                )}
              </div>
            </div>
            <div>
              <Label>Effective from</Label>
              <Input
                type="date"
                value={card.effective_from}
                onChange={(e) => setCard({ ...card, effective_from: e.target.value })}
              />
              <p className="text-xs text-muted-foreground mt-1">
                Invoices dated before this stay on whatever card applied then.
              </p>
            </div>
            <div>
              <Label>Notes</Label>
              <Textarea value={card.notes} onChange={(e) => setCard({ ...card, notes: e.target.value })} rows={2} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCardOpen(false)}>Cancel</Button>
            <Button onClick={() => void saveCard()} disabled={saving}>Save rate card</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ---- New settlement terms ---- */}
      <Dialog open={termsOpen} onOpenChange={setTermsOpen}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Settlement terms</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <Label>Organisation</Label>
                <SearchableSelect
                  value={tf.org_id}
                  onValueChange={(v) => setTf({ ...tf, org_id: v })}
                  options={[
                    ...orgOptions.map((o) => ({ value: o.id, label: String(o.name) })),
                  ]}
                  placeholder="Select"
                />
              </div>
              <div>
                <Label>Party</Label>
                <SearchableSelect
                  value={tf.party_entity_id}
                  onValueChange={(v) => setTf({ ...tf, party_entity_id: v })}
                  placeholder="Select"
                  searchPlaceholder="Search records…"
                  options={entities.map((x) => ({ value: x.id, label: x.entity_name, hint: x.entity_type ?? undefined }))}
                />
              </div>
              <div>
                <Label>Share model</Label>
                <Select value={tf.share_model} onValueChange={(v) => setTf({ ...tf, share_model: v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="flat">Flat percentage</SelectItem>
                    <SelectItem value="per_service">Per service</SelectItem>
                    <SelectItem value="tiered">Tiered by volume</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label>Flat percentage</Label>
                <Input
                  type="number"
                  inputMode="decimal"
                  value={tf.flat_percent}
                  onChange={(e) => setTf({ ...tf, flat_percent: e.target.value })}
                  disabled={tf.share_model !== 'flat'}
                />
              </div>
              <div>
                <Label>Count shares per</Label>
                <Select value={tf.accrual_grain} onValueChange={(v) => setTf({ ...tf, accrual_grain: v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="invoice">Per invoice</SelectItem>
                    <SelectItem value="procedure">Per procedure</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label>Payout cycle</Label>
                <Select value={tf.payout_cycle} onValueChange={(v) => setTf({ ...tf, payout_cycle: v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="weekly">Weekly</SelectItem>
                    <SelectItem value="fortnightly">Fortnightly</SelectItem>
                    <SelectItem value="monthly">Monthly</SelectItem>
                    <SelectItem value="manual">Manual</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label>TDS percentage</Label>
                <Input
                  type="number"
                  inputMode="decimal"
                  value={tf.tds_percent}
                  onChange={(e) => setTf({ ...tf, tds_percent: e.target.value })}
                  placeholder="10"
                />
              </div>
              <div>
                <Label>TDS timing</Label>
                <Select value={tf.tds_timing} onValueChange={(v) => setTf({ ...tf, tds_timing: v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="at_payout">Deducted at payout</SelectItem>
                    <SelectItem value="at_accrual">Deducted at accrual</SelectItem>
                    <SelectItem value="none">No deduction</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label>GST liability</Label>
                <Select value={tf.gst_liability} onValueChange={(v) => setTf({ ...tf, gst_liability: v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="party">The party&apos;s</SelectItem>
                    <SelectItem value="organisation">The organisation&apos;s</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label>Production cost</Label>
                <Select value={tf.cost_treatment} onValueChange={(v) => setTf({ ...tf, cost_treatment: v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="per_case">Deducted per case</SelectItem>
                    <SelectItem value="total_income">Deducted from total income</SelectItem>
                    <SelectItem value="separate">Reported separately</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label>Material attribution</Label>
                <Select value={tf.material_attribution} onValueChange={(v) => setTf({ ...tf, material_attribution: v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="job">To the job</SelectItem>
                    <SelectItem value="overhead">To overhead</SelectItem>
                    <SelectItem value="job_else_overhead">To the job, else overhead</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label>Credit expiry (days)</Label>
                <Input
                  type="number"
                  value={tf.credit_expiry_days}
                  onChange={(e) => setTf({ ...tf, credit_expiry_days: e.target.value })}
                />
              </div>
              <div>
                <Label>Advance refundable to</Label>
                <Select value={tf.advance_refundable_to} onValueChange={(v) => setTf({ ...tf, advance_refundable_to: v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="cash_or_credit">Cash or credit</SelectItem>
                    <SelectItem value="credit_only">Credit only</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div>
              <Label>Notes</Label>
              <Textarea value={tf.notes} onChange={(e) => setTf({ ...tf, notes: e.target.value })} rows={2} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setTermsOpen(false)}>Cancel</Button>
            <Button onClick={() => void saveTerms()} disabled={saving}>Save terms</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
