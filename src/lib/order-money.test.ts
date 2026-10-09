import { describe, expect, it } from 'vitest';
import { orderDisplayAmount } from './order-money';

describe('order totals use frozen FX', () => {
  it('converts a USD snapshot to INR using the order rate', () => {
    expect(orderDisplayAmount(10, 'INR', 83)).toEqual({ amount: 830, currency: 'INR' });
  });
  it('keeps the snapshot explicitly in USD when its foreign rate is missing', () => {
    expect(orderDisplayAmount(10, 'INR', null)).toEqual({ amount: 10, currency: 'USD' });
  });
  it('never converts a USD order with an unrelated rate', () => {
    expect(orderDisplayAmount(10, 'USD', 83)).toEqual({ amount: 10, currency: 'USD' });
  });
});