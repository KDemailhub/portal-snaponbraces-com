/**
 * contribution-rules — the pure arithmetic of the Unified Contribution Ledger.
 *
 * Every number that ends up in `contribution_claims` / `contribution_postings`
 * is produced here. No database, no React, no side effects — so the rules can
 * be proven by tests before any real posting exists (shadow mode).
 *
 * Mirrors the SQL foundation in the finance-ledger migration:
 *   fee_schedules / fee_schedule_lines  -> resolveRate()
 *   party_finance_terms                 -> ShareTerms
 *   contribution_claims                 -> buildClaim()
 *   contribution_postings               -> accrue() / reverse()
 *   credit_lots / credit_applications   -> applyCreditsFifo()
 */

/** Same formula as round2() in `@/lib/money`. Duplicated (not imported) so
 *  this module stays free of the Supabase client and remains pure. */
export function money2(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value ?? 0);
  if (!Number.isFinite(n)) return 0;
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

// ---------------------------------------------------------------- rate cards

export type Basis = 'percent_of_billed' | 'percent_of_collected' | 'fixed_amount';
export type ShareModel = 'flat' | 'per_service' | 'tiered';

export interface FeeScheduleLine {
  id: string;
  schedule_id: string;
  service_code?: string | null;
  basis: Basis;
  percent?: number | null;
  amount?: number | null;
  tier_min?: number | null;
  tier_max?: number | null;
}

export interface FeeSchedule {
  id: string;
  /** 'org' | 'claim_type' | 'party' — most specific wins. */
  layer: 'org' | 'claim_type' | 'party';
  claim_type?: string | null;
  party_entity_id?: string | null;
  effective_from: string; // YYYY-MM-DD
  effective_to?: string | null;
  is_active: boolean;
}

export interface RateQuery {
  claimType: string;
  partyEntityId?: string | null;
  serviceCode?: string | null;
  /** The record's own date (invoice date, procedure date) — NOT today. */
  onDate: string;
  /** Volume used for tiered lookups (e.g. collected value this period). */
  volume?: number;
}

export interface ResolvedRate {
  scheduleId: string;
  lineId: string;
  basis: Basis;
  percent: number | null;
  amount: number | null;
  effectiveOn: string;
}

const LAYER_RANK: Record<FeeSchedule['layer'], number> = { party: 3, claim_type: 2, org: 1 };

function coversDate(s: FeeSchedule, onDate: string): boolean {
  if (!s.is_active) return false;
  if (s.effective_from > onDate) return false;
  if (s.effective_to && s.effective_to < onDate) return false;
  return true;
}

function lineMatches(line: FeeScheduleLine, q: RateQuery): boolean {
  if (line.service_code && line.service_code !== q.serviceCode) return false;
  const tiered = line.tier_min != null || line.tier_max != null;
  // Tiered lines only apply when a volume was supplied. Without one we cannot
  // know which band the party is in, so a flat line must win instead of the
  // lowest band silently under-paying.
  if (tiered && q.volume == null) return false;
  const vol = q.volume ?? 0;
  if (line.tier_min != null && vol < line.tier_min) return false;
  if (line.tier_max != null && vol >= line.tier_max) return false;
  return true;
}

function lineSpecificity(line: FeeScheduleLine): number {
  return (line.service_code ? 2 : 0) + (line.tier_min != null || line.tier_max != null ? 1 : 0);
}

/**
 * resolveRate — pick the rate in force for this record on its own date.
 * Precedence: party > claim_type > org schedule; within a schedule the most
 * specific line (service-coded, then tiered) wins. Returns null when nothing
 * applies, which means "no claim" rather than "zero rate".
 */
