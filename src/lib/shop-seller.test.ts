import { describe, expect, it } from 'vitest';
import { savedShopSeller, shopSellerSnapshot, type ShopSellerOrganisation } from './shop-seller';

const seller: ShopSellerOrganisation = {
  id: 'lab-org', name: 'Lab display name', legal_name: 'Supplying Lab Ltd',
  billing_address: 'Seller address', tax_identifier: 'Seller tax id',
  invoice_prefix: 'LAB', invoice_footer: '', archived_at: null,
};

describe('explicit Shop seller authority', () => {
  it('uses the selected selling organisation legal identity, not the display name or buyer', () => {
    expect(shopSellerSnapshot(seller)).toMatchObject({ issuer_org_id: 'lab-org', merchant_details: {
      name: 'Supplying Lab Ltd', address: 'Seller address', gst_number: 'Seller tax id', invoice_prefix: 'LAB',
    } });
  });
  it('never substitutes the buyer when no seller is configured', () => {
    expect(() => shopSellerSnapshot(null)).toThrow('not configured');
  });
  it('refuses an archived seller', () => {
    expect(() => shopSellerSnapshot({ ...seller, archived_at: '2026-10-18' })).toThrow('archived');
  });
  it.each(['legal_name', 'billing_address', 'invoice_prefix'] as const)('requires the seller %s', (key) => {
    expect(() => shopSellerSnapshot({ ...seller, [key]: null })).toThrow('needs a legal name');
  });
  it('preserves the estimate seller and numbering prefix through approval', () => {
    const frozen = shopSellerSnapshot(seller);
    expect(savedShopSeller(frozen.issuer_org_id, frozen.merchant_details)).toEqual({ issuer_org_id: 'lab-org', prefix: 'LAB' });
  });
  it('blocks approval of legacy Shop estimates without saved seller authority', () => {
    expect(() => savedShopSeller(null, {})).toThrow('no complete saved seller');
  });
});