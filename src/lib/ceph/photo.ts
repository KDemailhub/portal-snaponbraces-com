/**
 * Facial photograph superimposition, analysis and morphing.
 *
 * The photograph is never resampled while it is being placed: it sits over the
 * film under a similarity transform (rotation, uniform scale, translation), so
 * no anatomy is distorted during fitting. Photograph points are stored in
 * photograph-local pixels, so they follow the picture through any later nudge,
 * rotation or scaling and stay valid.
 *
 * The morph is driven by the *same* soft-tissue displacement that moves the VTO
 * silhouette — one simulation, two renderings — and is confined by an
 * anatomical mask to the tissue that the planned movement can physically
 * affect, so forehead, orbits, ear, neck and background stay pixel-identical.
 */
import type { Pt } from './landmarks';

export interface PhotoFit { tx: number; ty: number; s: number; rot: number }
export interface Local { u: number; v: number }

export interface PhotoState {
  assetId: string | null;
  fit: PhotoFit;
  /** anchor landmarks used for the fit, plotted in photograph-local pixels */
  fitLocal: Record<string, Local>;
  /** photograph-only and re-plotted points, in photograph-local pixels */
  lm: Record<string, Local>;
  accepted: boolean;
  rms: number | null;
  morph: boolean;
  morphAmt: number;
  sigma: number;
  mask: boolean;
  depth: number;
  opacity: number;
  show: boolean;
}

export const emptyPhoto = (): PhotoState => ({
  assetId: null,
  fit: { tx: 0, ty: 0, s: 1, rot: 0 },
  fitLocal: {},
  lm: {},
  accepted: false,
  rms: null,
  morph: true,
  morphAmt: 1,
  sigma: 0.14,
  mask: true,
  depth: 0.16,
  opacity: 0.62,
  show: true,
});

/**
 * Accept anything a previously-saved analysis may hold, including the first
 * (anchor-only) shape, without ever throwing. Old anchor lists are dropped
 * because they were stored in photograph pixels against a different transform
 * model — the fit is simply re-plotted, which takes two clicks.
 */
export function normalisePhoto(raw: unknown): PhotoState {
  const base = emptyPhoto();
  if (!raw || typeof raw !== 'object') return base;
  const r = raw as Record<string, unknown>;
  const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
  const fitRaw = (r.fit ?? {}) as Record<string, unknown>;
  const locals = (v: unknown): Record<string, Local> => {
    const out: Record<string, Local> = {};
    if (v && typeof v === 'object') {
      for (const [k, p] of Object.entries(v as Record<string, unknown>)) {
        const q = p as Record<string, unknown> | null;
        if (q && typeof q.u === 'number' && typeof q.v === 'number') out[k] = { u: q.u, v: q.v };
      }
    }
    return out;
  };
  return {
    assetId: typeof r.assetId === 'string' ? r.assetId : null,
    fit: {
      tx: num(fitRaw.tx, 0), ty: num(fitRaw.ty, 0),
      s: num(fitRaw.s, 1) || 1, rot: num(fitRaw.rot, 0),
    },
    fitLocal: locals(r.fitLocal),
    lm: locals(r.lm),
    accepted: r.accepted === true,
    rms: typeof r.rms === 'number' ? r.rms : null,
    morph: r.morph === undefined ? true : r.morph !== false,
    /* the first version stored a 0-100 percentage under `morph` */
    morphAmt: num(r.morphAmt, typeof r.morph === 'number' ? (r.morph as number) / 100 : 1),
    sigma: num(r.sigma, 0.14),
    mask: r.mask !== false,
    depth: num(r.depth, 0.16),
    opacity: num(r.opacity, 0.62),
    show: r.show !== false,
  };
}

/* ---------------------------------------------------------------- transforms */

/** photograph-local pixel → cephalogram pixel */
export function toCeph(f: PhotoFit, u: number, v: number): Pt {
  const c = Math.cos(f.rot), s = Math.sin(f.rot);
  return { x: f.tx + f.s * (c * u - s * v), y: f.ty + f.s * (s * u + c * v) };
}

