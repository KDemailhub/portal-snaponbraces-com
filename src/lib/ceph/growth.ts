/**
 * Growth field — ported from the inKD ceph master suite (v32), numbers unchanged.
 *
 * Annual increments in the anatomical frame: +x anterior, +y inferior, in mm per
 * year, registered on Sella. Defaults are means from the classic longitudinal
 * series (Riolo/Michigan, Bhatia & Leighton, Björk) for a pubertal male; every
 * number is editable because the standard deviation on each is roughly half the
 * mean, and a mean is not a prediction for the child in the chair.
 *
 * KNOWN LIMITS. Each structure translates rigidly, so mandibular plane angle
 * does not change (real growth rotates the mandible, usually forward), Co–Gn
 * grows only by translation away from a fixed condyle (understating peak
 * condylar growth), and nasion's own displacement rotates S–N so SNA/SNB drift
 * slightly high. ANB, face height and the maxillo-mandibular difference are the
 * values this model is entitled to produce.
 */
import type { Points, Pt } from './landmarks';
import type { Region, SoftNode } from './vto';

export interface GrowthInc { x: number; y: number }
export type GrowthStage = 'pre' | 'peak' | 'post' | 'adult';

export interface GrowthState {
  on: boolean;
  years: number;
  stage: GrowthStage;
  sex: 'M' | 'F';
  /** modulate direction by the patient's own vertical pattern (FMA) */
  vert: boolean;
  inc: Record<string, GrowthInc>;
}

export const GROWTH_GROUPS: { id: string; label: string; keys: string[] }[] = [
  { id: 'cranial', label: 'Cranial base (N)', keys: ['N'] },
  /* the condyle stays in its fossa and the mandible grows away from it, so Co
     and Ar belong with the cranial structures */
  { id: 'porion', label: 'Porion / orbitale / basion / condyle', keys: ['Po', 'Or', 'Ba', 'Ar', 'Co'] },
  { id: 'maxilla', label: 'Maxillary complex', keys: ['ANS', 'PNS', 'A', 'Aalv', 'U1a', 'U1i', 'U1L', 'OcA'] },
  { id: 'mandible', label: 'Mandibular body and ramus', keys: ['Go', 'B', 'Pog', 'Gn', 'Me', 'L1a', 'L1i', 'OcP'] },
  { id: 'sNose', label: 'Nose (soft)', keys: ['Pn', 'Cm', 'Sn'] },
  { id: 'sUpper', label: 'Forehead / upper face (soft)', keys: ['G', "N'"] },
  { id: 'sLip', label: 'Lips (soft)', keys: ["A'", 'UL', 'Sto', 'LL', 'Si', "AB'", "B'"] },
  { id: 'sChin', label: 'Soft chin / throat', keys: ["Pog'", "Gn'", "Me'", 'C'] },
];

export const GROWTH_DEFAULT: Record<string, GrowthInc> = {
  cranial: { x: 0.35, y: 0.20 }, porion: { x: 0.12, y: 0.25 },
  maxilla: { x: 0.45, y: 0.90 }, mandible: { x: 0.70, y: 2.10 },
  sNose: { x: 0.60, y: 0.85 }, sUpper: { x: 0.25, y: 0.25 },
  sLip: { x: 0.45, y: 1.20 }, sChin: { x: 0.70, y: 2.00 },
};

export const GROWTH_STAGES: Record<GrowthStage, { label: string; m: number }> = {
  pre: { label: 'Pre-pubertal (CS1–2)', m: 0.60 },
  peak: { label: 'Pubertal peak (CS3–4)', m: 1.00 },
  post: { label: 'Post-pubertal (CS5–6)', m: 0.28 },
  adult: { label: 'Growth complete', m: 0.00 },
};

export function emptyGrowth(): GrowthState {
  return { on: false, years: 2, stage: 'peak', sex: 'M', vert: true, inc: JSON.parse(JSON.stringify(GROWTH_DEFAULT)) };
}

export function growthMultiplier(g: GrowthState): number {
  let m = (GROWTH_STAGES[g.stage] || GROWTH_STAGES.peak).m;
  if (g.sex === 'F') m *= 0.82;   /* smaller and earlier-finishing increments */
  return m * (+g.years || 0);
}

/** A vertical grower puts more of the increment into descent, less into
 *  projection — and the reverse for a horizontal pattern. FMA is the index. */
export function growthTilt(g: GrowthState, fma: number | null | undefined): { h: number; v: number } {
  if (!g.vert) return { h: 1, v: 1 };
  if (fma === null || fma === undefined || Number.isNaN(fma)) return { h: 1, v: 1 };
  const t = Math.max(-1, Math.min(1, (fma - 25) / 12));
  return { h: 1 - 0.35 * t, v: 1 + 0.35 * t };
}

