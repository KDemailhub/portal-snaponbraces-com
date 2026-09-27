import { describe, expect, it } from 'vitest';
import { convertToBase, convertFromBase, formatMoney, resolveFxAtSave } from './money';

// The stored FX convention is "1 BASE = N local" (1 USD = 83 INR). A helper that
// multiplied on the way to base booked ₹2,000 as $166,000 — lock the direction.
describe('currency conversion direction', () => {
  it('converts a local amount to base by dividing by the rate', () => {
    expect(convertToBase(2000, 83)).toBeCloseTo(24.096, 3);
  });

  it('converts a base amount back to local by multiplying', () => {
    expect(convertFromBase(24.1, 83)).toBeCloseTo(2000.3, 1);
  });

  it('round-trips without drifting', () => {
    expect(convertFromBase(convertToBase(3500, 83), 83)).toBeCloseTo(3500, 6);
  });

  it('treats a missing rate as 1:1 rather than dividing by zero', () => {
    expect(convertToBase(500, 0)).toBe(500);
    expect(convertFromBase(500, 0)).toBe(500);
  });

  it('formats an amount in its own currency', () => {
    expect(formatMoney(3500, 'INR')).toContain('3,500');
    expect(formatMoney(42.17, 'USD')).toContain('42.17');
  });
});

describe('save-time FX resolution', () => {
  it('keeps an entered custom rate instead of replacing it', async () => {
    const fetchLive = async () => ({ rates: { KES: 130 }, rate_date: '2026-09-27', source: 'test' });
    const result = await resolveFxAtSave('KES', 128.5, 'entered manually', fetchLive);
    expect(result.rate).toBe(128.5);
    expect(result.source).toBe('entered manually');
  });

  it('fetches a live rate when no custom rate was entered', async () => {
    const fetchLive = async () => ({ rates: { KES: 130.1234567 }, rate_date: '2026-09-27', source: 'test' });
    const result = await resolveFxAtSave('KES', 0, '', fetchLive);
    expect(result.rate).toBe(130.123457);
    expect(result.source).toContain('live market rate 2026-09-27');
  });

  it('always stores the base currency at 1:1', async () => {
    const result = await resolveFxAtSave('USD', 25, 'entered manually', async () => null);
    expect(result.rate).toBe(1);
    expect(result.source).toBe('base currency');
  });
});
