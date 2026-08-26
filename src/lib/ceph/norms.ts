/**
 * Norm table + norm packs — ported subset of the inKD ceph suite.
 * A pack supplies replacement {normTxt, lo, hi} per parameter; anything it does
 * not override falls back to the composite default and is marked in the UI.
 */
export interface NormRow {
  name: string;
  key: string;
  unit: '°' | 'mm' | '%';
  normTxt: string;
  lo: number;
  hi: number;
  loTxt: string;
  hiTxt: string;
  analysis: string;
  digits?: number;
}

const N = (
  name: string, key: string, unit: NormRow['unit'], normTxt: string,
  lo: number, hi: number, loTxt: string, hiTxt: string, analysis: string,
): NormRow => ({ name, key, unit, normTxt, lo, hi, loTxt, hiTxt, analysis, digits: 1 });

export const NORM_SECTIONS: { title: string; rows: NormRow[] }[] = [
  { title: '1 · Skeletal — sagittal', rows: [
    N('SNA', 'SNA', '°', '82 ± 2', 80, 84, 'Maxillary retrusion', 'Maxillary protrusion', 'Steiner'),
    N('SNB', 'SNB', '°', '80 ± 2', 78, 82, 'Mandibular retrusion', 'Mandibular prognathism', 'Steiner'),
    N('ANB', 'ANB', '°', '2 ± 2', 0, 4, 'Class III skeletal tendency', 'Class II skeletal tendency', 'Steiner'),
    N('Wits appraisal (AO–BO)', 'Wits', 'mm', 'M −1 ± 2 · F 0 ± 2', -2, 2, 'Class III skeletal tendency', 'Class II skeletal tendency', 'Jacobson'),
    N('A to N-perpendicular', 'AtoNperp', 'mm', '0 ± 2', -2, 2, 'Maxillary retrusion', 'Maxillary protrusion', 'McNamara'),
    N('Pog to N-perpendicular', 'PogToNperp', 'mm', '−2 ± 4 (adult)', -6, 2, 'Mandibular retrusion', 'Mandibular protrusion', 'McNamara'),
    N('SN–Pog', 'SNPog', '°', '80 ± 3', 77, 83, 'Retruded bony chin', 'Prominent bony chin', 'Steiner'),
    N('Facial angle (FH–NPog)', 'FacialAngle', '°', '87.8 ± 3.6', 84.2, 91.4, 'Retrognathic mandible', 'Prognathic mandible', 'Downs'),
    N('Angle of convexity (N-A-Pog)', 'Convexity', '°', '0 ± 5', -5, 5, 'Concave profile (Class III)', 'Convex profile (Class II)', 'Downs'),
    N('A-B plane angle', 'ABPlane', '°', '−4.6 ± 4', -8.6, -0.6, 'Increased Class II discrepancy', 'Class III tendency', 'Downs'),
    N('Cranial base N-S-Ba', 'NSBa', '°', '130 ± 6', 124, 136, 'Reduced cranial base flexure', 'Increased cranial base flexure', 'Björk'),
    N('Co–A (effective maxilla)', 'CoA', 'mm', '≈ 85–90 (adult)', 82, 94, 'Short maxilla', 'Long maxilla', 'McNamara'),
    N('Co–Gn (effective mandible)', 'CoGn', 'mm', '≈ 110–120 (adult)', 105, 125, 'Short mandible', 'Long mandible', 'McNamara'),
    N('Maxillo-mandibular difference', 'MaxMandDiff', 'mm', '25 ± 3', 22, 28, 'Reduced differential (Class II)', 'Increased differential (Class III)', 'McNamara'),
  ] },
  { title: '2 · Skeletal — vertical & growth', rows: [
    N('SN–GoGn', 'SNGoGn', '°', '32 ± 5', 27, 37, 'Horizontal growth pattern', 'Vertical growth pattern', 'Steiner'),
    N('SN–GoMe', 'SNGoMe', '°', '32 ± 5', 27, 37, 'Horizontal growth pattern', 'Vertical growth pattern', 'Riedel'),
    N('FMA (FH–MP)', 'FMA', '°', '25 ± 5', 20, 30, 'Deep-bite / horizontal tendency', 'Open-bite / vertical tendency', 'Tweed'),
    N('ML–NL (MP–palatal plane)', 'MLNL', '°', '27 ± 4', 23, 31, 'Flat, hypodivergent pattern', 'Steep, hyperdivergent pattern', 'Björk'),
    N('Palatal plane–FH', 'PPFH', '°', '1 ± 3', -2, 4, 'Posterior maxillary rotation', 'Anterior maxillary rotation', 'Downs'),
    N('Occlusal plane–SN', 'OPSN', '°', '14 ± 3', 11, 17, 'Flat occlusal plane', 'Steep occlusal plane', 'Steiner'),
    N('Occlusal plane–FH', 'OPFH', '°', '9.3 ± 3', 6.3, 12.3, 'Flat occlusal plane', 'Steep occlusal plane', 'Downs'),
    N('Y-axis (FH–S-Gn)', 'YAxis', '°', '59.4 ± 3.8', 55.6, 63.2, 'Horizontal growth direction', 'Vertical growth direction', 'Downs'),
    N('SN–S-Gn', 'SNGn', '°', '66 ± 3', 63, 69, 'Horizontal growth direction', 'Vertical growth direction', 'Steiner'),
    N('Saddle angle N-S-Ar', 'NSAr', '°', '123 ± 5', 118, 128, 'Anterior condylar position', 'Posterior condylar position', 'Björk/Jarabak'),
    N('Articular angle S-Ar-Go', 'SArGo', '°', '143 ± 6', 137, 149, 'Prognathic tendency', 'Retrognathic tendency', 'Björk/Jarabak'),
    N('Gonial angle Ar-Go-Me', 'ArGoMe', '°', '130 ± 7', 123, 137, 'Square, hypodivergent gonial form', 'Obtuse, hyperdivergent gonial form', 'Björk/Jarabak'),
    N('Björk sum', 'BjorkSum', '°', '396 ± 6', 390, 402, 'Horizontal (counter-clockwise) rotation', 'Vertical (clockwise) rotation', 'Björk'),
    N('Upper gonial N-Go-Ar', 'NGoAr', '°', '53 ± 5', 48, 58, 'Reduced ramus divergence', 'Increased ramus divergence', 'Jarabak'),
    N('Lower gonial N-Go-Me', 'NGoMe', '°', '73 ± 5', 68, 78, 'Reduced corpus divergence', 'Increased corpus divergence', 'Jarabak'),
    N('Upper anterior face height N-ANS', 'UAFHpct', '%', '45 ± 2', 43, 47, 'Reduced upper face height share', 'Increased upper face height share', 'Proportional'),
    N('Lower anterior face height ANS-Me', 'LAFHpct', '%', '55 ± 2', 53, 57, 'Decreased lower face height', 'Increased lower face height', 'Proportional'),
    N('Jarabak ratio (S-Go / N-Me)', 'Jarabak', '%', '62–65', 62, 65, 'Vertical growth tendency', 'Horizontal growth tendency', 'Jarabak'),
  ] },
  { title: '3 · Dental', rows: [
    N('U1 to SN', 'U1SN', '°', '102 ± 5', 97, 107, 'Retroclined upper incisors', 'Proclined upper incisors', 'Steiner'),
    N('U1 to palatal plane', 'U1PP', '°', '110 ± 5', 105, 115, 'Retroclined upper incisors', 'Proclined upper incisors', 'Downs'),
    N('U1 to N-A (angle)', 'U1NAang', '°', '22 ± 5', 17, 27, 'Retroclined upper incisors', 'Proclined upper incisors', 'Steiner'),
    N('U1 to N-A (distance)', 'U1NAmm', 'mm', '4 ± 2', 2, 6, 'Retruded upper incisors', 'Protruded upper incisors', 'Steiner'),
    N('IMPA (L1 to MP)', 'IMPA', '°', '93 ± 7', 86, 100, 'Retroclined lower incisors', 'Proclined lower incisors', 'Tweed'),
    N('FMIA (L1 to FH)', 'FMIA', '°', '65 ± 5', 60, 70, 'Proclined lower incisors', 'Retroclined lower incisors', 'Tweed'),
    N('L1 to N-B (angle)', 'L1NBang', '°', '25 ± 5', 20, 30, 'Retroclined lower incisors', 'Proclined lower incisors', 'Steiner'),
    N('L1 to N-B (distance)', 'L1NBmm', 'mm', '4 ± 2', 2, 6, 'Retruded lower incisors', 'Protruded lower incisors', 'Steiner'),
    N('Pog to N-B', 'PogNBmm', 'mm', '2 ± 2', 0, 4, 'Deficient chin prominence', 'Prominent chin (Holdaway)', 'Holdaway'),
    N('Interincisal angle', 'Interincisal', '°', '131 ± 9', 122, 140, 'Bimaxillary proclination', 'Upright / retroclined incisors', 'Downs'),
    N('Overjet', 'Overjet', 'mm', '2.5 ± 2.5', 0, 5, 'Edge-to-edge / reverse overjet', 'Increased overjet', 'Clinical'),
    N('Overbite', 'Overbite', 'mm', '2.5 ± 2', 0, 4.5, 'Open bite', 'Deep bite', 'Clinical'),
  ] },
  { title: '4 · Soft tissue', rows: [
    N('Nasolabial angle', 'Nasolabial', '°', '102 ± 8', 94, 110, 'Protrusive upper lip / acute columella', 'Retrusive upper lip / obtuse angle', 'Burstone'),
    N('Upper lip to E-plane', 'ULE', 'mm', '−4 ± 2', -6, -2, 'Retrusive upper lip', 'Protrusive upper lip', 'Ricketts'),
    N('Lower lip to E-plane', 'LLE', 'mm', '−2 ± 2', -4, 0, 'Retrusive lower lip', 'Protrusive lower lip', 'Ricketts'),
    N("Soft-tissue convexity (G-Sn-Pog')", 'SoftConvexity', '°', '12 ± 4', 8, 16, 'Flat / concave soft profile', 'Convex soft profile', 'Burstone'),
    N("Total facial convexity (G-Pn-Pog')", 'TotalConvexity', '°', '25 ± 5', 20, 30, 'Reduced nasal prominence', 'Increased nasal prominence', 'Burstone'),
    N('Labiomental angle', 'Labiomental', '°', '120 ± 10', 110, 130, 'Deep mentolabial sulcus', 'Shallow mentolabial sulcus', 'Burstone'),
    N('Z-angle (Merrifield)', 'ZAngle', '°', '75 ± 5', 70, 80, 'Protrusive lips / convex profile', 'Retrusive lips / flat profile', 'Merrifield'),
  ] },
  { title: '5 · Upper lip thickness and strain', rows: [
    N('Basic upper lip thickness', 'ULbasic', 'mm', '15 ± 2', 13, 17, 'Thin upper lip', 'Thick upper lip', 'Holdaway'),
    N('Upper lip thickness at vermillion', 'ULverm', 'mm', '13.5 ± 2', 11.5, 15.5, 'Thin vermillion — lip stretched', 'Thick / redundant vermillion', 'Holdaway'),
    N('Upper lip strain (basic − vermillion)', 'ULstrain', 'mm', '1 ± 2', -1, 3, 'Lip redundancy — suspect reduced lower face height', 'Upper lip strained over protrusive incisors', 'Holdaway'),
  ] },
  { title: '6 · Profile field (Schwarz)', rows: [
    N('Jaw profile field width', 'SchwarzField', 'mm', 'field reference', 0, 999, '—', '—', 'Schwarz'),
    N('Subnasale to nasion perpendicular', 'SchwarzSn', 'mm', '0 ± ⅓ field', -5, 5, 'Retroface — midface set back', 'Anteface — midface set forward', 'Schwarz'),
    N('Chin inclination within the field', 'SchwarzPog', 'mm', '0 ± ⅓ field', -5, 5, 'Profile slants backwards', 'Profile slants forwards', 'Schwarz'),
  ] },
  { title: '7 · Arnett — projections to true vertical', rows: [
    N('Glabella', 'tvlG', 'mm', 'F −8.5 · M −8.0', -11, -6, 'Prominent forehead', 'Sloping forehead', 'Arnett'),
    N('Orbital rim', 'tvlOR', 'mm', 'F −18.7 · M −22.4', -25, -17, 'Prominent orbital rim', 'Depressed orbital rim', 'Arnett'),
    N('Cheekbone', 'tvlCB', 'mm', 'F −20.6 · M −25.2', -29, -18, 'Prominent cheekbone', 'Depressed cheekbone', 'Arnett'),
    N('Subpupil', 'tvlSP', 'mm', 'F −14.8 · M −18.4', -20, -13, 'Prominent subpupil', 'Depressed subpupil', 'Arnett'),
    N('Alar base', 'tvlAB', 'mm', 'F −12.9 · M −15.0', -17, -12, 'Prominent alar base', 'Depressed alar base', 'Arnett'),
    N('Nasal projection', 'tvlNP', 'mm', 'F 16.0 · M 17.4', 15, 19, 'Short nose', 'Long nose', 'Arnett'),
    N('Soft tissue A point', 'tvlA', 'mm', 'F −0.1 · M −0.3', -1.5, 1.5, 'Retruded soft A', 'Protruded soft A', 'Arnett'),
    N('Upper lip anterior', 'tvlULA', 'mm', 'F 3.7 · M 3.3', 2, 5, 'Retrusive upper lip', 'Protrusive upper lip', 'Arnett'),
    N('Maxillary incisor tip', 'tvlMx1', 'mm', 'F −9.2 · M −12.1', -14, -7, 'Protruded upper incisor', 'Retruded upper incisor', 'Arnett'),
    N('Mandibular incisor tip', 'tvlMd1', 'mm', 'F −12.4 · M −15.4', -18, -10, 'Protruded lower incisor', 'Retruded lower incisor', 'Arnett'),
    N('Lower lip anterior', 'tvlLLA', 'mm', 'F 1.9 · M 1.0', -1, 3.5, 'Retrusive lower lip', 'Protrusive lower lip', 'Arnett'),
    N('Soft tissue B point', 'tvlB', 'mm', 'F −5.3 · M −7.1', -9, -4, 'Protruded soft B', 'Retruded soft B', 'Arnett'),
    N("Pogonion'", 'tvlPog', 'mm', 'F −2.6 · M −3.5', -5.5, -0.5, 'Prominent chin', 'Retruded chin', 'Arnett'),
  ] },
  { title: '8 · Arnett — facial harmony', rows: [
    N("Md1 to Pogonion'", 'harMd1Pog', 'mm', 'F 9.8 · M 11.9', 7, 15, 'Procumbent lower incisor or prominent chin', 'Upright lower incisor or deficient chin', 'Arnett'),
    N("Lower lip to Pogonion'", 'harLLAPog', 'mm', 'F 4.5 · M 4.4', 2, 7, 'Flat lower lip / prominent chin', 'Everted lower lip / weak chin', 'Arnett'),
    N("B' to Pogonion'", 'harBPog', 'mm', 'F 2.7 · M 3.6', 1.5, 5, 'Shallow labiomental fold', 'Deep labiomental fold', 'Arnett'),
    N("Subnasale to Pogonion'", 'harSnPog', 'mm', 'F 3.2 · M 4.0', 1, 6, 'Chin ahead of the maxillary base', 'Chin behind the maxillary base', 'Arnett'),
    N("A' to B'", 'harAB', 'mm', 'F 5.2 · M 6.8', 3.5, 8.5, 'Class III interjaw tendency', 'Class II interjaw tendency', 'Arnett'),
    N('Upper lip to lower lip', 'harULLL', 'mm', 'F 1.8 · M 2.3', 0.5, 3.5, 'Lower lip ahead of upper', 'Upper lip well ahead of lower', 'Arnett'),
    N("Orbital rim to A'", 'harORA', 'mm', 'F 18.5 · M 22.1', 15, 25, 'Midface deficient relative to orbit', 'Midface prominent relative to orbit', 'Arnett'),
    N("Orbital rim to Pogonion'", 'harORPog', 'mm', 'F 16.0 · M 18.9', 13, 22, 'Chin deficient relative to orbit', 'Chin prominent relative to orbit', 'Arnett'),
    N("Glabella to A'", 'harGA', 'mm', 'F 8.4 · M 7.8', 5, 11, 'Maxilla retrusive to forehead', 'Maxilla protrusive to forehead', 'Arnett'),
    N("Glabella to Pogonion'", 'harGPog', 'mm', 'F 5.9 · M 4.6', 2, 9, 'Chin retrusive to forehead', 'Chin protrusive to forehead', 'Arnett'),
    N("Facial angle (G-Sn-Pog')", 'arnettFacial', '°', '169.3 ± 3.3', 166, 173, 'Convex total profile', 'Concave total profile', 'Arnett'),
  ] },
];


