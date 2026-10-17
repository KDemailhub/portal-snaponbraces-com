import { beforeEach, describe, expect, it, vi } from 'vitest';

const fixtures = vi.hoisted(() => ({ rows: {} as Record<string, unknown>, signed: vi.fn() }));
vi.mock('@tanstack/react-start/server', () => ({ getRequest: () => new Request('http://localhost/report/test') }));
vi.mock('@/integrations/supabase/client.server', () => ({
  supabaseAdmin: {
    from: (table: string) => {
      const query: Record<string, unknown> = {};
      for (const method of ['select', 'eq', 'or', 'is', 'order', 'in', 'insert']) query[method] = () => query;
      query.single = query.maybeSingle = async () => ({ data: fixtures.rows[table] ?? null, error: null });
      query.then = (resolve: (value: unknown) => unknown) => {
        const row = fixtures.rows[table];
        return Promise.resolve({ data: row ? (Array.isArray(row) ? row : [row]) : [], error: null }).then(resolve);
      };
      return query;
    },
    storage: { from: () => ({ createSignedUrl: fixtures.signed }) },
  },
}));
vi.mock('@/lib/rate-limit.server', () => ({ checkRateLimit: async () => ({ ok: true }), RateLimitError: class extends Error {} }));
vi.mock('@/lib/plan-embed.server', () => ({ attachEmbedSources: async (rows: unknown) => rows }));
vi.mock('@/lib/guest-remark.server', () => ({ guestRemarkStatus: async () => ({ enabled: false }) }));

import { handleGetSharedReport } from './get-shared-report.server';

describe('archived project share links', () => {
  beforeEach(() => {
    fixtures.signed.mockReset();
    fixtures.rows = {
      patients: { id: 'patient', patient_name: 'Synthetic patient', archived_at: '2026-10-17T07:00:00Z' },
      phases: { id: 'phase', patient_id: 'patient', is_deleted: false },
      treatment_plans: { id: 'plan', phase_id: 'phase', status: 'published' },
    };
  });
  for (const type of ['report', 'phase', 'journey'] as const) {
    it(`allows ${type} for the same active parent project`, async () => {
      fixtures.rows.patients = { id: 'patient', patient_name: 'Synthetic patient', archived_at: null };
      const result = await handleGetSharedReport({ token: 'synthetic-token', type });
      expect(result).toHaveProperty('patient.patient_name', 'Synthetic patient');
      expect(result).not.toHaveProperty('revoked');
    });
    it(`refuses ${type} before returning clinical data or signing media`, async () => {
      const result = await handleGetSharedReport({ token: 'synthetic-token', type });
      expect(result).toMatchObject({ ok: false, revoked: true });
      expect(result).not.toHaveProperty('patient');
      expect(fixtures.signed).not.toHaveBeenCalled();
    });
  }
});