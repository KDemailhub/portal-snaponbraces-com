import { describe, expect, it } from 'vitest';
import { resolveProjectPlanSelection } from './project-plan-selection';
const phases = [
  { id: 'old', created_at: '2026-01-01T00:00:00Z' },
  { id: 'new', created_at: '2026-12-01T00:00:00Z' },
];
const plans = [
  { id: 'old-plan', phase_id: 'old', created_at: '2026-01-02T00:00:00Z' },
  { id: 'first', phase_id: 'new', created_at: '2026-12-02T00:00:00Z' },
  { id: 'latest', phase_id: 'new', created_at: '2026-12-03T00:00:00Z' },
];
describe('project opening selection', () => {
  it('opens latest phase and latest plan regardless of list order', () => {
    expect(resolveProjectPlanSelection(phases, plans)).toEqual({ phaseId: 'new', planId: 'latest' });
    expect(resolveProjectPlanSelection([...phases].reverse(), [...plans].reverse())).toEqual({ phaseId: 'new', planId: 'latest' });
  });
  it('preserves an explicit phase link and selects its latest plan', () => {
    expect(resolveProjectPlanSelection(phases, plans, 'old')).toEqual({ phaseId: 'old', planId: 'old-plan' });
  });
  it('opens the phase belonging to an explicitly linked plan', () => {
    expect(resolveProjectPlanSelection(phases, plans, null, 'old-plan')).toEqual({ phaseId: 'old', planId: 'old-plan' });
  });
  it('does not substitute a plan from another phase', () => {
    expect(resolveProjectPlanSelection(phases, plans, 'new', 'old-plan')).toEqual({ phaseId: 'new', planId: 'latest' });
  });
  it('only selects from visible plans provided by the caller', () => {
    expect(resolveProjectPlanSelection(phases, plans.filter(p => p.id !== 'latest'))).toEqual({ phaseId: 'new', planId: 'first' });
  });
  it('handles empty phases and invalid links', () => {
    expect(resolveProjectPlanSelection(phases, [], 'missing', 'missing')).toEqual({ phaseId: 'new', planId: '' });
    expect(resolveProjectPlanSelection([], plans)).toEqual({ phaseId: '', planId: '' });
  });
});
