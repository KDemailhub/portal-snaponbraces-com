/** Latest means creation time, not a renamed/reordered phase or plan. */
export function latestCreated<T extends { id: string; created_at: string }>(rows: readonly T[]): T | undefined {
  return rows.reduce<T | undefined>((latest, row) => {
    if (!latest) return row;
    const delta = Date.parse(row.created_at) - Date.parse(latest.created_at);
    return delta > 0 || (delta === 0 && row.id > latest.id) ? row : latest;
  }, undefined);
}

export function resolveProjectPlanSelection<P extends { id: string; created_at: string }, T extends { id: string; created_at: string; phase_id: string }>(
  phases: readonly P[], plans: readonly T[], phaseId?: string | null, planId?: string | null,
): { phaseId: string; planId: string } {
  const requestedPlan = plans.find(p => p.id === planId);
  const phase = phases.find(p => p.id === phaseId)
    ?? phases.find(p => p.id === requestedPlan?.phase_id)
    ?? latestCreated(phases);
  const phasePlans = plans.filter(p => p.phase_id === phase?.id);
  const plan = phasePlans.find(p => p.id === planId) ?? latestCreated(phasePlans);
  return { phaseId: phase?.id ?? '', planId: plan?.id ?? '' };
}