export function resolveRate(
  schedules: FeeSchedule[],
  lines: FeeScheduleLine[],
  q: RateQuery,
): ResolvedRate | null {
  const candidates = schedules
    .filter((s) => coversDate(s, q.onDate))
    .filter((s) => !s.claim_type || s.claim_type === q.claimType)
    .filter((s) => !s.party_entity_id || s.party_entity_id === q.partyEntityId)
    .sort((a, b) => {
      const rank = LAYER_RANK[b.layer] - LAYER_RANK[a.layer];
      if (rank !== 0) return rank;
      // Newer effective_from wins inside the same layer.
      return b.effective_from.localeCompare(a.effective_from);
    });

  for (const schedule of candidates) {
    const match = lines
      .filter((l) => l.schedule_id === schedule.id && lineMatches(l, q))
      .sort((a, b) => lineSpecificity(b) - lineSpecificity(a))[0];
    if (match) {
      return {
        scheduleId: schedule.id,
        lineId: match.id,
        basis: match.basis,
        percent: match.percent ?? null,
        amount: match.amount ?? null,
        effectiveOn: schedule.effective_from,
      };
    }
  }
  return null;
}

// ------------------------------------------------------------- share models

export interface ShareTerms {
  share_model: ShareModel;
  flat_percent?: number | null;
  accrual_grain: 'invoice' | 'procedure';
  tds_percent: number;
  tds_timing: 'at_accrual' | 'at_payout';
  gst_liability: 'party' | 'organisation' | 'none';
  cost_treatment: 'per_case' | 'total_income' | 'separate';
  material_attribution: 'job' | 'overhead' | 'job_else_overhead';
  credit_expiry_days: number;
}

export const DEFAULT_TERMS: ShareTerms = {
  share_model: 'flat',
  flat_percent: 0,
  accrual_grain: 'invoice',
  tds_percent: 0,
  tds_timing: 'at_payout',
  gst_liability: 'party',
  cost_treatment: 'per_case',
  material_attribution: 'job',
  credit_expiry_days: 365,
};

/**
 * effectivePercent — which percentage actually applies, given the party's
 * share model. `flat` ignores the rate card's per-service lines and uses the
 * party's own flat_percent; `per_service` and `tiered` defer to the card.
 */
export function effectivePercent(terms: ShareTerms, rate: ResolvedRate | null): number | null {
  if (terms.share_model === 'flat') {
    return terms.flat_percent == null ? null : Number(terms.flat_percent);
  }
  return rate?.percent == null ? null : Number(rate.percent);
}

// ------------------------------------------------------------------- claims

export interface ClaimInput {
  claimType: string;
  partyEntityId?: string | null;
  partyName: string;
  terms: ShareTerms;
  rate: ResolvedRate | null;
  /** Invoice / procedure gross that the share is calculated on. */
  billedBase: number;
  /** Direct production or material cost attributable to this case. */
  costAmount?: number;
  onDate: string;
}

export interface Claim {
  claim_type: string;
  party_entity_id: string | null;
  party_name_snapshot: string;
  basis: Basis;
  rate_percent: number | null;
  rate_amount: number | null;
  rate_source_schedule_id: string | null;
  rate_source_line_id: string | null;
  rate_effective_on: string;
  billed_base: number;
  cost_amount: number | null;
  cost_treatment: ShareTerms['cost_treatment'];
  /** Full entitlement if the invoice is collected in full. */
  entitlement_gross: number;
}

/**
 * buildClaim — freeze the rate and compute the full entitlement. Nothing is
 * payable yet; payment follows cleared cash via accrue().
 */
