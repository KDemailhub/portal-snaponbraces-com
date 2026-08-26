/**
 * VTO engine — ported from the inKD ceph master suite (v32) without change to
 * any number or formula. Pure functions only: no DOM, no I/O, no access logic.
 *
 * Model: the clinician draws hard-tissue *regions* on the film and gives each a
 * role. A region translates (mm, anatomically signed) and rotates about its own
 * centroid. Hard landmarks inside a region ride with it. Soft-tissue landmarks
 * move by published soft-to-hard response ratios driven by the region roles, and
 * the traced silhouette is interpolated between those anchors with a monotone
 * cubic so an unmoved anchor actively holds its own tissue still.
 */
import type { Points, Pt } from './landmarks';
import { LANDMARK_BY_KEY } from './landmarks';
import { dist, facing, sub } from './geometry';

/* ------------------------------------------------------------------ types */

export type RegionRole =
  | 'maxilla' | 'mandible' | 'chin' | 'u1' | 'l1' | 'u6' | 'l6' | 'custom';

export interface Region {
  uid: number;
  type: RegionRole;
  name: string;
  poly: Pt[];
  /** anterior (+) / posterior (−) translation in mm */
  dx: number;
  /** inferior (+) / superior (−, impaction) translation in mm */
  dy: number;
  /** rotation in degrees, clockwise positive */
  rot: number;
  cx: number;
  cy: number;
  locked: boolean;
  smooth: number;
}

export interface SoftNode { x: number; y: number }

export interface RatioDriver {
  drv: RegionRole;
  h: number;
  hAdv: number;
  v: number;
}

export interface RatioRow extends RatioDriver {
  k: string;
  extra?: RatioDriver[];
  src: string;
}

export interface VtoState {
  regions: Region[];
  soft: SoftNode[];
  ratios: RatioRow[];
  /** transition-band width in mm */
  bandMm: number;
  opacity: number;
  showSim: boolean;
  nextUid: number;
}

export const REGION_TYPES: { id: RegionRole; name: string; rep: string | null }[] = [
  { id: 'maxilla', name: 'Maxilla (Le Fort I)', rep: 'A' },
  { id: 'mandible', name: 'Mandible (BSSO)', rep: 'B' },
  { id: 'chin', name: 'Chin (genioplasty)', rep: 'Pog' },
  { id: 'u1', name: 'Upper incisor', rep: 'U1i' },
  { id: 'l1', name: 'Lower incisor', rep: 'L1i' },
  { id: 'u6', name: 'Upper molar', rep: null },
  { id: 'l6', name: 'Lower molar', rep: null },
  { id: 'custom', name: 'Custom region', rep: null },
];

export const RT: Record<RegionRole, { id: RegionRole; name: string; rep: string | null }> =
  Object.fromEntries(REGION_TYPES.map((r) => [r.id, r])) as never;

