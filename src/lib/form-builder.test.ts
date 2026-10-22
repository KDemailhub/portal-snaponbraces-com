import { describe, it, expect } from 'vitest';
import { normalizeFields } from './form-builder';

describe('normalizeFields legacy grouping', () => {
  it('groups flat clinical elements under category sections, labels become sub-sections', () => {
    const s = normalizeFields([
      { id: 'a', type: 'feasibility', label: 'Option A - Mandibular advancement' },
      { id: 'b', type: 'video', label: 'Option A - Simulation' },
      { id: 'c', type: 'model_analysis', label: 'Cephalomteric Report' },
      { id: 'd', type: 'table', label: 'Option A OR Option B - Phase 1 - 2x4' },
      { id: 'e', type: 'feasibility', label: 'Option B' },
    ]);
    expect(s.map((x) => x.title)).toEqual(['Feasibility', 'Analysis', 'Simulation', 'Table']);
    expect(s[0].elements.map((e) => e.label)).toEqual(['Option A - Mandibular advancement', 'Option B']);
  });
});