/** cephalogram pixel → photograph-local pixel */
export function toLocal(f: PhotoFit, x: number, y: number): Local {
  const c = Math.cos(f.rot), s = Math.sin(f.rot);
  const dx = (x - f.tx) / f.s, dy = (y - f.ty) / f.s;
  return { u: c * dx + s * dy, v: -s * dx + c * dy };
}

/** Rotate/scale a cephalogram-space vector into photograph-local space. */
export function vecToLocal(f: PhotoFit, dx: number, dy: number): Local {
  const c = Math.cos(f.rot), s = Math.sin(f.rot);
  return { u: (c * dx + s * dy) / f.s, v: (-s * dx + c * dy) / f.s };
}

/** Initial placement: photograph height fitted to the film height, centred. */
export function initialFit(natW: number, natH: number, filmW: number, filmH: number): PhotoFit {
  const s = filmH / Math.max(1, natH);
  return { tx: (filmW - natW * s) / 2, ty: 0, s, rot: 0 };
}

/** The pin that rotation and scale act about: first anchor, else image centre. */
export function fitPin(p: PhotoState, natW: number, natH: number): Pt {
  const first = Object.values(p.fitLocal)[0];
  if (first) return toCeph(p.fit, first.u, first.v);
  return toCeph(p.fit, natW / 2, natH / 2);
}

/** Rotate/scale the transform about a fixed cephalogram point. */
export function fitAbout(f: PhotoFit, pin: Pt, nextRot: number, nextS: number): PhotoFit {
  const l = toLocal(f, pin.x, pin.y);
  const c = Math.cos(nextRot), s = Math.sin(nextRot);
  return {
    rot: nextRot, s: nextS,
    tx: pin.x - nextS * (c * l.u - s * l.v),
    ty: pin.y - nextS * (s * l.u + c * l.v),
  };
}

export interface FitPair { key: string; local: Local; ceph: Pt }

/**
 * Similarity transform local → ceph: exact for two anchors, least squares for
 * three or more. Returns the transform and the RMS residual in ceph pixels.
 */
export function solveFit(pairs: FitPair[]): { fit: PhotoFit; rms: number } | null {
  const n = pairs.length;
  if (n < 2) return null;
  const ml = pairs.reduce((a, p) => ({ u: a.u + p.local.u / n, v: a.v + p.local.v / n }), { u: 0, v: 0 });
  const mc = pairs.reduce((a, p) => ({ x: a.x + p.ceph.x / n, y: a.y + p.ceph.y / n }), { x: 0, y: 0 });
  let sxx = 0, sxy = 0, den = 0;
  for (const p of pairs) {
    const lu = p.local.u - ml.u, lv = p.local.v - ml.v;
    const cx = p.ceph.x - mc.x, cy = p.ceph.y - mc.y;
    sxx += lu * cx + lv * cy;
    sxy += lu * cy - lv * cx;
    den += lu * lu + lv * lv;
  }
  if (den < 1e-9) return null;
  const a = sxx / den, b = sxy / den;
  const s = Math.hypot(a, b);
  if (!(s > 1e-9)) return null;
  const fit: PhotoFit = {
    s, rot: Math.atan2(b, a),
    tx: mc.x - (a * ml.u - b * ml.v),
    ty: mc.y - (b * ml.u + a * ml.v),
  };
  let sum = 0;
  for (const p of pairs) {
    const q = toCeph(fit, p.local.u, p.local.v);
    sum += (q.x - p.ceph.x) ** 2 + (q.y - p.ceph.y) ** 2;
  }
  return { fit, rms: Math.sqrt(sum / n) };
}

/* ------------------------------------------------------------------- points */

/** Soft-tissue landmarks the tracing and the photograph have in common. */
export const PH_SHARED = ['G', 'Sto', 'Pn', 'Cm', 'Sn', 'UL', 'LL', 'Si', "Pog'", "Me'", 'C'];

