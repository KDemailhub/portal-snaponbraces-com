/**
 * Target-driven solver — ported from the inKD ceph master suite (v32).
 *
 * Levenberg–Marquardt on a numerical Jacobian. The problem is small (a handful
 * of free movements against a handful of objectives), so a dense normal-equation
 * solve is fast enough and needs no dependency. Travel is bounded per role so a
 * solution can never be surgically absurd, and the report says when a movement
 * stopped at a limit.
 *
 * Pure: it returns the movement set. Committing it to the analysis is the
 * caller's job.
 */
import { NORM_SECTIONS, resolveRow, type CustomNorms } from './norms';
import { forward, type ForwardInput } from './forward';
import type { RegionRole } from './vto';

export type MoveField = 'dx' | 'dy' | 'rot';

export const SOLVE_BOUNDS: Record<RegionRole, Record<MoveField, [number, number]>> = {
  maxilla: { dx: [-6, 10], dy: [-8, 5], rot: [-6, 6] },
  mandible: { dx: [-12, 12], dy: [-6, 6], rot: [-8, 8] },
  chin: { dx: [-10, 12], dy: [-8, 8], rot: [-6, 6] },
  u1: { dx: [-6, 5], dy: [-3, 3], rot: [-18, 18] },
  l1: { dx: [-5, 5], dy: [-3, 3], rot: [-18, 18] },
  u6: { dx: [-5, 4], dy: [-3, 3], rot: [-10, 10] },
  l6: { dx: [-5, 4], dy: [-3, 3], rot: [-10, 10] },
  custom: { dx: [-12, 12], dy: [-10, 10], rot: [-15, 15] },
};

export function solveBound(role: RegionRole, f: MoveField): [number, number] {
  const b = SOLVE_BOUNDS[role] || SOLVE_BOUNDS.custom;
  return b[f] || [-12, 12];
}

const ROW_BY_KEY = (() => {
  const m: Record<string, (typeof NORM_SECTIONS)[number]['rows'][number]> = {};
  NORM_SECTIONS.forEach((s) => s.rows.forEach((r) => { m[r.key] = r; }));
  return m;
})();

export function normRowFor(key: string) { return ROW_BY_KEY[key] || null; }

/** scale each objective so a degree and a millimetre carry comparable weight */
function targetScale(key: string, packKey: string | null | undefined, custom?: CustomNorms): number {
  const raw = ROW_BY_KEY[key];
  if (!raw) return 1;
  const row = resolveRow(raw, packKey, custom);
  if (row.hi > row.lo) return Math.max(0.5, (row.hi - row.lo) / 2);
  return 1;
}

export interface SolveVar { uid: number; f: MoveField }
export interface SolveTarget { key: string; value: number; weight?: number }

export interface SolveSpec {
  vars: SolveVar[];
  targets: SolveTarget[];
  packKey?: string | null;
  custom?: CustomNorms;
}

export interface SolveRow {
  key: string; name: string; unit: string; digits: number;
  want: number; got: number; miss: number;
}

export interface SolveResult {
  ok: boolean;
  why?: string;
  rows?: SolveRow[];
  atLimit?: { name: string; f: MoveField; val: number; b: [number, number] }[];
  moves?: { uid: number; name: string; f: MoveField; val: number }[];
  iterations?: number;
}

