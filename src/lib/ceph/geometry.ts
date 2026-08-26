/**
 * Orientation-aware cephalometric geometry — ported from the inKD ceph suite.
 * Every helper is pure; signs are anatomical (anterior / superior), never raw
 * screen X/Y, so a left- or right-facing film reads the same.
 */
import type { Pt, Points } from './landmarks';

export const sub = (a: Pt, b: Pt): Pt => ({ x: a.x - b.x, y: a.y - b.y });
export const len = (v: Pt) => Math.hypot(v.x, v.y);
export const dot = (a: Pt, b: Pt) => a.x * b.x + a.y * b.y;
export const dist = (a: Pt, b: Pt) => Math.hypot(b.x - a.x, b.y - a.y);
export const norm = (v: Pt): Pt | null => {
  const m = len(v);
  return m ? { x: v.x / m, y: v.y / m } : null;
};

/** angle between two direction vectors, 0-180 */
export function angV(v1: Pt, v2: Pt): number | null {
  const a = norm(v1); const b = norm(v2);
  if (!a || !b) return null;
  return (Math.acos(Math.max(-1, Math.min(1, dot(a, b)))) * 180) / Math.PI;
}

/** unsigned angle at vertex B of A-B-C */
export function ang3(A?: Pt | null, B?: Pt | null, C?: Pt | null): number | null {
  if (!A || !B || !C) return null;
  return angV(sub(A, B), sub(C, B));
}

/** acute (<=90) angle between line AB and line CD */
export function angAcute(A?: Pt | null, B?: Pt | null, C?: Pt | null, D?: Pt | null): number | null {
  if (!A || !B || !C || !D) return null;
  const a = angV(sub(B, A), sub(D, C));
  return a === null ? null : a > 90 ? 180 - a : a;
}

/**
 * Facing direction of the film: +1 when the face points right, -1 when left.
 * Voted across several anteroposterior pairs so one mis-clicked point cannot
 * flip every signed value.
 */
export function facing(pts: Points): 1 | -1 {
  let v = 0;
  const pairs: [string, string][] = [['S', 'N'], ['Po', 'Or'], ['PNS', 'ANS'], ['Go', 'Me'], ['Ar', 'Pog']];
  for (const [p, a] of pairs) {
    if (pts[p] && pts[a]) v += Math.sign(pts[a].x - pts[p].x);
  }
  if (!v && pts['S'] && pts['N']) v = Math.sign(pts['N'].x - pts['S'].x);
  return v >= 0 ? 1 : -1;
}

/** unit normal of AB flipped to point anteriorly */
export function anteriorNormal(pts: Points, A: Pt, B: Pt): Pt | null {
  const u = norm(sub(B, A));
  if (!u) return null;
  let n: Pt = { x: -u.y, y: u.x };
  if (n.x * facing(pts) < 0) n = { x: -n.x, y: -n.y };
  return n;
}

/** unit normal of AB flipped to point superiorly (screen y grows downward) */
export function superiorNormal(A: Pt, B: Pt): Pt | null {
  const u = norm(sub(B, A));
  if (!u) return null;
  let n: Pt = { x: -u.y, y: u.x };
  if (n.y > 0) n = { x: -n.x, y: -n.y };
  return n;
}

/** direction along AB oriented anteriorly */
export function anteriorDir(pts: Points, A: Pt, B: Pt): Pt | null {
  let u = norm(sub(B, A));
  if (!u) return null;
  if (u.x * facing(pts) < 0) u = { x: -u.x, y: -u.y };
  return u;
}

export function projOnLine(P: Pt, A: Pt, B: Pt): Pt | null {
  const d = sub(B, A); const den = dot(d, d);
  if (!den) return null;
  const t = dot(sub(P, A), d) / den;
  return { x: A.x + t * d.x, y: A.y + t * d.y };
}