/** Points that exist only on the photograph. */
export const PH_OWN: { k: string; n: string; d: string }[] = [
  { k: "N'", n: 'Soft nasion', d: 'Deepest point of the nasal root (soft-tissue nasion).' },
  { k: 'Tr', n: 'Trichion', d: 'Hairline in the midline. Upper limit of the facial thirds.' },
  { k: 'Ex', n: 'Exocanthion', d: 'Lateral corner of the palpebral fissure.' },
  { k: 'En', n: 'Endocanthion', d: 'Medial corner of the palpebral fissure.' },
  { k: "Or'", n: 'Soft orbitale', d: 'Lowest point of the infraorbital soft-tissue margin.' },
  { k: 'Al', n: 'Alare', d: 'Most lateral point on the nasal ala (nostril rim).' },
  { k: 'Ac', n: 'Alar crest', d: 'Junction of the alar base with the cheek.' },
  { k: 'Ch', n: 'Cheilion', d: 'Lateral commissure of the lips.' },
  { k: 'Zy', n: 'Soft zygion', d: 'Most prominent point of the cheek / zygomatic contour.' },
  { k: "Go'", n: 'Soft gonion', d: 'Most posterior-inferior point of the soft mandibular angle.' },
  { k: "Gn'", n: 'Soft gnathion', d: 'Lowest anterior point of the soft chin.' },
  { k: 'T', n: 'Tragion', d: 'Notch above the tragus of the ear.' },
  { k: 'Sa', n: 'Superaurale', d: 'Highest point of the free margin of the auricle.' },
  { k: 'Sba', n: 'Subaurale', d: 'Lowest point of the free margin of the ear lobe.' },
];

export const PH_OWN_BY: Record<string, { k: string; n: string; d: string }> =
  Object.fromEntries(PH_OWN.map((p) => [p.k, p]));

/* ----------------------------------------------------------------- analysis */

export interface PhNorm { k: string; n: string; u: '%' | '°' | 'mm'; lo: number; hi: number }

export const PH_NORMS: PhNorm[] = [
  { k: 'thirdU', n: 'Upper facial third (Tr–G)', u: '%', lo: 30, hi: 36 },
  { k: 'thirdM', n: 'Middle facial third (G–Sn)', u: '%', lo: 30, hi: 36 },
  { k: 'thirdL', n: 'Lower facial third (Sn–Me′)', u: '%', lo: 30, hi: 36 },
  { k: 'ulRatio', n: 'Upper lip / lower third', u: '%', lo: 30, hi: 36 },
  { k: 'llRatio', n: 'Lower lip–chin / lower third', u: '%', lo: 64, hi: 70 },
  { k: 'nasofacial', n: 'Nasofacial angle', u: '°', lo: 30, hi: 40 },
  { k: 'nasomental', n: 'Nasomental angle', u: '°', lo: 120, hi: 132 },
  { k: 'mentocervical', n: 'Mentocervical angle', u: '°', lo: 80, hi: 95 },
  { k: 'lipChinThroat', n: 'Lip–chin–throat angle', u: '°', lo: 85, hi: 105 },
  { k: 'nasolabialP', n: 'Nasolabial angle (photo)', u: '°', lo: 94, hi: 110 },
  { k: 'labiomentalP', n: 'Labiomental angle (photo)', u: '°', lo: 110, hi: 130 },
  { k: 'convexityP', n: 'Facial convexity G–Sn–Pog′', u: '°', lo: 8, hi: 16 },
  { k: 'facialTilt', n: 'Facial plane to true vertical', u: '°', lo: 1, hi: 9 },
  { k: 'goodeRatio', n: 'Nasal projection (Goode)', u: '%', lo: 55, hi: 60 },
  { k: 'nasalHeight', n: 'Nasal height N′–Sn', u: 'mm', lo: 45, hi: 60 },
  { k: 'canthalTilt', n: 'Canthal tilt (En–Ex)', u: '°', lo: 2, hi: 8 },
  { k: 'earLength', n: 'Ear length Sa–Sba', u: 'mm', lo: 55, hi: 66 },
  { k: 'earFace', n: 'Ear length / nasal height', u: '%', lo: 95, hi: 110 },
  { k: 'throatLen', n: 'Throat length Pog′–C', u: 'mm', lo: 35, hi: 50 },
  { k: 'lowerFaceMM', n: 'Lower face height Sn–Me′', u: 'mm', lo: 60, hi: 75 },
];

