/**
 * The one forward model. Growth advances the geometry first, then the treatment
 * movements are applied on top, and the resulting landmark set is measured
 * through the same engine as the diagnostic report — so a VTO number and a
 * diagnosis number are never produced by two different code paths.
 */
import type { Points } from './landmarks';
import { facing } from './geometry';
import { computeAll, type Measurements } from './measure';
import { applyGrowth, growthActive, type GrowthCtx, type GrowthState } from './growth';
import { simulate, type Region, type SimResult, type SoftNode, type VtoState } from './vto';

export interface ForwardInput {
  pts: Points;
  mmPerPx: number | null;
  vto: VtoState;
  growth: GrowthState;
  /** FMA of the untreated film, used for the growth direction tilt */
  fma: number | null;
}

export interface ForwardResult extends SimResult {
  metrics: Measurements;
  /** geometry after growth but before treatment movement */
  grown: { pts: Points; soft: SoftNode[]; regions: Region[] };
}

function ctxOf(i: ForwardInput): GrowthCtx {
  return { g: i.growth, mmPerPx: i.mmPerPx, f: facing(i.pts), fma: i.fma };
}

/** Simulated landmarks, outline and metrics for the current plan. */
export function forward(i: ForwardInput): ForwardResult {
  const grown = applyGrowth(i.pts, i.vto.soft, i.vto.regions, ctxOf(i));
  const sim = simulate(grown.pts, i.mmPerPx, { ...i.vto, soft: grown.soft, regions: grown.regions });
  return { ...sim, metrics: computeAll(sim.points, i.mmPerPx), grown };
}

/** Growth with every treatment movement zeroed — the untreated trajectory. */
export function growthOnly(i: ForwardInput): ForwardResult | null {
  if (!growthActive(i.growth, i.mmPerPx)) return null;
  const zeroed = i.vto.regions.map((r) => ({ ...r, dx: 0, dy: 0, rot: 0 }));
  return forward({ ...i, vto: { ...i.vto, regions: zeroed } });
}
