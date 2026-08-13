import { describe, it, expect } from 'vitest';
import {
  resolveRate, buildClaim, accrue, reverse, claimBalance, payoutFor,
  applyCreditsFifo, splitReceipt, creditExpiry, effectivePercent, money2,
  DEFAULT_TERMS, type FeeSchedule, type FeeScheduleLine, type ShareTerms,
} from '../contribution-rules';

const terms = (over: Partial<ShareTerms> = {}): ShareTerms => ({ ...DEFAULT_TERMS, ...over });

const orgSchedule: FeeSchedule = {
  id: 'sch-org', layer: 'org', claim_type: 'consultant_share', party_entity_id: null,
  effective_from: '2026-01-01', effective_to: null, is_active: true,
};
const partySchedule: FeeSchedule = {
  id: 'sch-party', layer: 'party', claim_type: 'consultant_share', party_entity_id: 'dr-1',
  effective_from: '2026-06-01', effective_to: null, is_active: true,
};
const lines: FeeScheduleLine[] = [
  { id: 'l-org', schedule_id: 'sch-org', basis: 'percent_of_collected', percent: 20 },
  { id: 'l-party', schedule_id: 'sch-party', basis: 'percent_of_collected', percent: 30 },
  { id: 'l-party-svc', schedule_id: 'sch-party', service_code: 'ALIGNER', basis: 'percent_of_collected', percent: 40 },
  { id: 'l-tier-lo', schedule_id: 'sch-org', basis: 'percent_of_collected', percent: 10, tier_min: 0, tier_max: 100000 },
  { id: 'l-tier-hi', schedule_id: 'sch-org', basis: 'percent_of_collected', percent: 25, tier_min: 100000, tier_max: null },
];

describe('rate resolution', () => {
  it('uses the org rate before the party schedule exists', () => {
    const r = resolveRate([orgSchedule, partySchedule], lines, {
      claimType: 'consultant_share', partyEntityId: 'dr-1', onDate: '2026-03-15',
    });
    expect(r?.scheduleId).toBe('sch-org');
    expect(r?.percent).toBe(20);
  });

  it('prefers the party schedule once it is effective', () => {
    const r = resolveRate([orgSchedule, partySchedule], lines, {
      claimType: 'consultant_share', partyEntityId: 'dr-1', onDate: '2026-07-01',
    });
    expect(r?.scheduleId).toBe('sch-party');
    expect(r?.percent).toBe(30);
  });

  it('a service-coded line beats the generic line', () => {
    const r = resolveRate([partySchedule], lines, {
      claimType: 'consultant_share', partyEntityId: 'dr-1', serviceCode: 'ALIGNER', onDate: '2026-07-01',
    });
    expect(r?.lineId).toBe('l-party-svc');
    expect(r?.percent).toBe(40);
  });

  it('never applies another party\'s schedule', () => {
    const r = resolveRate([orgSchedule, partySchedule], lines, {
      claimType: 'consultant_share', partyEntityId: 'dr-2', onDate: '2026-07-01',
    });
    expect(r?.scheduleId).toBe('sch-org');
  });

  it('picks the tier by volume, upper bound exclusive', () => {
    const lo = resolveRate([orgSchedule], lines, { claimType: 'consultant_share', onDate: '2026-07-01', volume: 99999 });
    const hi = resolveRate([orgSchedule], lines, { claimType: 'consultant_share', onDate: '2026-07-01', volume: 100000 });
    expect(lo?.percent).toBe(10);
    expect(hi?.percent).toBe(25);
  });

  it('ignores inactive and expired schedules, and returns null when nothing applies', () => {
    expect(resolveRate([{ ...orgSchedule, is_active: false }], lines, { claimType: 'consultant_share', onDate: '2026-07-01' })).toBeNull();
    expect(resolveRate([{ ...orgSchedule, effective_to: '2026-02-01' }], lines, { claimType: 'consultant_share', onDate: '2026-07-01' })).toBeNull();
    expect(resolveRate([orgSchedule], lines, { claimType: 'referral_fee', onDate: '2026-07-01' })).toBeNull();
  });

  it('does not re-price a record dated before a rate change', () => {
    const before = resolveRate([orgSchedule, partySchedule], lines, { claimType: 'consultant_share', partyEntityId: 'dr-1', onDate: '2026-05-31' });
    expect(before?.percent).toBe(20); // historical invoice keeps the old rate
  });
});

describe('share models', () => {
  const rate = { scheduleId: 's', lineId: 'l', basis: 'percent_of_collected' as const, percent: 30, amount: null, effectiveOn: '2026-01-01' };

  it('flat uses the party term and ignores the rate card', () => {
    expect(effectivePercent(terms({ share_model: 'flat', flat_percent: 12.5 }), rate)).toBe(12.5);
  });
  it('per_service and tiered defer to the rate card', () => {
    expect(effectivePercent(terms({ share_model: 'per_service' }), rate)).toBe(30);
    expect(effectivePercent(terms({ share_model: 'tiered' }), rate)).toBe(30);
  });
});