export const PH_NEEDS: Record<string, string[]> = {
  thirdU: ['Tr', 'G', 'Sn', "Me'"], thirdM: ['Tr', 'G', 'Sn', "Me'"], thirdL: ['Tr', 'G', 'Sn', "Me'"],
  ulRatio: ['Sn', 'Sto', "Me'"], llRatio: ['Sn', 'Sto', "Me'"],
  nasofacial: ['G', "Pog'", "N'", 'Pn'], nasomental: ["N'", 'Pn', "Pog'"],
  mentocervical: ["Me'", 'C', 'G', "Pog'"], lipChinThroat: ['Si', "Pog'", 'C'],
  nasolabialP: ['Cm', 'Sn', 'UL'], labiomentalP: ['LL', 'Si', "Pog'"], convexityP: ['G', 'Sn', "Pog'"],
  facialTilt: ['G', "Pog'"], goodeRatio: ["N'", 'Pn', 'Sn'], nasalHeight: ["N'", 'Sn'],
  canthalTilt: ['En', 'Ex'], earLength: ['Sa', 'Sba'], earFace: ['Sa', 'Sba', "N'", 'Sn'],
  throatLen: ["Pog'", 'C'], lowerFaceMM: ['Sn', "Me'"],
};

const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);

function ang3(a: Pt, b: Pt, c: Pt): number {
  const v1 = { x: a.x - b.x, y: a.y - b.y }, v2 = { x: c.x - b.x, y: c.y - b.y };
  const d = (v1.x * v2.x + v1.y * v2.y) / (Math.hypot(v1.x, v1.y) * Math.hypot(v2.x, v2.y));
  return (Math.acos(Math.max(-1, Math.min(1, d))) * 180) / Math.PI;
}

function angLines(a: Pt, b: Pt, c: Pt, d: Pt): number {
  const t1 = Math.atan2(b.y - a.y, b.x - a.x), t2 = Math.atan2(d.y - c.y, d.x - c.x);
  const dd = Math.abs(((t1 - t2) * 180) / Math.PI) % 180;
  return dd > 90 ? 180 - dd : dd;
}

/**
 * Photographic analysis. `P(k)` resolves a key to a cephalogram-space point —
 * a re-plotted photograph point when one exists, otherwise the shared tracing
 * landmark. Millimetre values need the film calibration and are otherwise null.
 */
export function phCompute(P: (k: string) => Pt | null, mmPerPx: number | null): Record<string, number> {
  const R: Record<string, number> = {};
  const mm = (px: number) => (mmPerPx === null ? null : px * mmPerPx);
  const Tr = P('Tr'), G = P('G'), Sn = P('Sn'), Me = P("Me'") || P("Gn'"), Sto = P('Sto'),
    Pog = P("Pog'"), Pn = P('Pn'), Nn = P("N'"), Cm = P('Cm'), UL = P('UL'), LL = P('LL'),
    Si = P('Si'), C = P('C'), En = P('En'), Ex = P('Ex'), Sa = P('Sa'), Sba = P('Sba');

  if (Tr && G && Sn && Me) {
    const a = dist(Tr, G), b = dist(G, Sn), c = dist(Sn, Me), t = a + b + c;
    if (t > 0) { R.thirdU = (a / t) * 100; R.thirdM = (b / t) * 100; R.thirdL = (c / t) * 100; }
  }
  if (Sn && Sto && Me) {
    const t = dist(Sn, Me);
    if (t > 0) { R.ulRatio = (dist(Sn, Sto) / t) * 100; R.llRatio = (dist(Sto, Me) / t) * 100; }
  }
  if (G && Pog && Nn && Pn) R.nasofacial = angLines(G, Pog, Nn, Pn);
  if (Nn && Pn && Pog) R.nasomental = ang3(Nn, Pn, Pog);
  if (Me && C && G && Pog) R.mentocervical = angLines(Me, C, G, Pog);
  if (Si && Pog && C) R.lipChinThroat = ang3(Si, Pog, C);
  if (Cm && Sn && UL) R.nasolabialP = ang3(Cm, Sn, UL);
  if (LL && Si && Pog) R.labiomentalP = ang3(LL, Si, Pog);
  if (G && Sn && Pog) R.convexityP = 180 - ang3(G, Sn, Pog);
  if (G && Pog) R.facialTilt = Math.abs((Math.atan2(Pog.x - G.x, Pog.y - G.y) * 180) / Math.PI);
  if (Nn && Pn && Sn) {
    const nasalH = dist(Nn, Sn), proj = dist(Sn, Pn);
    if (nasalH > 0) R.goodeRatio = (proj / nasalH) * 100;
    const h = mm(nasalH);
    if (h !== null) R.nasalHeight = h;
  }
  if (En && Ex) R.canthalTilt = Math.abs((Math.atan2(En.y - Ex.y, Math.abs(En.x - Ex.x)) * 180) / Math.PI);
  if (Sa && Sba) {
    const l = mm(dist(Sa, Sba));
    if (l !== null) R.earLength = l;
    if (Nn && Sn && dist(Nn, Sn) > 0) R.earFace = (dist(Sa, Sba) / dist(Nn, Sn)) * 100;
  }
  if (Pog && C) { const v = mm(dist(Pog, C)); if (v !== null) R.throatLen = v; }
  if (Sn && Me) { const v = mm(dist(Sn, Me)); if (v !== null) R.lowerFaceMM = v; }
  return R;
}

