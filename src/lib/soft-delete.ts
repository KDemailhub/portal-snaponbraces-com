/**
 * Soft-delete convention — single source of truth.
 *
 * Historical reality (do NOT "fix" by renaming columns — see
 * docs/soft-delete-convention.md for why):
 *
 *   - 21 tables use  is_deleted   (boolean)          → kind: 'flag'
 *   - 5  tables have BOTH is_deleted and deleted_at  → kind: 'flag+stamp'
 *        `is_deleted` is AUTHORITATIVE; `deleted_at` is metadata and is
 *        provably not always written (invoice INV-2026-0004 has
 *        is_deleted = true with deleted_at = NULL).
 *   - patients / user_archives use archived_at (timestamptz) → kind: 'stamp'
 *   - audit_logs uses is_archived (retention, not deletion)  → kind: 'archive'
 *
 * Every read of a soft-deletable table MUST exclude deleted rows unless it is
 * explicitly an archive/restore/admin screen. `scripts/lint-soft-delete.mjs`
 * enforces this at build time.
 */

export type SoftDeleteKind = 'flag' | 'flag+stamp' | 'stamp' | 'archive';

export interface SoftDeleteSpec {
  /** The column a query MUST filter on. */
  column: string;
  kind: SoftDeleteKind;
  /** Secondary bookkeeping column, when the table has one. Never filter on this. */
  stampColumn?: string;
}

export const SOFT_DELETE: Record<string, SoftDeleteSpec> = {
  // flag + stamp (is_deleted authoritative)
  invoices: { column: 'is_deleted', kind: 'flag+stamp', stampColumn: 'deleted_at' },
  journeys: { column: 'is_deleted', kind: 'flag+stamp', stampColumn: 'deleted_at' },
  presets: { column: 'is_deleted', kind: 'flag+stamp', stampColumn: 'deleted_at' },
  receipts: { column: 'is_deleted', kind: 'flag+stamp', stampColumn: 'deleted_at' },
  settings_entities: { column: 'is_deleted', kind: 'flag+stamp', stampColumn: 'deleted_at' },
  // flag only
  appointments: { column: 'is_deleted', kind: 'flag' },
  assets: { column: 'is_deleted', kind: 'flag' },
  case_requests: { column: 'is_deleted', kind: 'flag' },
  circles: { column: 'is_deleted', kind: 'flag' },
  clinical_findings: { column: 'is_deleted', kind: 'flag' },
  clinical_notes: { column: 'is_deleted', kind: 'flag' },
  communications: { column: 'is_deleted', kind: 'flag' },
  expenses: { column: 'is_deleted', kind: 'flag' },
  inventory_items: { column: 'is_deleted', kind: 'flag' },
  patient_consents: { column: 'is_deleted', kind: 'flag' },
  patient_notes: { column: 'is_deleted', kind: 'flag' },
  phases: { column: 'is_deleted', kind: 'flag' },
  procedure_records: { column: 'is_deleted', kind: 'flag' },
  production_jobs: { column: 'is_deleted', kind: 'flag' },
  quick_captures: { column: 'is_deleted', kind: 'flag' },
  shipments: { column: 'is_deleted', kind: 'flag' },
  tools: { column: 'is_deleted', kind: 'flag' },
  treatment_plan_options: { column: 'is_deleted', kind: 'flag' },
  treatment_plans: { column: 'is_deleted', kind: 'flag' },
  visits: { column: 'is_deleted', kind: 'flag' },
  visual_guides: { column: 'is_deleted', kind: 'flag' },
  // stamp only
  patients: { column: 'archived_at', kind: 'stamp' },
  user_archives: { column: 'archived_at', kind: 'stamp' },
  entity_users: { column: 'removed_at', kind: 'stamp' },
  // retention archive (not a delete) — excluded from the lint's hard set
  audit_logs: { column: 'is_archived', kind: 'archive' },
};

/** Tables the lint check enforces (retention archives are advisory only). */
export const ENFORCED_TABLES = Object.keys(SOFT_DELETE).filter(
  (t) => SOFT_DELETE[t].kind !== 'archive',
);

/**
 * THE one helper answering "is this row deleted?" for any table.
 * Works on partially-selected rows: if the authoritative column was not
 * selected, it falls back to the stamp column, then assumes alive.
 */
export function isRowDeleted(table: string, row: Record<string, unknown> | null | undefined): boolean {
  if (!row) return false;
  const spec = SOFT_DELETE[table];
  if (!spec) return false;
  if (spec.column in row) {
    const v = row[spec.column];
    return spec.kind === 'stamp' ? v != null : v === true;
  }
  if (spec.stampColumn && spec.stampColumn in row) return row[spec.stampColumn] != null;
  return false;
}

/** Filter an in-memory array using the per-table rule. */
export function excludeDeleted<T extends Record<string, unknown>>(table: string, rows: T[] | null | undefined): T[] {
  return (rows ?? []).filter((r) => !isRowDeleted(table, r));
}

/**
 * Apply the correct "not deleted" filter to a Supabase query builder.
 *
 *   aliveOnly('invoices', supabase.from('invoices').select('*'))
 *   aliveOnly('patients', supabase.from('patients').select('*'))
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function aliveOnly<B extends any>(table: string, builder: B): B {
  const spec = SOFT_DELETE[table];
  if (!spec) return builder;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const q = builder as any;
  return (spec.kind === 'stamp' || spec.kind === 'archive'
    ? q.is(spec.column, null)
    : q.eq(spec.column, false)) as B;
}

/** Patch object to write when soft-deleting a row of `table`. */
export function softDeletePatch(table: string): Record<string, unknown> {
  const spec = SOFT_DELETE[table];
  if (!spec) return {};
  const now = new Date().toISOString();
  if (spec.kind === 'stamp' || spec.kind === 'archive') return { [spec.column]: now };
  const patch: Record<string, unknown> = { [spec.column]: true };
  if (spec.stampColumn) patch[spec.stampColumn] = now;
  return patch;
}

/** Patch object to write when restoring a row of `table`. */
export function restorePatch(table: string): Record<string, unknown> {
  const spec = SOFT_DELETE[table];
  if (!spec) return {};
  if (spec.kind === 'stamp' || spec.kind === 'archive') return { [spec.column]: null };
  const patch: Record<string, unknown> = { [spec.column]: false };
  if (spec.stampColumn) patch[spec.stampColumn] = null;
  return patch;
}