/** Soft-to-hard response ratios. H = anteroposterior, V = vertical. */
export const DEFAULT_RATIOS: RatioRow[] = [
  { k: 'Pn', drv: 'maxilla', h: 0.20, hAdv: 0.20, v: 0.20, src: 'Nasal tip : A-point 0.20 : 1 (maxillary advancement / impaction)' },
  { k: 'Cm', drv: 'maxilla', h: 0.25, hAdv: 0.25, v: 0.20, extra: [{ drv: 'u1', h: 0.10, hAdv: 0.10, v: 0.05 }], src: 'Columella : A-point 0.25 : 1, with a small (0.10 : 1) response to incisor movement — the source of nasolabial angle change' },
  { k: 'Sn', drv: 'maxilla', h: 0.25, hAdv: 0.25, v: 0.20, extra: [{ drv: 'u1', h: 0.22, hAdv: 0.22, v: 0.10 }], src: 'Subnasale : A-point 0.20–0.30 : 1, plus 0.20–0.25 : 1 to upper incisor advancement / retraction' },
  { k: "A'", drv: 'u1', h: 0.60, hAdv: 0.45, v: 0.25, extra: [{ drv: 'maxilla', h: 0.30, hAdv: 0.30, v: 0.15 }], src: 'Labial superior sulcus : U1 0.55–0.65 : 1 on retraction, 0.40–0.50 : 1 on advancement' },
  { k: 'UL', drv: 'u1', h: 0.70, hAdv: 0.45, v: 0.20, src: 'Labrale superius : U1 0.60–0.75 : 1 on retraction, 0.40–0.50 : 1 on advancement' },
  { k: 'Sto', drv: 'u1', h: 0.60, hAdv: 0.42, v: 0.35, extra: [{ drv: 'l1', h: 0.20, hAdv: 0.20, v: 0.15 }], src: 'Stomion : predominantly upper-incisor driven, with a minor lower-incisor contribution' },
  { k: 'LL', drv: 'l1', h: 0.70, hAdv: 0.60, v: 0.30, extra: [{ drv: 'chin', h: 0.25, hAdv: 0.25, v: 0.30 }, { drv: 'u1', h: 0.15, hAdv: 0.15, v: 0.05 }], src: 'Labrale inferius : L1 / B-point 0.60–0.80 : 1, with the lower lip additionally carried by chin advancement and draped by the upper incisor' },
  { k: 'Si', drv: 'mandible', h: 0.70, hAdv: 0.70, v: 0.50, extra: [{ drv: 'l1', h: 0.20, hAdv: 0.20, v: 0.10 }], src: 'Labiomental sulcus : B-point 0.70 : 1' },
  { k: "Pog'", drv: 'chin', h: 0.95, hAdv: 0.95, v: 0.90, src: 'Soft-tissue pogonion : hard pogonion 0.90–1.00 : 1' },
  { k: "Gn'", drv: 'chin', h: 0.95, hAdv: 0.95, v: 0.92, src: 'Soft-tissue gnathion : hard chin 0.90–1.00 : 1' },
  { k: "Me'", drv: 'chin', h: 0.90, hAdv: 0.90, v: 0.90, src: 'Soft-tissue menton : hard menton 0.90–1.00 : 1, mainly vertical' },
];

/** Movement beyond these magnitudes (mm) leaves the range in which the published
 *  linear soft-tissue ratios were derived. */
export const RATIO_VALID_MM = { retract: 7, advance: 5, vertical: 6 };

const DRIVER_FALLBACK: Record<string, RegionRole[]> = {
  chin: ['chin', 'mandible'],
  mandible: ['mandible', 'chin'],
  l1: ['l1', 'mandible'],
  u1: ['u1', 'maxilla'],
  maxilla: ['maxilla'],
};

/** Anatomical zone of each bound soft-tissue landmark. */
export const SOFT_ZONE: Record<string, string> = {
  Pn: 'nasal', Cm: 'nasal', Sn: 'nasal', "A'": 'upperLip', UL: 'upperLip', Sto: 'upperLip',
  LL: 'lowerLip', Si: 'chin', "Pog'": 'chin', "Gn'": 'chin', "Me'": 'submental',
};

/** How readily each zone's tissue absorbs a neighbouring displacement: the
 *  cartilage-supported nose and tethered neck are stiff, lips and chin pad
 *  compliant. Decides which side of a boundary the transition sits in. */
export const ZONE_COMPLIANCE: Record<string, number> = {
  nasal: 0.15, upperLip: 0.85, lowerLip: 0.85, chin: 0.90,
  submental: 0.60, neck: 0.20, other: 0.50, _fixed: 0.05,
};

export function emptyVto(): VtoState {
  return {
    regions: [], soft: [], ratios: JSON.parse(JSON.stringify(DEFAULT_RATIOS)),
    bandMm: 6, opacity: 85, showSim: true, nextUid: 1,
  };
}

/* -------------------------------------------------------------- geometry */