export function buildClaim(input: ClaimInput): Claim | null {
  const basis: Basis = input.rate?.basis ?? 'percent_of_collected';
  const pct = effectivePercent(input.terms, input.rate);
  const fixed = basis === 'fixed_amount' ? money2(input.rate?.amount) : null;
  if (basis !== 'fixed_amount' && (pct == null || pct === 0)) return null;
  if (basis === 'fixed_amount' && !fixed) return null;

  const billed = money2(input.billedBase);
  const cost = input.costAmount == null ? null : money2(input.costAmount);
  // per_case costs reduce the base the share is calculated on; total_income
  // and separate are handled at payout-run level, not per claim.
  const shareBase =
    input.terms.cost_treatment === 'per_case' && cost ? money2(Math.max(0, billed - cost)) : billed;

  const gross = basis === 'fixed_amount' ? fixed! : money2((shareBase * (pct ?? 0)) / 100);

  return {
    claim_type: input.claimType,
    party_entity_id: input.partyEntityId ?? null,
    party_name_snapshot: input.partyName,
    basis,
    rate_percent: basis === 'fixed_amount' ? null : money2(pct),
    rate_amount: fixed,
    rate_source_schedule_id: input.rate?.scheduleId ?? null,
    rate_source_line_id: input.rate?.lineId ?? null,
    rate_effective_on: input.rate?.effectiveOn ?? input.onDate,
    billed_base: billed,
    cost_amount: cost,
    cost_treatment: input.terms.cost_treatment,
    entitlement_gross: gross,
  };
}

// ----------------------------------------------------------------- postings

export interface Posting {
  posting_type: 'accrual' | 'reversal' | 'payout' | 'adjustment';
  amount: number;
  cleared_cash_at_posting: number;
  cleared_cash_delta: number;
  reverses_posting_id?: string | null;
  receipt_id?: string | null;
}

/**
 * accrue — earn the share only on money that actually cleared.
 *
 * `percent_of_collected` (and fixed amounts) accrue pro-rata to the cleared
 * cash delta; `percent_of_billed` accrues once, in full, at billing time.
 * Never accrues beyond the entitlement, and never on a zero/negative delta
 * (a refund produces a reversal, not a negative accrual).
 */
export function accrue(
  claim: Claim,
  args: {
    clearedCashBefore: number;
    clearedCashAfter: number;
    alreadyAccrued?: number;
    receiptId?: string | null;
  },
): Posting | null {
  const before = money2(args.clearedCashBefore);
  const after = money2(args.clearedCashAfter);
  const delta = money2(after - before);
  const already = money2(args.alreadyAccrued);
  const remaining = money2(claim.entitlement_gross - already);
  if (remaining <= 0) return null;

  let amount: number;
  if (claim.basis === 'percent_of_billed') {
    if (already > 0) return null; // already recognised in full at billing
    amount = claim.entitlement_gross;
  } else {
    if (delta <= 0) return null;
    const billed = claim.billed_base || 0;
    const collectedShare = billed > 0 ? Math.min(1, after / billed) : 1;
    const earnedToDate = money2(claim.entitlement_gross * collectedShare);
    amount = money2(earnedToDate - already);
  }
  amount = money2(Math.min(amount, remaining));
  if (amount <= 0) return null;

  return {
    posting_type: 'accrual',
    amount,
    cleared_cash_at_posting: after,
    cleared_cash_delta: delta,
    receipt_id: args.receiptId ?? null,
  };
}

/** reverse — corrections are counter-entries; history is never rewritten. */
export function reverse(posting: Posting & { id: string }, reason?: string): Posting & { notes?: string } {
  return {
    posting_type: 'reversal',
    amount: money2(-posting.amount),
    cleared_cash_at_posting: posting.cleared_cash_at_posting,
    cleared_cash_delta: money2(-posting.cleared_cash_delta),
    reverses_posting_id: posting.id,
    receipt_id: posting.receipt_id ?? null,
    notes: reason,
  };
}

/** Net position of a claim = sum of every posting, reversals included. */
export function claimBalance(postings: Pick<Posting, 'amount'>[]): number {
  return money2(postings.reduce((sum, p) => sum + Number(p.amount || 0), 0));
}

// ------------------------------------------------------------------- payout

export interface PayoutBreakdown {
  gross: number;
  costDeduction: number;
  tds: number;
  gstNote: 'party_liability' | 'organisation_liability' | 'none';
  net: number;
}

/**
 * payoutFor — turn an accrued balance into a payable figure.
 * `total_income` cost treatment deducts pooled costs here (per_case already
 * reduced the claim base); `separate` never deducts, it only reports.
 */
