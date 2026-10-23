/**
 * fetchAllRows — reads every row of a list in pages.
 *
 * The backend returns at most 1,000 rows per request whatever `.limit()` asks
 * for, so a catalogue that grows past that (e.g. one price row per insurer)
 * would silently lose entries from pickers. Callers pass a builder that
 * applies `.range(from, to)` to their query.
 */
export async function fetchAllRows<T>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>,
  pageSize = 1000,
  maxRows = 50000,
): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; from < maxRows; from += pageSize) {
    const { data, error } = await page(from, from + pageSize - 1);
    if (error) throw error;
    const rows = data ?? [];
    out.push(...rows);
    if (rows.length < pageSize) break;
  }
  return out;
}