export function polyCentroid(poly: Pt[]): Pt {
  let a = 0, cx = 0, cy = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length];
    const f = p.x * q.y - q.x * p.y;
    a += f; cx += (p.x + q.x) * f; cy += (p.y + q.y) * f;
  }
  if (Math.abs(a) < 1e-9) {
    return {
      x: poly.reduce((s, p) => s + p.x, 0) / (poly.length || 1),
      y: poly.reduce((s, p) => s + p.y, 0) / (poly.length || 1),
    };
  }
  a *= 0.5;
  return { x: cx / (6 * a), y: cy / (6 * a) };
}

export function pointInPoly(p: Pt, poly: Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x, yi = poly[i].y, xj = poly[j].x, yj = poly[j].y;
    if (((yi > p.y) !== (yj > p.y)) && (p.x < ((xj - xi) * (p.y - yi)) / ((yj - yi) || 1e-9) + xi)) inside = !inside;
  }
  return inside;
}

/** Closed Catmull-Rom → cubic bezier. t = 0 gives the raw polygon. */
export function closedPath(poly: Pt[], t = 0.65): string {
  if (!poly || poly.length < 2) return '';
  const n = poly.length;
  if (n === 2) return `M ${poly[0].x} ${poly[0].y} L ${poly[1].x} ${poly[1].y} Z`;
  const tension = Math.max(0, Math.min(1, t));
  if (tension < 0.02) return `M ${poly.map((p) => `${p.x} ${p.y}`).join(' L ')} Z`;
  const at = (i: number) => poly[((i % n) + n) % n];
  let d = `M ${poly[0].x} ${poly[0].y}`;
  for (let i = 0; i < n; i++) {
    const p0 = at(i - 1), p1 = at(i), p2 = at(i + 1), p3 = at(i + 2);
    const c1 = { x: p1.x + ((p2.x - p0.x) / 6) * tension, y: p1.y + ((p2.y - p0.y) / 6) * tension };
    const c2 = { x: p2.x - ((p3.x - p1.x) / 6) * tension, y: p2.y - ((p3.y - p1.y) / 6) * tension };
    d += ` C ${c1.x} ${c1.y}, ${c2.x} ${c2.y}, ${p2.x} ${p2.y}`;
  }
  return `${d} Z`;
}

/** Open polyline through the silhouette nodes. */
export function nodePath(nodes: SoftNode[]): string {
  if (!nodes.length) return '';
  return `M ${nodes.map((n) => `${n.x} ${n.y}`).join(' L ')}`;
}

export function makeRegion(uid: number, role: RegionRole, poly: Pt[], smooth = 0.65): Region {
  const c = polyCentroid(poly);
  const rt = RT[role] || RT.custom;
  return {
    uid, type: rt.id, name: rt.name, poly, dx: 0, dy: 0, rot: 0,
    cx: c.x, cy: c.y, locked: false, smooth,
  };
}

/** Region point transform in image pixels. mmPerPx null = no translation. */
export function regionTransform(r: Region, mmPerPx: number | null, f: 1 | -1) {
  const th = (r.rot * Math.PI) / 180, cos = Math.cos(th), sin = Math.sin(th);
  const tx = (mmPerPx ? r.dx / mmPerPx : 0) * f;
  const ty = mmPerPx ? r.dy / mmPerPx : 0;
  return (p: Pt): Pt => {
    const x = p.x - r.cx, y = p.y - r.cy;
    return { x: r.cx + x * cos - y * sin + tx, y: r.cy + x * sin + y * cos + ty };
  };
}

export function regionTransformAttr(r: Region, mmPerPx: number | null, f: 1 | -1): string {
  const tx = (mmPerPx ? r.dx / mmPerPx : 0) * f;
  const ty = mmPerPx ? r.dy / mmPerPx : 0;
  return `translate(${tx} ${ty}) rotate(${r.rot} ${r.cx} ${r.cy})`;
}

export function regionMoved(r: Region): boolean {
  return Math.abs(r.dx) >= 0.05 || Math.abs(r.dy) >= 0.05 || Math.abs(r.rot) >= 0.05;
}

