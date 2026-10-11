import { describe, it, expect, vi } from 'vitest';
vi.mock('@/integrations/supabase/client', () => ({ supabase: {} }));
vi.mock('@/lib/fx-rates.functions', () => ({ getLiveFxRates: async () => null }));
import { pickPrice } from '@/lib/org-prices';

const rate = (c: string) => (c === 'INR' ? 80 : 1);

describe('organisation procedure prices', () => {
  it('uses the app-wide price when the clinic has no price', () => {
    expect(pickPrice(150, null, rate)).toEqual({ usd: 150, local: 150, currency: 'USD', source: 'standard' });
  });
  it('clinic price wins over the app-wide price', () => {
    expect(pickPrice(150, { unit_price: 90, currency: 'USD' }, rate).usd).toBe(90);
  });
  it('converts a clinic price in its own currency to USD (1 USD = N local)', () => {
    const r = pickPrice(150, { unit_price: 8000, currency: 'INR' }, rate);
    expect(r.usd).toBe(100);
    expect(r.local).toBe(8000);
    expect(r.currency).toBe('INR');
  });
});
