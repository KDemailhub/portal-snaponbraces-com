/**
 * Invoice line normalization.
 *
 * Two line shapes exist in `invoices.items`:
 *  - Billing shape:  { description, hsn, qty, rate, disc_pct, gst_pct }
 *  - Estimate shape: { name, description, qty, unit_price, freight_per_unit, tax_rate }
 *
 * Estimates convert into invoices, so the billing screen must read both.
 * `normalizeInvoiceLines` maps whatever is stored into the billing shape.
 */
export interface BillingLine {
  description: string;
  hsn: string;
  qty: number;
  rate: number;
  disc_pct: number;
  gst_pct: number;
}

const num = (v: unknown, fallback = 0) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};

/** True when the row was written by the estimates module. */
export const isEstimateLine = (l: any) =>
  !!l && (l.unit_price !== undefined || l.tax_rate !== undefined || l.freight_per_unit !== undefined);

export function normalizeInvoiceLine(l: any): BillingLine {
  if (isEstimateLine(l)) {
    const qty = num(l.qty, 1) || 1;
    // Freight is per-unit on estimates; billing has no freight column, so it
    // folds into the effective rate to keep the money identical.
    const rate = num(l.unit_price) + num(l.freight_per_unit);
    const desc = [l.name, l.description].filter(Boolean).join(' — ');
    return {
      description: desc || 'Item',
      hsn: String(l.hsn ?? ''),
      qty,
      rate,
      disc_pct: num(l.disc_pct),
      gst_pct: num(l.tax_rate),
    };
  }
  return {
    description: String(l?.description ?? l?.name ?? ''),
    hsn: String(l?.hsn ?? ''),
    qty: num(l?.qty, 1) || 1,
    rate: num(l?.rate),
    disc_pct: num(l?.disc_pct),
    gst_pct: num(l?.gst_pct),
  };
}

export function normalizeInvoiceLines(items: unknown): BillingLine[] {
  if (!Array.isArray(items)) return [];
  return items.filter(Boolean).map(normalizeInvoiceLine);
}
