/**
 * invoice-scope — single source of truth for excluding estimates from
 * invoice surfaces.
 *
 * Estimates live in the `invoices` table with `type = 'estimate'`. They are a
 * pre-sale artefact: they must never be counted as revenue, never appear in an
 * invoice list, and never be drawn as an invoice node in a graph. Once an
 * estimate is approved it mints a *separate* invoice row (linked back via
 * `parent_invoice_id`), so counting both double-counts the money.
 *
 * Usage:  supabase.from('invoices').select(...).or(EXCLUDE_ESTIMATES)   soft-delete-ok: doc example
 * `type` is nullable on legacy rows, hence the `is.null` branch.
 */
export const EXCLUDE_ESTIMATES = 'type.is.null,type.neq.estimate';

/** Client-side equivalent, for rows already in memory. */
export function isEstimateRow(row: { type?: string | null } | null | undefined): boolean {
  return row?.type === 'estimate';
}

/** Drop estimates from an in-memory list of invoice rows. */
export function withoutEstimates<T extends { type?: string | null }>(rows: T[] | null | undefined): T[] {
  return (rows || []).filter((r) => !isEstimateRow(r));
}
