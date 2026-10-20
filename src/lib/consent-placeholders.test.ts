import { beforeEach, describe, expect, it, vi } from 'vitest';

const { from, calls, rows } = vi.hoisted(() => ({
  from: vi.fn(),
  calls: [] as { table: string; method: string; args: unknown[] }[],
  rows: {} as Record<string, unknown>,
}));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { from } }));
import { resolveConsentContext } from './consent-placeholders';

beforeEach(() => {
  calls.length = 0;
  Object.keys(rows).forEach(key => delete rows[key]);
  rows.patients = { patient_name: 'ZZ WF Test Patient', clinic_id: 'clinic-1', lab_id: 'lab-1', doctor_id: null };
  rows.settings_entities = [
    { id: 'clinic-1', entity_type: 'clinic', entity_name: 'ZZ Test Clinic', phone: '+255 111', address: 'Clinic address', is_deleted: false },
    { id: 'lab-1', entity_type: 'lab', entity_name: 'Snapon Braces lab', is_deleted: false },
  ];
  rows.app_settings = { value: { brand_name: 'Wrong platform clinic', phone: 'Wrong phone' } };
  from.mockImplementation((table: string) => {
    const chain: Record<string, unknown> = {};
    for (const method of ['select', 'eq', 'is', 'in', 'order', 'limit', 'maybeSingle', 'single']) {
      chain[method] = (...args: unknown[]) => { calls.push({ table, method, args }); return chain; };
    }
    chain.then = (resolve: (value: unknown) => void) => resolve({ data: rows[table] ?? null, error: null });
    return chain;
  });
});

describe('project-bound consent context', () => {
  it('uses the linked clinic instead of platform branding even with a partial patient supplied', async () => {
    const { values } = await resolveConsentContext({ patientId: 'project-1', patient: { patient_name: 'Stale supplied name' } });
    expect(values.clinic_name).toBe('ZZ Test Clinic');
    expect(values.clinic_phone).toBe('+255 111');
    expect(values.clinic_address).toBe('Clinic address');
    expect(values.patient_name).toBe('ZZ WF Test Patient');
  });
  it('leaves a missing clinic blank, never substituting the lab or platform', async () => {
    rows.patients = { patient_name: 'Unlinked', clinic_id: null, lab_id: 'lab-1' };
    const { values } = await resolveConsentContext({ patientId: 'project-1' });
    expect(values.clinic_name).toBe('');
    expect(values.clinic_phone).toBe('');
    expect(values.clinic_address).toBe('');
  });
  it('restricts the latest plan to this project through its phase', async () => {
    await resolveConsentContext({ patientId: 'project-1' });
    expect(calls).toContainEqual({ table: 'treatment_plans', method: 'eq', args: ['phases.patient_id', 'project-1'] });
  });
  it('restricts a selected treatment option to this project', async () => {
    await resolveConsentContext({ patientId: 'project-1', treatmentOptionId: 'option-1' });
    expect(calls).toContainEqual({ table: 'treatment_plan_options', method: 'eq', args: ['patient_id', 'project-1'] });
  });
});