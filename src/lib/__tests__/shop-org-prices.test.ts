import { describe, expect, it } from 'vitest';
import { indexOrgPrices, pricingOrgFor, shopUnitPrice } from '../shop-org-prices';

const idx = indexOrgPrices([
  { product_id: 'p', variant_id: null, unit_price: 8 },
  { product_id: 'p', variant_id: 'v2', unit_price: 5 },
  { product_id: 'q', variant_id: null, unit_price: 1, is_active: false },
]);

describe('organisation Shop prices', () => {
  it('variant org price beats product org price', () => {
    expect(shopUnitPrice({ product_id: 'p', variant_id: 'v2', base_price: 10 }, idx)).toEqual({ unit_price: 5, source: 'organisation' });
  });
  it('product org price applies to a variant without its own', () => {
    expect(shopUnitPrice({ product_id: 'p', variant_id: 'v1', base_price: 10, price_override: 12 }, idx).unit_price).toBe(8);
  });
  it('falls back to catalogue price when the clinic has none or it is switched off', () => {
    expect(shopUnitPrice({ product_id: 'q', base_price: 10 }, idx)).toEqual({ unit_price: 10, source: 'standard' });
  });
  it('a shopper in several organisations without a choice pays the standard price', () => {
    expect(pricingOrgFor(['a', 'b'])).toBeNull();
    expect(pricingOrgFor(['a', 'b'], 'b')).toBe('b');
    expect(pricingOrgFor(['a', 'b'], 'x')).toBeNull();
    expect(pricingOrgFor(['a'])).toBe('a');
  });
});