/* -------------------------------------------------------------------- morph */

export interface MorphPair { x: number; y: number; dx: number; dy: number }

export interface MorphOptions {
  fit: PhotoFit;
  natW: number; natH: number;
  /** vertical reference for every proportional distance, in cephalogram pixels */
  faceH: number;
  amount: number; sigma: number; mask: boolean; depth: number;
  grid?: number;
}

export interface MorphReport {
  maxNodeDisplacementPx: number;
  maxWarpPx: number;
  movingNodes: number;
  spanPx: number;
  masked: boolean;
}

const smooth = (t: number) => { const x = t < 0 ? 0 : t > 1 ? 1 : t; return x * x * (3 - 2 * x); };

function segDist(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const vx = bx - ax, vy = by - ay, L2 = vx * vx + vy * vy;
  let t = L2 > 0 ? ((px - ax) * vx + (py - ay) * vy) / L2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return Math.hypot(px - (ax + t * vx), py - (ay + t * vy));
}

/** Draw one source triangle under the affine map that carries it to its target. */
function tri(ctx: CanvasRenderingContext2D, img: CanvasImageSource, w: number, h: number, s: Pt[], t: Pt[]) {
  const [s0, s1, s2] = s, [t0, t1, t2] = t;
  const den = (s1.x - s0.x) * (s2.y - s0.y) - (s2.x - s0.x) * (s1.y - s0.y);
  if (Math.abs(den) < 1e-9) return;
  const a = ((t1.x - t0.x) * (s2.y - s0.y) - (t2.x - t0.x) * (s1.y - s0.y)) / den;
  const b = ((t1.y - t0.y) * (s2.y - s0.y) - (t2.y - t0.y) * (s1.y - s0.y)) / den;
  const c = ((t2.x - t0.x) * (s1.x - s0.x) - (t1.x - t0.x) * (s2.x - s0.x)) / den;
  const d = ((t2.y - t0.y) * (s1.x - s0.x) - (t1.y - t0.y) * (s2.x - s0.x)) / den;
  ctx.save();
  ctx.beginPath();
  /* a hairline outset keeps seams from showing between adjacent triangles */
  const cx = (t0.x + t1.x + t2.x) / 3, cy = (t0.y + t1.y + t2.y) / 3;
  const out = (p: Pt) => ({ x: p.x + (p.x - cx) * 0.01, y: p.y + (p.y - cy) * 0.01 });
  const o0 = out(t0), o1 = out(t1), o2 = out(t2);
  ctx.moveTo(o0.x, o0.y); ctx.lineTo(o1.x, o1.y); ctx.lineTo(o2.x, o2.y); ctx.closePath();
  ctx.clip();
  ctx.transform(a, b, c, d, t0.x - a * s0.x - c * s0.y, t0.y - b * s0.x - d * s0.y);
  ctx.drawImage(img, 0, 0, w, h);
  ctx.restore();
}

/**
 * Warp the photograph by the soft-tissue displacement field, confined by the
 * anatomical mask, and return the report. Distances are measured in
 * cephalogram pixels; the resulting displacement is carried back into
 * photograph-local pixels before the mesh is drawn.
 */
