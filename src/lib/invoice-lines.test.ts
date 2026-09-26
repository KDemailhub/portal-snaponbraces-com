import { describe, it, expect } from 'vitest';
import { normalizeInvoiceLine } from './invoice-lines';

describe('normalizeInvoiceLine legacy shapes', () => {
  it('keeps the standard qty/rate shape', () => {
    expect(normalizeInvoiceLine({ description: 'A', qty: 2, rate: 50 })).toMatchObject({ qty: 2, rate: 50 });
  });
  it('reads quantity + amount without zeroing', () => {
    expect(normalizeInvoiceLine({ description: 'B', quantity: 2, amount: 8000 })).toMatchObject({ qty: 2, rate: 4000 });
  });
  it('reads unit_price', () => {
    expect(normalizeInvoiceLine({ description: 'C', qty: 1, unit_price: 450, total: 450 })).toMatchObject({ qty: 1, rate: 450 });
  });
});
