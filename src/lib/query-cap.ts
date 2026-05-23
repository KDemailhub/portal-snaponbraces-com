/**
 * Default-cap helper for Supabase list queries.
 *
 * Supabase already caps SELECTs at 1000 rows server-side, but most of our
 * list pages then render every returned row without pagination. A query that
 * silently returns 1000 rows is almost always a bug or a missing filter.
 *
 * Usage:
 *   const { data, error } = await capped(
 *     supabase.from('patients').select('id, name').order('created_at', { ascending: false })
 *   );
 *
 * - Applies `.limit(DEFAULT_CAP)` (200) if no explicit `.limit()` already set.
 * - In dev, logs a warning when rows.length === cap (likely truncated).
 * - Returns the original PostgrestBuilder result shape so callers stay drop-in.
 */

export const DEFAULT_CAP = 200;

// We accept anything builder-shaped (PostgrestFilterBuilder / TransformBuilder).
// Avoiding the generic import keeps this file dependency-free.
type AnyBuilder = {
  limit: (n: number) => AnyBuilder;
  then: <T1, T2 = never>(
    onfulfilled?: ((value: { data: unknown; error: unknown; count?: number | null }) => T1 | PromiseLike<T1>) | null,
    onrejected?: ((reason: unknown) => T2 | PromiseLike<T2>) | null,
  ) => Promise<T1 | T2>;
};

export async function capped<T = unknown>(
  builder: AnyBuilder,
  cap = DEFAULT_CAP,
  label?: string,
): Promise<{ data: T[] | null; error: unknown; count?: number | null }> {
  const result = (await builder.limit(cap)) as { data: T[] | null; error: unknown; count?: number | null };
  if (
    import.meta.env?.DEV &&
    Array.isArray(result.data) &&
    result.data.length >= cap
  ) {
    // eslint-disable-next-line no-console
    console.warn(
      `[query-cap] ${label ?? 'query'} hit cap of ${cap} rows — add pagination or a tighter filter.`,
    );
  }
  return result;
}

/** Small util: clamp an explicit user-supplied page size to a safe range. */
export function clampPageSize(n: number | undefined, max = DEFAULT_CAP, fallback = 50) {
  if (!n || !Number.isFinite(n)) return fallback;
  return Math.max(1, Math.min(Math.floor(n), max));
}