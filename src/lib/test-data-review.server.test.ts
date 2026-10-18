import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { readTestDataCandidates } from './test-data-review.server';

function fixture(options: { admin?: boolean | null; roleError?: boolean; failTable?: string; rows?: Record<string, Record<string, unknown>[]> } = {}) {
  const calls: { table: string; filters: unknown[]; limit?: number }[] = [];
  const rpc = vi.fn(async () => ({ data: options.admin === undefined ? true : options.admin, error: options.roleError ? { message: 'failed' } : null }));
  const from = vi.fn((table: string) => {
    const call = { table, filters: [] as unknown[], limit: undefined as number | undefined };
    calls.push(call);
    const query = {
      select: (_fields: string) => query,
      or: (value: string) => { call.filters.push(value); return query; },
      eq: (key: string, value: string) => { call.filters.push([key, value]); return query; },
      in: (key: string, values: string[]) => { call.filters.push([key, values]); return query; },
      order: (_key: string) => query,
      limit: (limit: number) => {
        call.limit = limit;
        return query;
      },
      then: (resolve: (value: unknown) => unknown) => Promise.resolve({
        data: (options.rows?.[table] ?? []).slice(0, call.limit),
        error: options.failTable === table ? { message: 'failed' } : null,
      }).then(resolve),
    };
    return query;
  });
  return { client: { rpc, from } as unknown as SupabaseClient, rpc, from, calls };
}

describe('administrator read-only test-record review', () => {
  it.each([false, null])('refuses non-true admin result %s before any records are read', async admin => {
    const f = fixture({ admin });
    await expect(readTestDataCandidates(f.client, 'caller')).rejects.toThrow('Administrator access required');
    expect(f.from).not.toHaveBeenCalled();
  });
  it('fails closed on role lookup error even when data says admin', async () => {
    const f = fixture({ roleError: true });
    await expect(readTestDataCandidates(f.client, 'caller')).rejects.toThrow('Administrator access required');
    expect(f.from).not.toHaveBeenCalled();
  });
  it('checks the explicit admin role using the caller client', async () => {
    const f = fixture();
    await readTestDataCandidates(f.client, 'multi-role-caller');
    expect(f.rpc).toHaveBeenCalledWith('has_role', { _user_id: 'multi-role-caller', _role: 'admin' });
  });
  it('keeps archived parent, published child and retired bill visible without returning clinical data', async () => {
    const f = fixture({ rows: {
      patients: [{ id: 'd4036ccf-29f9-401a-9649-a7c52ea5498f', archived_at: '2026-10-17', patient_name: 'private' }],
      phases: [{ id: '1f19f479-598b-435a-8238-d54f89a165c9', is_deleted: false }],
      treatment_plans: [{ id: '727e17bf-0f09-455d-9ff2-27d170a4de6b', is_deleted: false, status: 'published', clinical_notes: 'private' }],
      invoices: [{ id: 'd8988eec-af32-4539-b38f-7518a02e1120', is_deleted: true, status: 'retired' }],
    } });
    const result = await readTestDataCandidates(f.client, 'caller');
    expect(result.rows.find(r => r.table === 'patients')?.state).toBe('archived');
    expect(result.rows.find(r => r.table === 'treatment_plans')?.state).toBe('published');
    expect(result.rows.find(r => r.table === 'invoices')?.state).toBe('soft-deleted');
    expect(JSON.stringify(result)).not.toContain('private');
    expect(f.calls.find(c => c.table === 'treatment_plans')?.filters).toEqual([['phase_id', ['1f19f479-598b-435a-8238-d54f89a165c9']]]);
    expect(f.calls.every(c => c.limit === 101)).toBe(true);
  });
  it('throws for a failed record query instead of declaring no leftovers', async () => {
    const f = fixture({ failTable: 'invoices' });
    await expect(readTestDataCandidates(f.client, 'caller')).rejects.toThrow('Test-record check failed for invoices');
  });
  it('returns empty candidates only after successful scoped reads', async () => {
    const f = fixture();
    const result = await readTestDataCandidates(f.client, 'caller');
    expect(result.rows).toEqual([]);
    expect(f.calls.find(c => c.table === 'patients')?.filters[0]).toContain('patient_id_label.eq.DEMO-E2E-001');
    expect(f.calls.find(c => c.table === 'appointments')?.filters).toEqual([['patient_id', 'd4036ccf-29f9-401a-9649-a7c52ea5498f']]);
  });
  it('reports truncation and returns at most 100 candidates per table', async () => {
    const f = fixture({ rows: { invoices: Array.from({ length: 101 }, (_, i) => ({ id: `invoice-${i}`, status: 'draft' })) } });
    const result = await readTestDataCandidates(f.client, 'caller');
    expect(result.cappedTables).toEqual(['invoices']);
    expect(result.rows).toHaveLength(100);
  });
});