/**
 * Cephalometric measurement engine — ported subset of the inKD ceph suite
 * (skeletal sagittal, skeletal vertical/growth, dental, soft tissue).
 *
 * Pure function of landmarks + calibration. Millimetre-based parameters stay
 * null until the film is calibrated rather than quietly reporting pixels.
 */
import type { Points, Pt } from './landmarks';
import {
  ang3, angAcute, angV, anteriorDir, anteriorNormal, dist, dot, norm,
  projOnLine, sub, superiorNormal,
} from './geometry';

export type Measurements = Record<string, number | null> & {
  _facing?: number;
  _calibrated?: boolean;
};

export interface Calibration {
  /** mm per image pixel; null = uncalibrated */
  mmPerPx: number | null;
  /** the known real distance the user typed, in mm */
  knownMm?: number | null;
}

export function calibrationFrom(pts: Points, knownMm: number | null | undefined): number | null {
  if (!knownMm || knownMm <= 0) return null;
  const a = pts['Cal1']; const b = pts['Cal2'];
  if (!a || !b) return null;
  const px = dist(a, b);
  if (!px) return null;
  return knownMm / px;
}

export function computeAll(pts: Points, mmPerPx: number | null): Measurements {
  const P = (k: string): Pt | null => pts[k] || null;
  const has = (...ks: string[]) => ks.every((k) => !!pts[k]);
  const R: Measurements = {};
  const mm = mmPerPx;
  R._calibrated = mm !== null;

  const signedPerpMM = (Pt0: Pt | null, A: Pt | null, B: Pt | null): number | null => {
    if (!Pt0 || !A || !B || mm === null) return null;
    const n = anteriorNormal(pts, A, B);
    if (!n) return null;
    return dot(n, sub(Pt0, A)) * mm;
  };

  /* ---------- Skeletal sagittal ---------- */
  R.SNA = ang3(P('S'), P('N'), P('A'));
  R.SNB = ang3(P('S'), P('N'), P('B'));
  if (R.SNA !== null && R.SNB !== null && has('N', 'A', 'B')) {
    const nrm = anteriorNormal(pts, P('N')!, P('B')!);
    const mag = ang3(P('A'), P('N'), P('B'));
    const s = nrm && dot(nrm, sub(P('A')!, P('N')!)) >= 0 ? 1 : -1;
    R.ANB = mag === null ? null : mag * s;
  } else R.ANB = null;
  R.SNPog = ang3(P('S'), P('N'), P('Pog'));

  if (has('A', 'B', 'OcA', 'OcP') && mm !== null) {
    const u = anteriorDir(pts, P('OcA')!, P('OcP')!);
    const AO = projOnLine(P('A')!, P('OcA')!, P('OcP')!);
    const BO = projOnLine(P('B')!, P('OcA')!, P('OcP')!);
    R.Wits = u && AO && BO ? dot(u, sub(AO, BO)) * mm : null;
  } else R.Wits = null;

  if (has('N', 'Po', 'Or', 'A')) {
    const fh = norm(sub(P('Or')!, P('Po')!));
    if (fh) {
      const perpEnd = { x: P('N')!.x - fh.y, y: P('N')!.y + fh.x };
      R.AtoNperp = signedPerpMM(P('A'), P('N'), perpEnd);
      R.PogToNperp = has('Pog') ? signedPerpMM(P('Pog'), P('N'), perpEnd) : null;
    } else { R.AtoNperp = null; R.PogToNperp = null; }
  } else { R.AtoNperp = null; R.PogToNperp = null; }

  R.FacialAngle = has('Po', 'Or', 'N', 'Pog')
    ? angV(sub(P('Po')!, P('Or')!), sub(P('Pog')!, P('N')!)) : null;

  if (has('N', 'A', 'Pog')) {
    const raw = ang3(P('N'), P('A'), P('Pog'));
    const side = anteriorNormal(pts, P('N')!, P('Pog')!);
    const s = side && dot(side, sub(P('A')!, P('N')!)) >= 0 ? 1 : -1;
    R.Convexity = raw === null ? null : (180 - raw) * s;
  } else R.Convexity = null;

  if (has('N', 'Pog', 'A', 'B')) {
    const mag = angAcute(P('N'), P('Pog'), P('A'), P('B'));
    const nrm = anteriorNormal(pts, P('N')!, P('Pog')!);
    const s = nrm && dot(nrm, sub(P('B')!, P('N')!)) >= 0 ? 1 : -1;
    R.ABPlane = mag === null ? null : mag * s;
  } else R.ABPlane = null;

  R.NSBa = has('N', 'S', 'Ba') ? ang3(P('N'), P('S'), P('Ba')) : null;
  R.CoA = has('Co', 'A') && mm !== null ? dist(P('Co')!, P('A')!) * mm : null;
  R.CoGn = has('Co', 'Gn') && mm !== null ? dist(P('Co')!, P('Gn')!) * mm : null;
  R.MaxMandDiff = R.CoA !== null && R.CoGn !== null ? R.CoGn - R.CoA : null;

  /* ---------- Skeletal vertical / growth ---------- */
  R.SNGoGn = has('S', 'N', 'Go', 'Gn') ? angAcute(P('S'), P('N'), P('Go'), P('Gn')) : null;
  R.SNGoMe = has('S', 'N', 'Go', 'Me') ? angAcute(P('S'), P('N'), P('Go'), P('Me')) : null;
  R.FMA = has('Po', 'Or', 'Go', 'Me') ? angAcute(P('Po'), P('Or'), P('Go'), P('Me')) : null;
  R.MLNL = has('ANS', 'PNS', 'Go', 'Me') ? angAcute(P('ANS'), P('PNS'), P('Go'), P('Me')) : null;
  R.PPFH = has('Po', 'Or', 'ANS', 'PNS') ? angAcute(P('Po'), P('Or'), P('ANS'), P('PNS')) : null;
  R.OPSN = has('S', 'N', 'OcA', 'OcP') ? angAcute(P('S'), P('N'), P('OcA'), P('OcP')) : null;
  R.OPFH = has('Po', 'Or', 'OcA', 'OcP') ? angAcute(P('Po'), P('Or'), P('OcA'), P('OcP')) : null;
  R.YAxis = has('Po', 'Or', 'S', 'Gn') ? angAcute(P('Po'), P('Or'), P('S'), P('Gn')) : null;
  R.SNGn = has('S', 'N', 'Gn') ? ang3(P('N'), P('S'), P('Gn')) : null;
  R.NSAr = ang3(P('N'), P('S'), P('Ar'));
  R.SArGo = ang3(P('S'), P('Ar'), P('Go'));
  R.ArGoMe = ang3(P('Ar'), P('Go'), P('Me'));
  R.BjorkSum = R.NSAr !== null && R.SArGo !== null && R.ArGoMe !== null
    ? R.NSAr + R.SArGo + R.ArGoMe : null;
  R.NGoAr = ang3(P('N'), P('Go'), P('Ar'));
  R.NGoMe = ang3(P('N'), P('Go'), P('Me'));

  if (has('N', 'ANS', 'Me')) {
    const uafh = dist(P('N')!, P('ANS')!);
    const lafh = dist(P('ANS')!, P('Me')!);
    const tafh = dist(P('N')!, P('Me')!);
    R.UAFHpct = tafh ? (uafh / tafh) * 100 : null;
    R.LAFHpct = tafh ? (lafh / tafh) * 100 : null;
    R.TAFHmm = mm !== null ? tafh * mm : null;
  } else { R.UAFHpct = null; R.LAFHpct = null; R.TAFHmm = null; }

  if (has('S', 'Go', 'N', 'Me')) {
    const pfh = dist(P('S')!, P('Go')!);
    const afh = dist(P('N')!, P('Me')!);
    R.Jarabak = afh ? (pfh / afh) * 100 : null;
  } else R.Jarabak = null;

  /* ---------- Dental ---------- */
  R.U1SN = has('S', 'N', 'U1a', 'U1i') ? angV(sub(P('S')!, P('N')!), sub(P('U1i')!, P('U1a')!)) : null;
  R.U1PP = has('ANS', 'PNS', 'U1a', 'U1i') ? angV(sub(P('PNS')!, P('ANS')!), sub(P('U1i')!, P('U1a')!)) : null;
  R.IMPA = has('Go', 'Me', 'L1a', 'L1i') ? angV(sub(P('Me')!, P('Go')!), sub(P('L1i')!, P('L1a')!)) : null;
  R.FMIA = R.FMA !== null && R.IMPA !== null ? 180 - R.FMA - R.IMPA : null;
  R.Interincisal = has('U1a', 'U1i', 'L1a', 'L1i')
    ? angV(sub(P('U1a')!, P('U1i')!), sub(P('L1a')!, P('L1i')!)) : null;
  R.U1NAang = has('N', 'A', 'U1a', 'U1i') ? angAcute(P('N'), P('A'), P('U1a'), P('U1i')) : null;
  R.U1NAmm = signedPerpMM(P('U1i'), P('N'), P('A'));
  R.L1NBang = has('N', 'B', 'L1a', 'L1i') ? angAcute(P('N'), P('B'), P('L1a'), P('L1i')) : null;
  R.L1NBmm = signedPerpMM(P('L1i'), P('N'), P('B'));
  R.PogNBmm = signedPerpMM(P('Pog'), P('N'), P('B'));

  (() => {
    let A: Pt | null = null; let B: Pt | null = null;
    if (has('OcA', 'OcP')) { A = P('OcA'); B = P('OcP'); }
    else if (has('Po', 'Or')) { A = P('Po'); B = P('Or'); }
    if (!A || !B || !has('U1i', 'L1i') || mm === null) { R.Overjet = null; R.Overbite = null; return; }
    const u = anteriorDir(pts, A, B); const n = superiorNormal(A, B);
    R.Overjet = u ? dot(u, sub(P('U1i')!, P('L1i')!)) * mm : null;
    R.Overbite = n ? dot(n, sub(P('L1i')!, P('U1i')!)) * mm : null;
  })();

  /* ---------- Soft tissue ---------- */
  R.Nasolabial = ang3(P('Cm'), P('Sn'), P('UL'));
  R.ULE = has('UL', 'Pn', "Pog'") ? signedPerpMM(P('UL'), P('Pn'), P("Pog'")) : null;
  R.LLE = has('LL', 'Pn', "Pog'") ? signedPerpMM(P('LL'), P('Pn'), P("Pog'")) : null;
  const softConv = ang3(P('G'), P('Sn'), P("Pog'"));
  R.SoftConvexity = softConv === null ? null : 180 - softConv;
  const totConv = ang3(P('G'), P('Pn'), P("Pog'"));
  R.TotalConvexity = totConv === null ? null : 180 - totConv;
  R.Labiomental = ang3(P('LL'), P('Si'), P("Pog'"));
  if (has('Po', 'Or', "Pog'") && (has('UL') || has('LL'))) {
    let lip = P('UL') || P('LL');
    if (has('UL', 'LL')) {
      const ref = anteriorDir(pts, P('Po')!, P('Or')!);
      lip = ref && dot(ref, sub(P('UL')!, P('LL')!)) >= 0 ? P('UL') : P('LL');
    }
    R.ZAngle = angAcute(P('Po'), P('Or'), P("Pog'"), lip);
  } else R.ZAngle = null;

  /* ---------- Holdaway lip thickness, Schwarz field, Arnett TVL ----------
     All millimetre-based, so all stay null until the film is calibrated
     rather than quietly reporting pixels. */

  /** anterior component of (to − from) in mm, measured along Frankfort */
  const antMM = (from: Pt | null, to: Pt | null): number | null => {
    if (!from || !to || mm === null) return null;
    const u = has('Po', 'Or') ? anteriorDir(pts, P('Po')!, P('Or')!) : null;
    if (!u) return null;
    return dot(u, sub(to, from)) * mm;
  };

  /** signed mm of a point from the Frankfort-perpendicular through `through` */
  const distFromVert = (Pt0: Pt | null, through: Pt | null): number | null => {
    if (!Pt0 || !through || !has('Po', 'Or')) return null;
    const n = superiorNormal(P('Po')!, P('Or')!);
    if (!n) return null;
    return signedPerpMM(Pt0, through, { x: through.x + n.x * 200, y: through.y + n.y * 200 });
  };

  const ok = (v: number | null | undefined): v is number =>
    v !== null && v !== undefined && !Number.isNaN(v);

  R.ULbasic = has('Aalv', "A'") ? antMM(P('Aalv'), P("A'")) : null;
  R.ULverm = has('U1L', 'UL') ? antMM(P('U1L'), P('UL')) : null;
  R.ULstrain = ok(R.ULbasic) && ok(R.ULverm) ? R.ULbasic - R.ULverm : null;

  // Schwarz: the jaw profile field is the band between the Frankfort
  // perpendiculars through soft-tissue nasion and orbitale. Bands use one
  // third of the field width (Kunz et al.).
  R.SchwarzField = null; R.SchwarzSn = null; R.SchwarzPog = null;
  if (has("N'", 'Po', 'Or', 'Sn')) {
    const fw = distFromVert(P("N'"), P('Or'));
    R.SchwarzField = ok(fw) ? Math.abs(fw) : null;
    R.SchwarzSn = distFromVert(P('Sn'), P("N'"));
    const pogv = has("Pog'") ? distFromVert(P("Pog'"), P("N'")) : null;
    if (ok(R.SchwarzField) && ok(R.SchwarzSn) && ok(pogv)) {
      R.SchwarzPog = pogv + R.SchwarzField / 2 - R.SchwarzSn;
    }
    if (ok(R.SchwarzField) && R.SchwarzField < 1) R.SchwarzField = null; // degenerate field
  }

  // Arnett: the true vertical line runs through subnasale perpendicular to
  // natural head position. A routine film is not necessarily taken in NHP, so
  // the line is built perpendicular to Frankfort and the report says so.
  const tvlKeys = ['tvlG', 'tvlOR', 'tvlCB', 'tvlSP', 'tvlAB', 'tvlNP', 'tvlA', 'tvlULA',
    'tvlMx1', 'tvlMd1', 'tvlLLA', 'tvlB', 'tvlPog'];
  const harKeys = ['harMd1Pog', 'harLLAPog', 'harBPog', 'harSnPog', 'harAB', 'harULLL',
    'harORA', 'harORPog', 'harGA', 'harGPog', 'arnettFacial'];
  for (const k of [...tvlKeys, ...harKeys]) R[k] = null;

  if (has('Sn', 'Po', 'Or')) {
    const T = (key: string) => (has(key) ? distFromVert(P(key), P('Sn')) : null);
    R.tvlG = T('G'); R.tvlOR = T("OR'"); R.tvlCB = T("CB'");
    R.tvlSP = T("SP'"); R.tvlAB = T("AB'"); R.tvlNP = T('Pn');
    R.tvlA = T("A'"); R.tvlULA = T('UL'); R.tvlMx1 = T('U1i');
    R.tvlMd1 = T('L1i'); R.tvlLLA = T('LL'); R.tvlB = T("B'");
    R.tvlPog = T("Pog'");
    const h = (a: number | null, b: number | null) => (ok(a) && ok(b) ? a - b : null);
    R.harMd1Pog = h(R.tvlMd1, R.tvlPog);
    R.harLLAPog = h(R.tvlLLA, R.tvlPog);
    R.harBPog = h(R.tvlB, R.tvlPog);
    R.harSnPog = ok(R.tvlPog) ? -R.tvlPog : null;
    R.harAB = h(R.tvlA, R.tvlB);
    R.harULLL = h(R.tvlULA, R.tvlLLA);
    R.harORA = h(R.tvlA, R.tvlOR);
    R.harORPog = h(R.tvlPog, R.tvlOR);
    R.harGA = h(R.tvlA, R.tvlG);
    R.harGPog = h(R.tvlPog, R.tvlG);
    if (has('G', 'Sn', "Pog'")) R.arnettFacial = ang3(P('G'), P('Sn'), P("Pog'"));
  }

  return R;
}

}