export function movementSummary(r: Region): string {
  const parts: string[] = [];
  if (Math.abs(r.dx) >= 0.05) parts.push(`${r.dx > 0 ? '+' : ''}${r.dx.toFixed(1)} mm ${r.dx > 0 ? 'advance' : 'setback'}`);
  if (Math.abs(r.dy) >= 0.05) parts.push(`${Math.abs(r.dy).toFixed(1)} mm ${r.dy < 0 ? 'impaction' : 'inferior'}`);
  if (Math.abs(r.rot) >= 0.05) parts.push(`${Math.abs(r.rot).toFixed(1)}° ${r.rot > 0 ? 'CW' : 'CCW'}`);
  return parts.join(' · ');
}

/* ------------------------------------------ Fritsch-Carlson monotone cubic */

export function pchipSlopes(xs: number[], ys: number[]): number[] {
  const n = xs.length;
  const m = new Array(n).fill(0);
  if (n < 2) return m;
  const h: number[] = [], dk: number[] = [];
  for (let i = 0; i < n - 1; i++) { h[i] = (xs[i + 1] - xs[i]) || 1e-9; dk[i] = (ys[i + 1] - ys[i]) / h[i]; }
  for (let i = 1; i < n - 1; i++) {
    if (dk[i - 1] * dk[i] <= 0) { m[i] = 0; continue; }
    const w1 = 2 * h[i] + h[i - 1], w2 = h[i] + 2 * h[i - 1];
    m[i] = (w1 + w2) / (w1 / dk[i - 1] + w2 / dk[i]);
  }
  const endSlope = (d0: number, d1: number, h0: number, h1: number) => {
    let t = ((2 * h0 + h1) * d0 - h0 * d1) / (h0 + h1);
    if (t * d0 <= 0) t = 0;
    else if (d0 * d1 <= 0 && Math.abs(t) > Math.abs(3 * d0)) t = 3 * d0;
    return t;
  };
  if (n === 2) { m[0] = dk[0]; m[1] = dk[0]; return m; }
  m[0] = endSlope(dk[0], dk[1], h[0], h[1]);
  m[n - 1] = endSlope(dk[n - 2], dk[n - 3], h[n - 2], h[n - 3]);
  return m;
}

export function pchipEval(xs: number[], ys: number[], ms: number[], x: number): number {
  const n = xs.length;
  if (!n) return 0;
  if (x <= xs[0]) return ys[0];
  if (x >= xs[n - 1]) return ys[n - 1];
  let i = 0;
  while (i < n - 2 && x > xs[i + 1]) i++;
  const h = (xs[i + 1] - xs[i]) || 1e-9, t = (x - xs[i]) / h, t2 = t * t, t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h * ms[i]
    + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h * ms[i + 1];
}

/* ------------------------------------------------------------- simulation */

export interface ZoneReportRow {
  key: string; zone: string; dx: number | null; dy: number | null;
  boundNode: number; bindGapMM: number | null;
}

export interface SimResult {
  points: Points;
  outline: SoftNode[];
  softDelta: Record<string, Pt>;
  zones: ZoneReportRow[];
}

function bandPx(totalArc: number, bandMm: number, mmPerPx: number | null): number {
  const mm = Math.max(1, bandMm);
  if (mmPerPx) return Math.min(totalArc * 0.4, mm / mmPerPx);
  return totalArc * 0.06 * (mm / 6);
}

/** Displacement (px) of a driver role, from the transform of its representative landmark. */
export function driverDelta(
  pts: Points, regions: Region[], drv: RegionRole, mmPerPx: number | null, f: 1 | -1,
): Pt {
  const chain = DRIVER_FALLBACK[drv] || [drv];
  for (const id of chain) {
    const r = regions.find((x) => x.type === id);
    if (!r) continue;
    const rep = RT[id]?.rep;
    const anchor = rep && pts[rep] ? pts[rep] : { x: r.cx, y: r.cy };
    const t = regionTransform(r, mmPerPx, f)(anchor);
    return { x: t.x - anchor.x, y: t.y - anchor.y };
  }
  return { x: 0, y: 0 };
}

