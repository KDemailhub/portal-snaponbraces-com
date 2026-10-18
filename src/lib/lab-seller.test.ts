import { describe, expect, it } from 'vitest';
import { caseRequestIsBillable, labSellerSnapshot, type LabSellerOrganisation } from './lab-seller';

const ORG: LabSellerOrganisation = {
  id: 'org-1',
  name: 'Snapon Braces',
  legal_name: 'Twigatech Private Limited',
  billing_address: '203-B Azad Complex, Vapi, Gujarat 396195',
  tax_identifier: '24AALCT0211G1ZT',
  invoice_prefix: 'LAB',
  invoice_footer: 'Thank you',
  archived_at: null,
};

describe('labSellerSnapshot', () => {
  it('freezes the lab organisation legal identity and prefix', () => {
    const s = labSellerSnapshot(ORG, 'Demo Lab');
    expect(s.issuer_org_id).toBe('org-1');
    expect(s.prefix).toBe('LAB');
    expect(s.merchant_details.name).toBe('Twigatech Private Limited');
    expect(s.merchant_details.gst_number).toBe('24AALCT0211G1ZT');
  });

  it('blocks when the lab has no linked organisation', () => {
    expect(() => labSellerSnapshot(null, 'Demo Lab')).toThrow(/not linked to an organisation/);
  });

  it('blocks an archived seller organisation', () => {
    expect(() => labSellerSnapshot({ ...ORG, archived_at: '2026-01-01' }, 'Demo Lab')).toThrow(/archived/);
  });

  it.each([
    ['legal name', { legal_name: '' }],
    ['billing address', { billing_address: '  ' }],
    ['invoice prefix', { invoice_prefix: null }],
  ])('blocks when %s is missing', (_label, patch) => {
    expect(() => labSellerSnapshot({ ...ORG, ...patch }, 'Demo Lab')).toThrow(/Organisation → Finance/);
  });
});

describe('caseRequestIsBillable', () => {
  it('is billable when any structured row has a rate or qty', () => {
    expect(caseRequestIsBillable([{ rate: 0, qty: 0 }, { rate: 100, qty: 1 }], null)).toBe(true);
    expect(caseRequestIsBillable([{ rate: 0, qty: 0 }], null)).toBe(false);
  });

  it('falls back to legacy request_items when no rows exist', () => {
    expect(caseRequestIsBillable([], [{ rate: 50, qty: 1 }])).toBe(true);
    expect(caseRequestIsBillable(null, [{ rate: 0, qty: 0 }])).toBe(false);
    expect(caseRequestIsBillable(null, null)).toBe(false);
  });
});