/** dense Gaussian elimination with partial pivoting */
function solveLin(A: number[][], b: number[]): number[] | null {
  const n = b.length;
  const M = A.map((row, i) => row.slice().concat([b[i]]));
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
    if (Math.abs(M[piv][c]) < 1e-12) return null;
    const t = M[c]; M[c] = M[piv]; M[piv] = t;
    for (let r = c + 1; r < n; r++) {
      const f = M[r][c] / M[c][c];
      if (!f) continue;
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  const x = new Array(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let s = M[i][n];
    for (let j = i + 1; j < n; j++) s -= M[i][j] * x[j];
    x[i] = s / M[i][i];
  }
  return x.every((v) => Number.isFinite(v)) ? x : null;
}

export function solveTargets(input: ForwardInput, spec: SolveSpec): SolveResult {
  const regions = input.vto.regions;
  const vars = (spec.vars || []).filter((v) => {
    const r = regions.find((x) => x.uid === v.uid);
    return !!r && !r.locked;
  });
  const tg = (spec.targets || []).filter((t) => t.key && t.value !== null && t.value !== undefined && !Number.isNaN(+t.value));
  if (!vars.length) return { ok: false, why: 'No movement was left free for the solver to use.' };
  if (!tg.length) return { ok: false, why: 'No objective was set.' };
  if (input.mmPerPx === null) return { ok: false, why: 'The film is not calibrated, so millimetre movements have no meaning yet.' };

  const keys = tg.map((t) => t.key);
  const scale = keys.map((k) => targetScale(k, spec.packKey, spec.custom));
  const want = tg.map((t) => +t.value);
  const wt = tg.map((t) => (t.weight === undefined ? 1 : +t.weight));

  const reg = vars.map((v) => regions.find((x) => x.uid === v.uid)!);
  const lo = vars.map((v, i) => solveBound(reg[i].type, v.f)[0]);
  const hi = vars.map((v, i) => solveBound(reg[i].type, v.f)[1]);
  const start = vars.map((v, i) => reg[i][v.f] as number);
  let x = start.slice();
  const n = vars.length, m = tg.length;

  const probe = (v: number[]) => {
    const moved = regions.map((r) => {
      const patch: Record<string, number> = {};
      vars.forEach((vr, i) => { if (vr.uid === r.uid) patch[vr.f] = v[i]; });
      return Object.keys(patch).length ? { ...r, ...patch } : r;
    });
    const res = forward({ ...input, vto: { ...input.vto, regions: moved } });
    return keys.map((k) => {
      const val = res.metrics[k];
      return val === null || val === undefined || Number.isNaN(val as number) ? NaN : (val as number);
    });
  };

  const resid = (v: number[]) => {
    const got = probe(v);
    const r: number[] = []; let bad = false;
    for (let i = 0; i < m; i++) {
      if (Number.isNaN(got[i])) { bad = true; r.push(0); continue; }
      r.push((wt[i] * (got[i] - want[i])) / scale[i]);
    }
    return { r, got, bad, cost: r.reduce((s, q) => s + q * q, 0) };
  };

  let cur = resid(x);
  if (cur.bad) return { ok: false, why: 'One of the objectives cannot be computed from the landmarks that are placed.' };
  let best = { x: x.slice(), cost: cur.cost, got: cur.got };
  let lambda = 1e-3;
  let iterations = 0;

  for (let it = 0; it < 60; it++) {
    iterations = it + 1;
    /* central-difference Jacobian; the step is small against clinical travel but
       large against numerical noise in the outline interpolation */
    const J: number[][] = [];
    for (let j = 0; j < n; j++) {
      const h = vars[j].f === 'rot' ? 0.25 : 0.15;
      const xp = x.slice(), xm = x.slice();
      xp[j] = Math.min(hi[j], x[j] + h);
      xm[j] = Math.max(lo[j], x[j] - h);
      const dh = xp[j] - xm[j];
      if (Math.abs(dh) < 1e-9) { J.push(new Array(m).fill(0)); continue; }
      const rp = resid(xp).r, rm = resid(xm).r;
      const col: number[] = [];
      for (let i = 0; i < m; i++) col.push((rp[i] - rm[i]) / dh);
      J.push(col);
    }
    /* normal equations (JᵀJ + λI) δ = −Jᵀr */
    const A: number[][] = [], g: number[] = [];
    for (let a = 0; a < n; a++) {
      A.push(new Array(n).fill(0));
      let ga = 0;
      for (let i = 0; i < m; i++) ga += J[a][i] * cur.r[i];
      g.push(-ga);
    }
    for (let a = 0; a < n; a++) {
      for (let b = 0; b < n; b++) {
        let s = 0;
        for (let i = 0; i < m; i++) s += J[a][i] * J[b][i];
        A[a][b] = s + (a === b ? lambda * (1 + s) : 0);
      }
    }
    const d = solveLin(A, g);
    if (!d) break;
    const nx = x.slice();
    for (let q = 0; q < n; q++) nx[q] = Math.max(lo[q], Math.min(hi[q], x[q] + d[q]));
    const nc = resid(nx);
    if (nc.bad) break;
    if (nc.cost < cur.cost) {
      x = nx; cur = nc; lambda = Math.max(1e-9, lambda * 0.4);
      if (cur.cost < best.cost) best = { x: x.slice(), cost: cur.cost, got: cur.got };
      if (cur.cost < 1e-8) break;
    } else {
      lambda *= 6;
      if (lambda > 1e7) break;
    }
  }

  const solution = vars.map((v, i) => ({
    uid: v.uid, f: v.f, name: reg[i].name,
    val: Math.round(best.x[i] * 10) / 10,
  }));
  const finalGot = probe(solution.map((s) => s.val));
  const rows: SolveRow[] = tg.map((t, i) => {
    const row = ROW_BY_KEY[t.key];
    const got = Number.isNaN(finalGot[i]) ? best.got[i] : finalGot[i];
    return {
      key: t.key, name: row?.name || t.key, unit: row?.unit || '°',
      digits: row?.digits === undefined ? 1 : row.digits,
      want: want[i], got, miss: got - want[i],
    };
  });
  const atLimit = solution.map((s, i) => {
    const b = solveBound(reg[i].type, s.f);
    const hit = Math.abs(s.val - b[0]) < 0.06 || Math.abs(s.val - b[1]) < 0.06;
    return hit ? { name: s.name, f: s.f, val: s.val, b } : null;
  }).filter(Boolean) as SolveResult['atLimit'];

  return { ok: true, rows, atLimit, moves: solution, iterations };
}