/** Full simulated landmark set + simulated soft outline. */
export function simulate(pts: Points, mmPerPx: number | null, st: VtoState): SimResult {
  const f = facing(pts);
  const out: Points = {};
  const { regions, ratios, soft } = st;

  /* hard tissue: any non-soft landmark inside a region polygon rides with it */
  for (const key of Object.keys(pts)) {
    if (key === 'Cal1' || key === 'Cal2') { out[key] = { ...pts[key] }; continue; }
    let p: Pt = { ...pts[key] };
    const isSoft = LANDMARK_BY_KEY[key]?.g === 'soft';
    if (!isSoft) {
      for (const r of regions) {
        if (r.poly.length > 2 && pointInPoly(pts[key], r.poly)) { p = regionTransform(r, mmPerPx, f)(pts[key]); break; }
      }
    }
    out[key] = p;
  }

  /* soft tissue: ratio-driven from the hard drivers, resolved along the anterior axis */
  const softDelta: Record<string, Pt> = {};
  for (const rt of ratios) {
    if (!pts[rt.k]) continue;
    const acc = { x: 0, y: 0 };
    const apply = (d: Pt, rh: number, rhAdv: number | undefined, rv: number) => {
      if (!d || (!d.x && !d.y)) return;
      const ah = d.x * f;
      const ratioH = ah < 0 ? rh : (rhAdv !== undefined ? rhAdv : rh);
      acc.x += (ratioH || 0) * ah * f;
      acc.y += (rv || 0) * d.y;
    };
    apply(driverDelta(pts, regions, rt.drv, mmPerPx, f), rt.h, rt.hAdv, rt.v);
    (rt.extra || []).forEach((x) => apply(driverDelta(pts, regions, x.drv, mmPerPx, f), x.h, x.hAdv, x.v));
    softDelta[rt.k] = acc;
    out[rt.k] = { x: pts[rt.k].x + acc.x, y: pts[rt.k].y + acc.y };
  }
  /* glabella is a fixed cranial reference and never moves */
  if (pts['G']) out['G'] = { ...pts['G'] };

  /* Outline propagation: every bound soft landmark is an anchor even when its
     displacement is zero, so unmoved tissue actively holds still. Displacement
     is interpolated along arc length with a monotone cubic, and where a stiff
     zone meets a compliant one a virtual knot keeps the transition inside the
     compliant tissue. */
  const anchorKeys = Object.keys(softDelta).filter((kk) => pts[kk]);
  let softOut: SoftNode[] = soft.map((n) => ({ ...n }));
  let zoneReport: ZoneReportRow[] = [];

  if (soft.length > 1 && anchorKeys.length) {
    const S = [0];
    for (let i = 1; i < soft.length; i++) S.push(S[i - 1] + dist(soft[i - 1], soft[i]));
    const total = S[S.length - 1] || 1;
    const band = bandPx(total, st.bandMm, mmPerPx);
    const maxBind = total * 0.30;

    interface Knot { s: number; d: Pt; zone: string; key?: string; node?: number; gap?: number; virtual?: boolean }
    const anchors: Knot[] = [];
    anchorKeys.forEach((kk) => {
      let bi = -1, bd = Infinity;
      soft.forEach((n, i) => { const d = dist(n, pts[kk]); if (d < bd) { bd = d; bi = i; } });
      if (bi < 0 || bd > maxBind) return;
      anchors.push({ s: S[bi], node: bi, d: softDelta[kk], key: kk, zone: SOFT_ZONE[kk] || 'other', gap: bd });
    });
    anchors.sort((a, b) => a.s - b.s);
    const dedup: Knot[] = [];
    anchors.forEach((a) => {
      const prev = dedup[dedup.length - 1];
      if (prev && Math.abs(prev.s - a.s) < 1e-6) { if ((a.gap ?? 0) < (prev.gap ?? 0)) dedup[dedup.length - 1] = a; return; }
      dedup.push(a);
    });

    /* pinned ends: the cranial/forehead end and the throat end never move */
    const chain: Knot[] = [
      { s: S[0] - 1e-6, d: { x: 0, y: 0 }, zone: '_fixed', key: '(superior end)' } as Knot,
      ...dedup,
      { s: total + 1e-6, d: { x: 0, y: 0 }, zone: '_fixed', key: '(inferior end)' } as Knot,
    ];

    const taper = band;
    const knots: Knot[] = [];
    for (let i = 0; i < chain.length; i++) {
      knots.push(chain[i]);
      const a = chain[i], b = chain[i + 1];
      if (!b) break;
      const span = b.s - a.s;
      if (span <= 1e-6 || a.zone === b.zone) continue;
      const moved = Math.hypot(b.d.x - a.d.x, b.d.y - a.d.y);
      if (moved < 1e-6) continue;
      const ca = ZONE_COMPLIANCE[a.zone] ?? 0.5;
      const cb = ZONE_COMPLIANCE[b.zone] ?? 0.5;
      const lim = Math.min(taper, span * 0.4);
      const hold = 0.10;
      if (ca < cb - 0.12) {
        knots.push({ s: a.s + lim, zone: a.zone, virtual: true, d: { x: a.d.x + (b.d.x - a.d.x) * hold, y: a.d.y + (b.d.y - a.d.y) * hold } });
      } else if (cb < ca - 0.12) {
        knots.push({ s: b.s - lim, zone: b.zone, virtual: true, d: { x: b.d.x + (a.d.x - b.d.x) * hold, y: b.d.y + (a.d.y - b.d.y) * hold } });
      }
    }
    knots.sort((p, q) => p.s - q.s);
    const XS = knots.map((a) => a.s), YX = knots.map((a) => a.d.x), YY = knots.map((a) => a.d.y);
    const MX = pchipSlopes(XS, YX), MY = pchipSlopes(XS, YY);
    softOut = soft.map((n, i) => ({
      x: n.x + pchipEval(XS, YX, MX, S[i]),
      y: n.y + pchipEval(XS, YY, MY, S[i]),
    }));
    zoneReport = dedup.map((a) => ({
      key: a.key || '', zone: a.zone,
      dx: mmPerPx ? a.d.x * mmPerPx * f : null,
      dy: mmPerPx ? a.d.y * mmPerPx : null,
      boundNode: a.node ?? -1,
      bindGapMM: mmPerPx ? (a.gap ?? 0) * mmPerPx : null,
    }));
  }

  return { points: out, outline: softOut, softDelta, zones: zoneReport };
}