export interface NormPack {
  label: string;
  note: string;
  o: Record<string, { normTxt: string; lo: number; hi: number }>;
}

export const NORM_PACKS: Record<string, NormPack> = {
  default: {
    label: 'Composite default',
    note: 'Classic reference series (Steiner, Downs, Tweed, Ricketts, Björk/Jarabak, McNamara, Burstone). Predominantly North-American and European adult samples.',
    o: {},
  },
  adult_male: {
    label: 'Adult male',
    note: 'Jacobson’s male Wits value plus Arnett’s male soft-tissue norms (true-vertical projections, harmony values, upper lip thickness, nasolabial angle). Everything else falls back to the composite default.',
    o: {
      Wits: { normTxt: '−1 ± 2', lo: -3, hi: 1 },
      tvlG: { normTxt: '−8.0 ± 2.5', lo: -10.5, hi: -5.5 },
      tvlOR: { normTxt: '−22.4 ± 2.7', lo: -25.1, hi: -19.7 },
      tvlCB: { normTxt: '−25.2 ± 4.0', lo: -29.2, hi: -21.2 },
      tvlSP: { normTxt: '−18.4 ± 1.9', lo: -20.3, hi: -16.5 },
      tvlAB: { normTxt: '−15.0 ± 1.7', lo: -16.7, hi: -13.3 },
      tvlNP: { normTxt: '17.4 ± 1.7', lo: 15.7, hi: 19.1 },
      tvlA: { normTxt: '−0.3 ± 1.0', lo: -1.3, hi: 0.7 },
      tvlULA: { normTxt: '3.3 ± 1.7', lo: 1.6, hi: 5.0 },
      tvlMx1: { normTxt: '−12.1 ± 1.8', lo: -13.9, hi: -10.3 },
      tvlMd1: { normTxt: '−15.4 ± 1.9', lo: -17.3, hi: -13.5 },
      tvlLLA: { normTxt: '1.0 ± 2.2', lo: -1.2, hi: 3.2 },
      tvlB: { normTxt: '−7.1 ± 1.6', lo: -8.7, hi: -5.5 },
      tvlPog: { normTxt: '−3.5 ± 1.8', lo: -5.3, hi: -1.7 },
      harMd1Pog: { normTxt: '11.9 ± 2.8', lo: 9.1, hi: 14.7 },
      harLLAPog: { normTxt: '4.4 ± 2.5', lo: 1.9, hi: 6.9 },
      harBPog: { normTxt: '3.6 ± 1.3', lo: 2.3, hi: 4.9 },
      harSnPog: { normTxt: '4.0 ± 1.7', lo: 2.3, hi: 5.7 },
      harAB: { normTxt: '6.8 ± 1.5', lo: 5.3, hi: 8.3 },
      harULLL: { normTxt: '2.3 ± 1.2', lo: 1.1, hi: 3.5 },
      harORA: { normTxt: '22.1 ± 3.0', lo: 19.1, hi: 25.1 },
      harORPog: { normTxt: '18.9 ± 2.8', lo: 16.1, hi: 21.7 },
      harGA: { normTxt: '7.8 ± 2.8', lo: 5.0, hi: 10.6 },
      harGPog: { normTxt: '4.6 ± 2.2', lo: 2.4, hi: 6.8 },
      arnettFacial: { normTxt: '169.4 ± 3.2', lo: 166.2, hi: 172.6 },
      ULbasic: { normTxt: '14.8 ± 1.4', lo: 13.4, hi: 16.2 },
      Nasolabial: { normTxt: '106.4 ± 7.7', lo: 98.7, hi: 114.1 },
    },
  },
  adult_female: {
    label: 'Adult female',
    note: 'Jacobson’s female Wits value plus Arnett’s female soft-tissue norms (true-vertical projections, harmony values, upper lip thickness, nasolabial angle). Everything else falls back to the composite default.',
    o: {
      Wits: { normTxt: '0 ± 2', lo: -2, hi: 2 },
      tvlG: { normTxt: '−8.5 ± 2.4', lo: -10.9, hi: -6.1 },
      tvlOR: { normTxt: '−18.7 ± 2.0', lo: -20.7, hi: -16.7 },
      tvlCB: { normTxt: '−20.6 ± 2.4', lo: -23.0, hi: -18.2 },
      tvlSP: { normTxt: '−14.8 ± 2.1', lo: -16.9, hi: -12.7 },
      tvlAB: { normTxt: '−12.9 ± 1.1', lo: -14.0, hi: -11.8 },
      tvlNP: { normTxt: '16.0 ± 1.4', lo: 14.6, hi: 17.4 },
      tvlA: { normTxt: '−0.1 ± 1.0', lo: -1.1, hi: 0.9 },
      tvlULA: { normTxt: '3.7 ± 1.2', lo: 2.5, hi: 4.9 },
      tvlMx1: { normTxt: '−9.2 ± 2.2', lo: -11.4, hi: -7.0 },
      tvlMd1: { normTxt: '−12.4 ± 2.2', lo: -14.6, hi: -10.2 },
      tvlLLA: { normTxt: '1.9 ± 1.4', lo: 0.5, hi: 3.3 },
      tvlB: { normTxt: '−5.3 ± 1.5', lo: -6.8, hi: -3.8 },
      tvlPog: { normTxt: '−2.6 ± 1.9', lo: -4.5, hi: -0.7 },
      harMd1Pog: { normTxt: '9.8 ± 2.6', lo: 7.2, hi: 12.4 },
      harLLAPog: { normTxt: '4.5 ± 2.1', lo: 2.4, hi: 6.6 },
      harBPog: { normTxt: '2.7 ± 1.1', lo: 1.6, hi: 3.8 },
      harSnPog: { normTxt: '3.2 ± 1.9', lo: 1.3, hi: 5.1 },
      harAB: { normTxt: '5.2 ± 1.6', lo: 3.6, hi: 6.8 },
      harULLL: { normTxt: '1.8 ± 1.0', lo: 0.8, hi: 2.8 },
      harORA: { normTxt: '18.5 ± 2.3', lo: 16.2, hi: 20.8 },
      harORPog: { normTxt: '16.0 ± 2.6', lo: 13.4, hi: 18.6 },
      harGA: { normTxt: '8.4 ± 2.7', lo: 5.7, hi: 11.1 },
      harGPog: { normTxt: '5.9 ± 2.3', lo: 3.6, hi: 8.2 },
      arnettFacial: { normTxt: '169.3 ± 3.4', lo: 165.9, hi: 172.7 },
      ULbasic: { normTxt: '12.6 ± 1.8', lo: 10.8, hi: 14.4 },
      Nasolabial: { normTxt: '103.5 ± 6.8', lo: 96.7, hi: 110.3 },
    },
  },
  custom: {
    label: 'Custom clinic',
    note: 'Your own population values, stored with this analysis. Nothing is pre-filled — any parameter you have not entered falls back to the composite default.',
    o: {},
  },
};

