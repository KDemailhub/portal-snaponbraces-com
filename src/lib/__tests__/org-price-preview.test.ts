import { describe, expect, it } from 'vitest';
import { previewOrgPrice, previewRate } from '../org-price-preview';
describe('organisation price previews', () => {
  it('shows standard fees in organisation currency', () => {
    expect(previewOrgPrice(150, null, 'INR', 80)).toEqual({ amount: 12000, currency: 'INR', source: 'standard' });
  });
  it('uses current rates rather than setup snapshots', () => {
    expect(previewOrgPrice(150, null, 'INR', 90)?.amount).toBe(13500);
  });
  it('retains custom currency after organisation currency changes', () => {
    expect(previewOrgPrice(150, { unit_price: 8000, currency: 'INR' }, 'TZS', 2700)).toEqual({ amount: 8000, currency: 'INR', source: 'organisation' });
  });
  it('preserves explicitly free services', () => {
    expect(previewOrgPrice(150, { unit_price: 0, currency: 'USD' }, 'USD', 1)?.amount).toBe(0);
  });
  it('does not interpret missing prices as free', () => {
    expect(previewOrgPrice(null, null, 'USD', 1)).toBeNull();
  });
  it('refuses missing or invalid exchange rates', () => {
    expect(previewOrgPrice(150, null, 'TZS', null)).toBeNull();
    expect(previewOrgPrice(150, null, 'TZS', 0)).toBeNull();
    expect(previewRate('XYZ', {})).toBeNull();
    expect(previewRate('INR', { INR: Infinity })).toBeNull();
  });
});