/** Largest turn angle between consecutive segments — flags a profile kink. */
export function outlineKink(N: SoftNode[]): number {
  let worst = 0;
  for (let i = 1; i < N.length - 1; i++) {
    const a = sub(N[i], N[i - 1]), b = sub(N[i + 1], N[i]);
    const la = Math.hypot(a.x, a.y), lb = Math.hypot(b.x, b.y);
    if (la < 1e-6 || lb < 1e-6) continue;
    const cosang = Math.max(-1, Math.min(1, (a.x * b.x + a.y * b.y) / (la * lb)));
    worst = Math.max(worst, (Math.acos(cosang) * 180) / Math.PI);
  }
  return worst;
}

/* ---------------------------------------------------------- autorotation */

export interface AutorotResult { ok: boolean; message: string; regions?: Region[]; theta?: number }

/**
 * Maxillary impaction lets the mandible rotate closed about the condyle. The
 * angle is derived geometrically as the arc subtended at the condyle by the
 * vertical change at the posterior occlusal contact — never a flat ratio.
 */
export function computeAutorotation(pts: Points, mmPerPx: number | null, st: VtoState): AutorotResult {
  const max = st.regions.find((r) => r.type === 'maxilla');
  const man = st.regions.find((r) => r.type === 'mandible');
  const cond = pts['Co'] || pts['Ar'] || null;
  if (!max || !man || !cond || !pts['OcP']) {
    return { ok: false, message: 'Needs both a maxilla and a mandible region, a condylar landmark (Co or Ar) and the posterior occlusal point OcP.' };
  }
  if (mmPerPx === null) {
    return { ok: false, message: 'Calibrate the radiograph first — autorotation is derived from a millimetre impaction.' };
  }
  if (Math.abs(max.dy) < 0.05) {
    return { ok: false, message: 'Set a vertical movement on the maxilla first (negative = impaction).' };
  }
  const armMM = dist(cond, pts['OcP']) * mmPerPx;
  if (armMM < 5) return { ok: false, message: 'Condyle-to-molar distance is implausibly short — check Co / OcP.' };
  const theta = (Math.asin(Math.max(-1, Math.min(1, max.dy / armMM))) * 180) / Math.PI;
  const f = facing(pts);
  const rot = +(theta * f).toFixed(2);
  const regions = st.regions.map((r) => {
    if (r.type === 'mandible' || r.type === 'chin') return { ...r, rot, cx: cond.x, cy: cond.y };
    return r;
  });
  const chin = st.regions.some((r) => r.type === 'chin');
  return {
    ok: true, theta, regions,
    message: `Autorotation ${Math.abs(theta).toFixed(2)}° ${max.dy < 0 ? 'closing (counter-clockwise on the facing side)' : 'opening'} about ${pts['Co'] ? 'Co' : 'Ar'}, from a ${Math.abs(max.dy).toFixed(1)} mm ${max.dy < 0 ? 'impaction' : 'down-graft'} over a ${armMM.toFixed(1)} mm condyle-to-molar arm. Applied to the mandible${chin ? ' and chin' : ''} region.`,
  };
}

