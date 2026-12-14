import { describe, it, expect } from 'vitest';
import { projectInvoiceAmounts, projectInvoiceFilter } from './project-invoice';

describe('combined invoice project attribution', () => {
  it('attributes only the matching $45 line of Apeksha’s $135 invoice', () => {
    expect(projectInvoiceAmounts({ patient_id: null, amount_usd: 135, balance_due: 135, items: [{ patient_id: 'rhea', qty: 1, rate: 45 }, { patient_id: 'vivaan', qty: 1, rate: 45 }, { qty: 1, rate: 45 }] }, 'rhea')).toEqual({ total: 45, balance: 45, combined: true });
  });
  it('does not count the entire $1,050 Pan Dental bill for a $150 project', () => {
    expect(projectInvoiceAmounts({ patient_id: null, amount_usd: 1050, balance_due: 1050, items: [{ patient_id: 'mugulusi', qty: 1, rate: 150 }, { patient_id: 'other', qty: 1, rate: 900 }] }, 'mugulusi').balance).toBe(150);
  });
  it('keeps a single-project bill’s full stored balance', () => {
    expect(projectInvoiceAmounts({ patient_id: 'one', amount_usd: 150, balance_due: 50 }, 'one')).toEqual({ total: 150, balance: 50, combined: false });
  });
  it('does not infer a project from a name or an unlinked line', () => {
    expect(projectInvoiceAmounts({ patient_id: null, amount_usd: 150, balance_due: 150, items: [{ description: 'rhea', rate: 150, qty: 1 }] }, 'rhea').total).toBe(0);
    expect(() => projectInvoiceFilter('Rhea Nair')).toThrow('Invalid project reference');
  });
  it('reads combined bills by explicit project UUID rather than names', () => {
    const id = '330a8fc9-07fb-4779-99a2-65394e045c44';
    expect(projectInvoiceFilter(id)).toBe(`patient_id.eq.${id},items.cs.[{"patient_id":"${id}"}]`);
  });
});