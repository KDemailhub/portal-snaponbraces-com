import { describe, it, expect } from 'vitest';
import { fetchAllRows } from './fetch-all-rows';

const source = Array.from({ length: 2345 }, (_, i) => ({ id: i }));
const page = async (from: number, to: number) => ({ data: source.slice(from, Math.min(to + 1, from + 1000)), error: null });

describe('fetchAllRows', () => {
  it('returns every row beyond the 1,000-row server cap', async () => {
    const rows = await fetchAllRows(page);
    expect(rows).toHaveLength(2345);
    expect(rows[2344].id).toBe(2344);
  });
  it('throws instead of returning a partial list on error', async () => {
    await expect(fetchAllRows(async () => ({ data: null, error: new Error('x') }))).rejects.toThrow('x');
  });
});