export function payoutFor(
  terms: ShareTerms,
  args: { accruedGross: number; pooledCost?: number },
): PayoutBreakdown {
  const gross = money2(args.accruedGross);
  const costDeduction =
    terms.cost_treatment === 'total_income' ? money2(Math.min(gross, money2(args.pooledCost))) : 0;
  const taxable = money2(gross - costDeduction);
  const tds = terms.tds_timing === 'at_payout' ? money2((taxable * (terms.tds_percent || 0)) / 100) : 0;
  return {
    gross,
    costDeduction,
    tds,
    gstNote:
      terms.gst_liability === 'party'
        ? 'party_liability'
        : terms.gst_liability === 'organisation'
          ? 'organisation_liability'
          : 'none',
    net: money2(taxable - tds),
  };
}

// ------------------------------------------------------------ credit wallet

export interface CreditLot {
  id: string;
  remaining_amount: number;
  issued_at: string;
  expires_at?: string | null;
  is_void?: boolean;
  source_invoice_id?: string | null;
}

export interface CreditApplication {
  lot_id: string;
  invoice_id: string;
  amount: number;
}

export interface CreditPlan {
  applications: CreditApplication[];
  applied: number;
  shortfall: number;
  skipped: { lot_id: string; reason: 'void' | 'expired' | 'cycle' | 'empty' }[];
}

/**
 * applyCreditsFifo — spend the oldest usable credit first. Mirrors the SQL
 * guard exactly: void, expired, and self-referential (credit back to the
 * invoice that created it) lots are skipped, and no lot is overdrawn.
 */
export function applyCreditsFifo(
  lots: CreditLot[],
  args: { invoiceId: string; outstanding: number; now?: Date },
): CreditPlan {
  const now = args.now ?? new Date();
  const plan: CreditPlan = { applications: [], applied: 0, shortfall: 0, skipped: [] };
  let need = money2(args.outstanding);
  if (need <= 0) return { ...plan, shortfall: 0 };

  const ordered = [...lots].sort((a, b) => a.issued_at.localeCompare(b.issued_at));
  for (const lot of ordered) {
    if (need <= 0) break;
    if (lot.is_void) { plan.skipped.push({ lot_id: lot.id, reason: 'void' }); continue; }
    if (lot.expires_at && new Date(lot.expires_at) < now) {
      plan.skipped.push({ lot_id: lot.id, reason: 'expired' }); continue;
    }
    if (lot.source_invoice_id && lot.source_invoice_id === args.invoiceId) {
      plan.skipped.push({ lot_id: lot.id, reason: 'cycle' }); continue;
    }
    const available = money2(lot.remaining_amount);
    if (available <= 0) { plan.skipped.push({ lot_id: lot.id, reason: 'empty' }); continue; }
    const take = money2(Math.min(available, need));
    plan.applications.push({ lot_id: lot.id, invoice_id: args.invoiceId, amount: take });
    plan.applied = money2(plan.applied + take);
    need = money2(need - take);
  }
  plan.shortfall = money2(Math.max(0, need));
  return plan;
}

/** Expiry date for a new credit lot, per the party's terms. */
export function creditExpiry(terms: ShareTerms, issuedAt: Date = new Date()): string {
  const d = new Date(issuedAt);
  d.setDate(d.getDate() + (terms.credit_expiry_days || 365));
  return d.toISOString();
}

/**
 * splitReceipt — a receipt larger than the outstanding balance never makes an
 * invoice negative: it settles the invoice and the excess becomes a credit lot
 * (your decision: overpayment = credit, credit-only refund).
 */
export function splitReceipt(args: { outstanding: number; received: number }): {
  appliedToInvoice: number;
  overpaymentToCredit: number;
} {
  const outstanding = money2(Math.max(0, args.outstanding));
  const received = money2(Math.max(0, args.received));
  const applied = money2(Math.min(outstanding, received));
  return { appliedToInvoice: applied, overpaymentToCredit: money2(received - applied) };
}