describe('claims', () => {
  const rate = { scheduleId: 's', lineId: 'l', basis: 'percent_of_collected' as const, percent: 30, amount: null, effectiveOn: '2026-01-01' };
  const base = { claimType: 'consultant_share', partyName: 'Dr A', partyEntityId: 'dr-1', rate, billedBase: 10000, onDate: '2026-07-01' };

  it('freezes the rate and its source on the claim', () => {
    const c = buildClaim({ ...base, terms: terms({ share_model: 'per_service' }) })!;
    expect(c.rate_percent).toBe(30);
    expect(c.rate_source_line_id).toBe('l');
    expect(c.rate_effective_on).toBe('2026-01-01');
    expect(c.entitlement_gross).toBe(3000);
  });

  it('per_case cost treatment reduces the share base', () => {
    const c = buildClaim({ ...base, costAmount: 2000, terms: terms({ share_model: 'per_service', cost_treatment: 'per_case' }) })!;
    expect(c.entitlement_gross).toBe(2400); // 30% of (10000 - 2000)
  });

  it('total_income and separate leave the claim base alone', () => {
    for (const ct of ['total_income', 'separate'] as const) {
      const c = buildClaim({ ...base, costAmount: 2000, terms: terms({ share_model: 'per_service', cost_treatment: ct }) })!;
      expect(c.entitlement_gross).toBe(3000);
    }
  });

  it('no rate and no flat percent means no claim, not a zero claim', () => {
    expect(buildClaim({ ...base, rate: null, terms: terms({ flat_percent: 0 }) })).toBeNull();
  });

  it('rounds to 2dp like the numeric(14,2) columns', () => {
    const c = buildClaim({ ...base, billedBase: 1234.57, terms: terms({ share_model: 'flat', flat_percent: 33.33 }) })!;
    expect(c.entitlement_gross).toBe(411.48);
    expect(Number.isInteger(c.entitlement_gross * 100)).toBe(true);
  });
});

describe('accrual follows cleared cash', () => {
  const claim = buildClaim({
    claimType: 'consultant_share', partyName: 'Dr A', rate:
      { scheduleId: 's', lineId: 'l', basis: 'percent_of_collected', percent: 30, amount: null, effectiveOn: '2026-01-01' },
    terms: terms({ share_model: 'per_service' }), billedBase: 10000, onDate: '2026-07-01',
  })!;

  it('accrues nothing until cash clears', () => {
    expect(accrue(claim, { clearedCashBefore: 0, clearedCashAfter: 0 })).toBeNull();
  });

  it('accrues pro-rata on a part payment', () => {
    const p = accrue(claim, { clearedCashBefore: 0, clearedCashAfter: 4000 })!;
    expect(p.amount).toBe(1200);
    expect(p.cleared_cash_delta).toBe(4000);
  });

  it('the second payment tops up to the full entitlement, never past it', () => {
    const p1 = accrue(claim, { clearedCashBefore: 0, clearedCashAfter: 4000 })!;
    const p2 = accrue(claim, { clearedCashBefore: 4000, clearedCashAfter: 10000, alreadyAccrued: p1.amount })!;
    expect(p2.amount).toBe(1800);
    expect(money2(p1.amount + p2.amount)).toBe(claim.entitlement_gross);
    expect(accrue(claim, { clearedCashBefore: 10000, clearedCashAfter: 12000, alreadyAccrued: 3000 })).toBeNull();
  });

  it('percent_of_billed recognises once at billing and never repeats', () => {
    const billedClaim = buildClaim({
      claimType: 'consultant_share', partyName: 'Dr A', rate:
        { scheduleId: 's', lineId: 'l', basis: 'percent_of_billed', percent: 10, amount: null, effectiveOn: '2026-01-01' },
      terms: terms({ share_model: 'per_service' }), billedBase: 5000, onDate: '2026-07-01',
    })!;
    const first = accrue(billedClaim, { clearedCashBefore: 0, clearedCashAfter: 0 })!;
    expect(first.amount).toBe(500);
    expect(accrue(billedClaim, { clearedCashBefore: 0, clearedCashAfter: 5000, alreadyAccrued: 500 })).toBeNull();
  });

  it('a refund does not create a negative accrual', () => {
    expect(accrue(claim, { clearedCashBefore: 4000, clearedCashAfter: 1000, alreadyAccrued: 1200 })).toBeNull();
  });
});

describe('reversal by counter-entry', () => {
  it('mirrors the original and nets the claim to zero', () => {
    const original = { id: 'p1', posting_type: 'accrual' as const, amount: 1200, cleared_cash_at_posting: 4000, cleared_cash_delta: 4000, receipt_id: 'r1' };
    const r = reverse(original, 'receipt bounced');
    expect(r.amount).toBe(-1200);
    expect(r.reverses_posting_id).toBe('p1');
    expect(r.receipt_id).toBe('r1');
    expect(claimBalance([original, r])).toBe(0);
  });
});