export function morphPhoto(
  ctx: CanvasRenderingContext2D,
  img: CanvasImageSource,
  pairs: MorphPair[],
  o: MorphOptions,
): MorphReport {
  const { natW: W, natH: H, fit } = o;
  const cols = o.grid ?? 48, rows = o.grid ?? 48;
  const movers = pairs.filter((p) => Math.hypot(p.dx, p.dy) > 0.15);
  let yTop = Infinity, yBot = -Infinity;
  for (const p of movers) { if (p.y < yTop) yTop = p.y; if (p.y > yBot) yBot = p.y; }

  const faceH = Math.max(1, o.faceH);
  const sigma = Math.max(8, o.sigma * faceH);
  const two = 2 * sigma * sigma;
  const fadeUp = Math.max(sigma, 0.09 * faceH);   /* nose / mid-face transition */
  const fadeDn = Math.max(sigma, 0.13 * faceH);   /* chin → submental / neck    */
  const core = 0.03 * faceH;                      /* full-strength tissue band  */
  const band = Math.max(core * 1.5, o.depth * faceH);
  const useMask = o.mask && movers.length > 0;

  const src: Pt[] = [], dst: Pt[] = [];
  let maxWarp = 0;
  for (let r = 0; r <= rows; r++) {
    for (let q = 0; q <= cols; q++) {
      const u = (q * W) / cols, v = (r * H) / rows;
      const p = toCeph(fit, u, v);
      let wsum = 0, dxs = 0, dys = 0, wmax = 0;
      for (const P of pairs) {
        const d2 = (p.x - P.x) ** 2 + (p.y - P.y) ** 2;
        const w = Math.exp(-d2 / two);
        if (w < 1e-4) continue;
        wsum += w; dxs += w * P.dx; dys += w * P.dy;
        if (w > wmax) wmax = w;
      }
      let Dx = 0, Dy = 0;
      if (wsum > 0) { Dx = (dxs / wsum) * wmax * o.amount; Dy = (dys / wsum) * wmax * o.amount; }
      if (useMask && (Dx || Dy)) {
        /* vertical gate — nothing above the highest or below the lowest moving
           soft-tissue node, beyond a smooth physiological transition */
        let mv = 1;
        if (p.y < yTop) mv = smooth(1 - (yTop - p.y) / fadeUp);
        else if (p.y > yBot) mv = smooth(1 - (p.y - yBot) / fadeDn);
        /* depth gate — distance from the soft-tissue profile envelope */
        let dmin = Infinity;
        for (let i = 0; i < pairs.length - 1; i++) {
          const d = segDist(p.x, p.y, pairs[i].x, pairs[i].y, pairs[i + 1].x, pairs[i + 1].y);
          if (d < dmin) dmin = d;
          if (dmin <= core) break;
        }
        const md = dmin <= core ? 1 : smooth(1 - (dmin - core) / band);
        /* edge gate — never drag the frame of the photograph itself */
        const eu = Math.min(u, W - u) / (0.04 * W), ev = Math.min(v, H - v) / (0.04 * H);
        const m = mv * md * smooth(Math.min(eu, ev));
        Dx *= m; Dy *= m;
      }
      const mag = Math.hypot(Dx, Dy);
      if (mag > maxWarp) maxWarp = mag;
      const l = vecToLocal(fit, Dx, Dy);
      src.push({ x: u, y: v });
      dst.push({ x: u + l.u, y: v + l.v });
    }
  }

  ctx.clearRect(0, 0, W, H);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  const idx = (r: number, q: number) => r * (cols + 1) + q;
  for (let r = 0; r < rows; r++) {
    for (let q = 0; q < cols; q++) {
      const a = idx(r, q), b = idx(r, q + 1), d = idx(r + 1, q + 1), e = idx(r + 1, q);
      tri(ctx, img, W, H, [src[a], src[b], src[d]], [dst[a], dst[b], dst[d]]);
      tri(ctx, img, W, H, [src[a], src[d], src[e]], [dst[a], dst[d], dst[e]]);
    }
  }

  return {
    maxNodeDisplacementPx: pairs.reduce((m, p) => Math.max(m, Math.hypot(p.dx, p.dy)), 0),
    maxWarpPx: maxWarp,
    movingNodes: movers.length,
    spanPx: movers.length ? yBot - yTop : 0,
    masked: useMask,
  };
}