let GKEY: Record<string, string> | null = null;
export function growthKeyIndex(): Record<string, string> {
  if (GKEY) return GKEY;
  GKEY = {};
  GROWTH_GROUPS.forEach((g) => g.keys.forEach((k) => { GKEY![k] = g.id; }));
  return GKEY;
}

export function growthActive(g: GrowthState, mmPerPx: number | null): boolean {
  return !!g.on && mmPerPx !== null && growthMultiplier(g) > 0;
}

export interface GrowthCtx { g: GrowthState; mmPerPx: number | null; f: 1 | -1; fma: number | null }

/** screen-space displacement of one landmark, in pixels */
export function growthDelta(key: string, ctx: GrowthCtx): Pt {
  const { g, mmPerPx, f } = ctx;
  if (!growthActive(g, mmPerPx) || mmPerPx === null) return { x: 0, y: 0 };
  if (key === 'S' || key === 'Cal1' || key === 'Cal2') return { x: 0, y: 0 };
  const gid = growthKeyIndex()[key];
  if (!gid) return { x: 0, y: 0 };
  const inc = g.inc[gid] || { x: 0, y: 0 };
  const yrs = growthMultiplier(g), tilt = growthTilt(g, ctx.fma);
  const mmX = (inc.x || 0) * yrs * tilt.h, mmY = (inc.y || 0) * yrs * tilt.v;
  return { x: (mmX / mmPerPx) * f, y: mmY / mmPerPx };
}

/** the same field sampled anywhere, blended from the soft anchors by inverse square distance */
export function growthDeltaAt(p: Pt, pts: Points, ctx: GrowthCtx): Pt {
  if (!growthActive(ctx.g, ctx.mmPerPx)) return { x: 0, y: 0 };
  let sx = 0, sy = 0, wsum = 0;
  for (const grp of GROWTH_GROUPS) {
    if (grp.id.charAt(0) !== 's') continue;
    for (const k of grp.keys) {
      if (!pts[k]) continue;
      const d = growthDelta(k, ctx);
      const dx = pts[k].x - p.x, dy = pts[k].y - p.y;
      const w = 1 / (dx * dx + dy * dy + 1e-6);
      sx += d.x * w; sy += d.y * w; wsum += w;
    }
  }
  if (!wsum) return { x: 0, y: 0 };
  return { x: sx / wsum, y: sy / wsum };
}

const REGION_GROWTH_GROUP: Record<string, string> = {
  maxilla: 'maxilla', u1: 'maxilla', u6: 'maxilla',
  mandible: 'mandible', l1: 'mandible', l6: 'mandible', chin: 'mandible',
};

/** Advance the whole geometry by the growth field. A region cut from the
 *  mandible rides the mandible's growth, or treatment movement would be
 *  measured from where the bone used to be. */
export function applyGrowth(
  pts: Points, soft: SoftNode[], regions: Region[], ctx: GrowthCtx,
): { pts: Points; soft: SoftNode[]; regions: Region[] } {
  if (!growthActive(ctx.g, ctx.mmPerPx) || ctx.mmPerPx === null) return { pts, soft, regions };
  const gp: Points = {};
  for (const k of Object.keys(pts)) {
    const d = growthDelta(k, ctx);
    gp[k] = { x: pts[k].x + d.x, y: pts[k].y + d.y };
  }
  const gs = soft.map((n) => {
    const d = growthDeltaAt(n, pts, ctx);
    return { x: n.x + d.x, y: n.y + d.y };
  });
  const yrs = growthMultiplier(ctx.g), tilt = growthTilt(ctx.g, ctx.fma);
  const gr = regions.map((r) => {
    const gid = REGION_GROWTH_GROUP[r.type];
    if (!gid) return r;
    const inc = ctx.g.inc[gid] || { x: 0, y: 0 };
    const sx = (((inc.x || 0) * yrs * tilt.h) / ctx.mmPerPx!) * ctx.f;
    const sy = ((inc.y || 0) * yrs * tilt.v) / ctx.mmPerPx!;
    return { ...r, poly: r.poly.map((q) => ({ x: q.x + sx, y: q.y + sy })), cx: r.cx + sx, cy: r.cy + sy };
  });
  return { pts: gp, soft: gs, regions: gr };
}

export function growthSummary(g: GrowthState, fma: number | null): string {
  const yrs = growthMultiplier(g);
  if (yrs <= 0) return 'No growth increment (growth complete or zero years).';
  const tilt = growthTilt(g, fma);
  const pattern = tilt.v > 1.02 ? 'vertical' : tilt.v < 0.98 ? 'horizontal' : 'average';
  return `${g.years} year(s) × ${GROWTH_STAGES[g.stage].label} × ${g.sex === 'F' ? 'female 0.82' : 'male 1.00'} = ${yrs.toFixed(2)} increment-years, direction modulated for a ${pattern} pattern.`;
}