describe('payout', () => {
  it('deducts TDS at payout on the gross', () => {
    const p = payoutFor(terms({ tds_percent: 10, tds_timing: 'at_payout' }), { accruedGross: 3000 });
    expect(p.tds).toBe(300);
    expect(p.net).toBe(2700);
    expect(p.gstNote).toBe('party_liability');
  });

  it('at_accrual timing does not deduct again at payout', () => {
    expect(payoutFor(terms({ tds_percent: 10, tds_timing: 'at_accrual' }), { accruedGross: 3000 }).tds).toBe(0);
  });

  it('total_income cost treatment deducts pooled costs, capped at gross', () => {
    const p = payoutFor(terms({ cost_treatment: 'total_income', tds_percent: 10 }), { accruedGross: 3000, pooledCost: 1000 });
    expect(p.costDeduction).toBe(1000);
    expect(p.net).toBe(1800); // (3000-1000) less 10% TDS
    const capped = payoutFor(terms({ cost_treatment: 'total_income' }), { accruedGross: 500, pooledCost: 900 });
    expect(capped.costDeduction).toBe(500);
    expect(capped.net).toBe(0); // never negative
  });

  it('separate cost treatment reports costs without deducting them', () => {
    const p = payoutFor(terms({ cost_treatment: 'separate' }), { accruedGross: 3000, pooledCost: 1000 });
    expect(p.costDeduction).toBe(0);
    expect(p.net).toBe(3000);
  });

  it('gst liability is carried through for the payout advice', () => {
    expect(payoutFor(terms({ gst_liability: 'organisation' }), { accruedGross: 100 }).gstNote).toBe('organisation_liability');
    expect(payoutFor(terms({ gst_liability: 'none' }), { accruedGross: 100 }).gstNote).toBe('none');
  });
});

describe('credit wallet (FIFO)', () => {
  const lots = [
    { id: 'old', remaining_amount: 500, issued_at: '2026-01-01T00:00:00Z' },
    { id: 'new', remaining_amount: 500, issued_at: '2026-05-01T00:00:00Z' },
  ];

  it('spends the oldest lot first and reports the shortfall', () => {
    const plan = applyCreditsFifo(lots, { invoiceId: 'inv-9', outstanding: 700 });
    expect(plan.applications).toEqual([
      { lot_id: 'old', invoice_id: 'inv-9', amount: 500 },
      { lot_id: 'new', invoice_id: 'inv-9', amount: 200 },
    ]);
    expect(plan.applied).toBe(700);
    expect(plan.shortfall).toBe(0);
  });

  it('never overdraws: applied is capped by available credit', () => {
    const plan = applyCreditsFifo(lots, { invoiceId: 'inv-9', outstanding: 2000 });
    expect(plan.applied).toBe(1000);
    expect(plan.shortfall).toBe(1000);
  });

  it('skips void, expired and self-referential lots (the SQL guard, mirrored)', () => {
    const plan = applyCreditsFifo(
      [
        { id: 'void', remaining_amount: 100, issued_at: '2026-01-01T00:00:00Z', is_void: true },
        { id: 'expired', remaining_amount: 100, issued_at: '2026-01-02T00:00:00Z', expires_at: '2026-02-01T00:00:00Z' },
        { id: 'cycle', remaining_amount: 100, issued_at: '2026-01-03T00:00:00Z', source_invoice_id: 'inv-9' },
        { id: 'good', remaining_amount: 100, issued_at: '2026-01-04T00:00:00Z' },
      ],
      { invoiceId: 'inv-9', outstanding: 400, now: new Date('2026-07-01T00:00:00Z') },
    );
    expect(plan.applications).toEqual([{ lot_id: 'good', invoice_id: 'inv-9', amount: 100 }]);
    expect(plan.skipped.map((s) => s.reason).sort()).toEqual(['cycle', 'expired', 'void']);
    expect(plan.shortfall).toBe(300);
  });

  it('does nothing when there is nothing outstanding', () => {
    expect(applyCreditsFifo(lots, { invoiceId: 'inv-9', outstanding: 0 }).applications).toEqual([]);
  });

  it('expires credit 365 days out by default', () => {
    const iso = creditExpiry(DEFAULT_TERMS, new Date('2026-01-01T00:00:00Z'));
    expect(iso.slice(0, 10)).toBe('2027-01-01');
  });
});

describe('overpayment becomes credit, never a negative invoice', () => {
  it('splits a receipt into settlement plus credit', () => {
    expect(splitReceipt({ outstanding: 1000, received: 1500 })).toEqual({ appliedToInvoice: 1000, overpaymentToCredit: 500 });
    expect(splitReceipt({ outstanding: 1000, received: 400 })).toEqual({ appliedToInvoice: 400, overpaymentToCredit: 0 });
    expect(splitReceipt({ outstanding: 0, received: 250 })).toEqual({ appliedToInvoice: 0, overpaymentToCredit: 250 });
  });
});