export function packMeta(key: string | null | undefined): NormPack {
  return NORM_PACKS[key || 'default'] || NORM_PACKS.default;
}

/** Clinic norms held on the analysis itself; only lo/hi are editable. */
export type CustomNorms = Record<string, { lo?: number | null; hi?: number | null }>;

/**
 * Resolve a row against the active pack, then against clinic norms when the
 * custom pack is selected. `adjusted` marks a substituted norm so the table can
 * say so.
 */
export function resolveRow(
  row: NormRow, packKey: string | null | undefined, custom?: CustomNorms,
) {
  const base = packMeta(packKey).o[row.key];
  let out = base ? { ...row, ...base, adjusted: true } : { ...row, adjusted: false };
  if (packKey === 'custom' && custom) {
    const c = custom[row.key];
    const lo = c?.lo; const hi = c?.hi;
    if (typeof lo === 'number' && typeof hi === 'number' && Number.isFinite(lo) && Number.isFinite(hi) && hi >= lo) {
      out = { ...out, lo, hi, normTxt: `${lo} to ${hi} (clinic)`, adjusted: true };
    }
  }
  return out;
}


export type Band = 'low' | 'normal' | 'high' | 'none';

export function bandOf(value: number | null | undefined, lo: number, hi: number): Band {
  if (value === null || value === undefined || Number.isNaN(value)) return 'none';
  if (value < lo) return 'low';
  if (value > hi) return 'high';
  return 'normal';
}

export function interpretation(row: NormRow, band: Band): string {
  if (band === 'low') return row.loTxt;
  if (band === 'high') return row.hiTxt;
  if (band === 'normal') return 'Within the reference range';
  return '—';
}
