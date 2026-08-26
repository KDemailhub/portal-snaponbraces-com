/**
 * Photograph fitting and morphing.
 *
 * The fit is a similarity transform (rotation, uniform scale, translation) from
 * radiograph pixels to photograph pixels: exact for two anchors, least squares
 * for three or more. Nothing is sheared, because a lateral photograph and a
 * lateral cephalogram of the same head differ by pose and magnification, not by
 * anisotropic distortion.
 *
 * The morph then carries the *predicted soft-tissue displacement* through that
 * transform and warps the photograph with a triangulated mesh, so the morph is
 * driven by the same simulation as the profile prediction rather than by a
 * separate hand-drawn field.
 */
import type { Pt } from './landmarks';

export interface Sim { a: number; b: number; tx: number; ty: number }
export interface AnchorPair { key: string; ceph: Pt; photo: Pt }

/** photo = [[a,-b],[b,a]] · ceph + t. scale = hypot(a,b), angle = atan2(b,a). */
export function solveSimilarity(pairs: AnchorPair[]): Sim | null {
  const n = pairs.length;
  if (n < 2) return null;
  const mc = pairs.reduce((s, p) => ({ x: s.x + p.ceph.x / n, y: s.y + p.ceph.y / n }), { x: 0, y: 0 });
  const mp = pairs.reduce((s, p) => ({ x: s.x + p.photo.x / n, y: s.y + p.photo.y / n }), { x: 0, y: 0 });
  let sxx = 0, sxy = 0, den = 0;
  for (const p of pairs) {
    const cx = p.ceph.x - mc.x, cy = p.ceph.y - mc.y;
    const px = p.photo.x - mp.x, py = p.photo.y - mp.y;
    sxx += cx * px + cy * py;
    sxy += cx * py - cy * px;
    den += cx * cx + cy * cy;
  }
  if (den < 1e-9) return null;
  const a = sxx / den, b = sxy / den;
  return { a, b, tx: mp.x - (a * mc.x - b * mc.y), ty: mp.y - (b * mc.x + a * mc.y) };
}

export const simScale = (s: Sim) => Math.hypot(s.a, s.b);
export const simAngleDeg = (s: Sim) => (Math.atan2(s.b, s.a) * 180) / Math.PI;

export function applySim(s: Sim, p: Pt): Pt {
  return { x: s.a * p.x - s.b * p.y + s.tx, y: s.b * p.x + s.a * p.y + s.ty };
}

export function invertSim(s: Sim): Sim | null {
  const d = s.a * s.a + s.b * s.b;
  if (d < 1e-12) return null;
  const a = s.a / d, b = -s.b / d;
  return { a, b, tx: -(a * s.tx - b * s.ty), ty: -(b * s.tx + a * s.ty) };
}

/** Root-mean-square anchor residual in photo pixels — the honest fit quality. */
export function fitResidual(s: Sim, pairs: AnchorPair[]): number {
  if (!pairs.length) return 0;
  let sum = 0;
  for (const p of pairs) {
    const q = applySim(s, p.ceph);
    sum += (q.x - p.photo.x) ** 2 + (q.y - p.photo.y) ** 2;
  }
  return Math.sqrt(sum / pairs.length);
}

/** Rotate/scale a radiograph-space displacement into photograph space. */
export function simVector(s: Sim, v: Pt): Pt {
  return { x: s.a * v.x - s.b * v.y, y: s.b * v.x + s.a * v.y };
}

export interface FieldAnchor { p: Pt; d: Pt }

/** Inverse-square distance blend of the anchor displacements, in the same space. */
export function fieldAt(p: Pt, anchors: FieldAnchor[], falloff = 1): Pt {
  let sx = 0, sy = 0, w = 0;
  for (const a of anchors) {
    const dx = a.p.x - p.x, dy = a.p.y - p.y;
    const wt = 1 / (dx * dx + dy * dy + 1e-6) ** falloff;
    sx += a.d.x * wt; sy += a.d.y * wt; w += wt;
  }
  if (!w) return { x: 0, y: 0 };
  return { x: sx / w, y: sy / w };
}

/**
 * Mesh-warp a photograph on a 2D canvas. Each source triangle is drawn under
 * the affine map that carries it to its displaced position, clipped to the
 * destination triangle, so the whole image moves continuously.
 */
export function warpImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  w: number,
  h: number,
  displace: (p: Pt) => Pt,
  grid = 26,
): void {
  ctx.clearRect(0, 0, w, h);
  const gx = Math.max(6, grid), gy = Math.max(6, grid);
  const cw = w / gx, ch = h / gy;
  const dst: Pt[][] = [];
  for (let j = 0; j <= gy; j++) {
    dst[j] = [];
    for (let i = 0; i <= gx; i++) {
      const p = { x: i * cw, y: j * ch };
      const d = displace(p);
      dst[j][i] = { x: p.x + d.x, y: p.y + d.y };
    }
  }
  const tri = (s: Pt[], t: Pt[]) => {
    const [s0, s1, s2] = s, [t0, t1, t2] = t;
    const den = (s1.x - s0.x) * (s2.y - s0.y) - (s2.x - s0.x) * (s1.y - s0.y);
    if (Math.abs(den) < 1e-9) return;
    const a = ((t1.x - t0.x) * (s2.y - s0.y) - (t2.x - t0.x) * (s1.y - s0.y)) / den;
    const b = ((t1.y - t0.y) * (s2.y - s0.y) - (t2.y - t0.y) * (s1.y - s0.y)) / den;
    const c = ((t2.x - t0.x) * (s1.x - s0.x) - (t1.x - t0.x) * (s2.x - s0.x)) / den;
    const d = ((t2.y - t0.y) * (s1.x - s0.x) - (t1.y - t0.y) * (s2.x - s0.x)) / den;
    const e = t0.x - a * s0.x - c * s0.y;
    const f = t0.y - b * s0.x - d * s0.y;
    ctx.save();
    ctx.beginPath();
    /* a hairline outset keeps seams from showing between adjacent triangles */
    const cx = (t0.x + t1.x + t2.x) / 3, cy = (t0.y + t1.y + t2.y) / 3;
    const out = (p: Pt) => ({ x: p.x + (p.x - cx) * 0.01, y: p.y + (p.y - cy) * 0.01 });
    const o0 = out(t0), o1 = out(t1), o2 = out(t2);
    ctx.moveTo(o0.x, o0.y); ctx.lineTo(o1.x, o1.y); ctx.lineTo(o2.x, o2.y); ctx.closePath();
    ctx.clip();
    ctx.transform(a, b, c, d, e, f);
    ctx.drawImage(img, 0, 0, w, h);
    ctx.restore();
  };
  for (let j = 0; j < gy; j++) {
    for (let i = 0; i < gx; i++) {
      const s00 = { x: i * cw, y: j * ch }, s10 = { x: (i + 1) * cw, y: j * ch };
      const s01 = { x: i * cw, y: (j + 1) * ch }, s11 = { x: (i + 1) * cw, y: (j + 1) * ch };
      tri([s00, s10, s11], [dst[j][i], dst[j][i + 1], dst[j + 1][i + 1]]);
      tri([s00, s11, s01], [dst[j][i], dst[j + 1][i + 1], dst[j + 1][i]]);
    }
  }
}
