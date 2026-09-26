import { describe, expect, it } from 'vitest';
import { convertToBase, convertFromBase, formatMoney } from './money';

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
