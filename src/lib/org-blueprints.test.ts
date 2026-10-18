import { describe, expect, it } from 'vitest';
import { blueprintFor, validateSetup } from './org-blueprints';

describe('organisation blueprints', () => {
  it('company/distributor buys from the Shop but gets no clinical records', () => {
    const m = blueprintFor('company');
    expect(m).toContain('storefront');
    expect(m).not.toContain('clinical');
  });
  it('clinic gets clinical records and case planning', () => {
    expect(blueprintFor('clinic')).toEqual(expect.arrayContaining(['clinical', 'case_planning']));
  });
  it('no client blueprint switches on internal production or design', () => {
    for (const k of ['clinic', 'lab', 'company'] as const) {
      expect(blueprintFor(k)).not.toContain('production');
      expect(blueprintFor(k)).not.toContain('design');
    }
  });
  it('refuses a bad currency and prefix', () => {
    expect(validateSetup({ name: 'A', modules: ['clinical'], currency: 'US', prefix: 'x' })).toHaveLength(2);
    expect(validateSetup({ name: 'A', modules: ['clinical'], currency: 'TZS', prefix: 'TEZ' })).toEqual([]);
  });
  it('refuses no modules', () => {
    expect(validateSetup({ name: 'A', modules: [], currency: '', prefix: '' })).toEqual(['Choose at least one module.']);
  });
});