/* ------------------------------------------------------------ guardrails */

/** Cautions where the plan leaves the range the published ratios were derived in. */
export function vtoGuardrails(pts: Points, st: VtoState, outline: SoftNode[]): string[] {
  const w: string[] = [];
  for (const r of st.regions) {
    const anterior = r.dx;
    if (Math.abs(anterior) > 10) {
      w.push(`${r.name}: ${Math.abs(anterior).toFixed(1)} mm sagittal movement exceeds the range in which published soft-tissue ratios were derived.`);
    }
    if (Math.abs(r.dy) > RATIO_VALID_MM.vertical) {
      w.push(`${r.name}: ${Math.abs(r.dy).toFixed(1)} mm vertical movement exceeds ~${RATIO_VALID_MM.vertical} mm; vertical soft-tissue response becomes non-linear.`);
    }
    if ((r.type === 'u1' || r.type === 'l1') && anterior > RATIO_VALID_MM.advance) {
      w.push(`${r.name}: incisor advancement of ${anterior.toFixed(1)} mm exceeds ~${RATIO_VALID_MM.advance} mm; the lip drapes rather than follows and the published advancement ratios under-predict lip strain.`);
    }
    if ((r.type === 'u1' || r.type === 'l1') && anterior < -RATIO_VALID_MM.retract) {
      w.push(`${r.name}: incisor retraction of ${Math.abs(anterior).toFixed(1)} mm exceeds ~${RATIO_VALID_MM.retract} mm; lip response flattens out beyond this range.`);
    }
  }
  const kink = outline.length > 2 ? outlineKink(outline) : 0;
  if (kink > 62) w.push(`Predicted profile has a ${kink.toFixed(0)}° discontinuity — widen the transition band or add a silhouette node across the step.`);
  if (!st.soft.length && st.regions.some(regionMoved)) {
    w.push('No soft-tissue silhouette is traced, so only landmarks are predicted — trace the profile for a visual VTO.');
  }
  return w;
}
