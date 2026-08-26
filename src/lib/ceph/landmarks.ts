/**
 * Cephalometric landmark dictionary — ported from the inKD ceph master suite.
 * Pure data + types. No access logic, no I/O.
 */
export type LandmarkGroup = 'calib' | 'skeletal' | 'dental' | 'soft';

export interface Landmark {
  k: string;          // key stored in ceph_analyses.landmarks
  n: string;          // full name
  g: LandmarkGroup;
  opt?: boolean;      // optional — analysis still computes without it
  d: string;          // definition shown as a hint
}

export interface Pt { x: number; y: number }
/** landmark key -> point in natural image pixel coordinates */
export type Points = Record<string, Pt>;

export const LANDMARKS: Landmark[] = [
  { k: 'Cal1', n: 'Calibration point 1', g: 'calib', d: 'First end of a known reference distance (ruler graticule, ball marker).' },
  { k: 'Cal2', n: 'Calibration point 2', g: 'calib', d: 'Second end of the same known reference distance.' },

  { k: 'S', n: 'Sella', g: 'skeletal', d: 'Geometric centre of the pituitary fossa (sella turcica).' },
  { k: 'N', n: 'Nasion', g: 'skeletal', d: 'Most anterior point of the frontonasal suture in the midsagittal plane.' },
  { k: 'A', n: 'Point A (subspinale)', g: 'skeletal', d: 'Deepest midline concavity of the maxillary alveolar process between ANS and prosthion.' },
  { k: 'B', n: 'Point B (supramentale)', g: 'skeletal', d: 'Deepest midline concavity of the mandibular symphysis between infradentale and pogonion.' },
  { k: 'Pog', n: 'Pogonion', g: 'skeletal', d: 'Most anterior point of the bony chin in the midsagittal plane.' },
  { k: 'Gn', n: 'Gnathion', g: 'skeletal', d: 'Most anteroinferior point on the symphysis, midway between pogonion and menton.' },
  { k: 'Me', n: 'Menton', g: 'skeletal', d: 'Most inferior point of the mandibular symphysis.' },
  { k: 'Go', n: 'Gonion', g: 'skeletal', d: 'Most posteroinferior point at the angle of the mandible.' },
  { k: 'Po', n: 'Porion', g: 'skeletal', d: 'Most superior point of the external auditory meatus (anatomic porion).' },
  { k: 'Or', n: 'Orbitale', g: 'skeletal', d: 'Most inferior point on the inferior margin of the bony orbit.' },
  { k: 'Ar', n: 'Articulare', g: 'skeletal', opt: true, d: 'Intersection of the posterior ramus border with the inferior surface of the basilar bone.' },
  { k: 'ANS', n: 'Anterior nasal spine', g: 'skeletal', d: 'Tip of the anterior nasal spine, anterior limit of the palatal plane.' },
  { k: 'PNS', n: 'Posterior nasal spine', g: 'skeletal', d: 'Most posterior point of the hard palate, posterior limit of the palatal plane.' },
  { k: 'Ba', n: 'Basion', g: 'skeletal', opt: true, d: 'Most inferior-posterior point on the anterior margin of the foramen magnum.' },
  { k: 'Co', n: 'Condylion', g: 'skeletal', opt: true, d: 'Most superior-posterior point on the mandibular condyle.' },

  { k: 'U1i', n: 'Upper incisor incisal edge', g: 'dental', d: 'Incisal tip of the most prominent maxillary central incisor.' },
  { k: 'U1a', n: 'Upper incisor apex', g: 'dental', d: 'Root apex of the same maxillary central incisor.' },
  { k: 'L1i', n: 'Lower incisor incisal edge', g: 'dental', d: 'Incisal tip of the most prominent mandibular central incisor.' },
  { k: 'L1a', n: 'Lower incisor apex', g: 'dental', d: 'Root apex of the same mandibular central incisor.' },
  { k: 'OcA', n: 'Occlusal plane — anterior', g: 'dental', opt: true, d: 'Midpoint of the incisal overlap.' },
  { k: 'OcP', n: 'Occlusal plane — posterior', g: 'dental', opt: true, d: 'Midpoint of the distal-most molar cuspal overlap.' },
  { k: 'U1L', n: 'Labial surface of U1 crown', g: 'dental', opt: true, d: 'Most labial point of the maxillary central incisor crown. With UL this gives Holdaway upper lip thickness at the vermillion.' },
  { k: 'Aalv', n: 'Labial alveolus below A', g: 'skeletal', opt: true, d: 'Labial surface of the maxillary alveolus about 3 mm below point A. With A-prime this gives Holdaway basic upper lip thickness.' },

  { k: 'G', n: 'Glabella (soft tissue)', g: 'soft', opt: true, d: 'Most prominent soft-tissue point of the forehead in the midsagittal plane.' },
  { k: "N'", n: 'Soft-tissue nasion', g: 'soft', opt: true, d: 'Deepest point of the soft-tissue nasal root. Carries the Schwarz nasion perpendicular.' },
  { k: 'Pn', n: 'Pronasale', g: 'soft', opt: true, d: 'Most prominent point of the nasal tip.' },
  { k: 'Cm', n: 'Columella', g: 'soft', opt: true, d: 'Most anterior-inferior point of the columella of the nose.' },
  { k: 'Sn', n: 'Subnasale', g: 'soft', opt: true, d: 'Point where the columella meets the upper lip in the midsagittal plane.' },
  { k: "A'", n: 'Labial superior sulcus (soft A)', g: 'soft', opt: true, d: 'Deepest point of the upper lip concavity between subnasale and labrale superius.' },
  { k: 'UL', n: 'Labrale superius (upper lip)', g: 'soft', opt: true, d: 'Most anterior point of the upper lip vermilion.' },
  { k: 'Sto', n: 'Stomion', g: 'soft', opt: true, d: 'Point where the upper and lower lips meet at rest.' },
  { k: 'LL', n: 'Labrale inferius (lower lip)', g: 'soft', opt: true, d: 'Most anterior point of the lower lip vermilion.' },
  { k: "B'", n: 'Soft-tissue B point', g: 'soft', opt: true, d: 'Deepest midline concavity between the lower lip and the chin (Arnett B-prime).' },
  { k: 'Si', n: 'Mentolabial sulcus', g: 'soft', opt: true, d: 'Deepest point of the soft-tissue concavity between lower lip and chin.' },
  { k: "Pog'", n: 'Soft-tissue pogonion', g: 'soft', opt: true, d: 'Most anterior point of the soft-tissue chin.' },
  { k: "Gn'", n: 'Soft-tissue gnathion', g: 'soft', opt: true, d: 'Most anterior-inferior point of the soft-tissue chin.' },
  { k: "Me'", n: 'Soft-tissue menton', g: 'soft', opt: true, d: 'Most inferior point of the soft-tissue chin.' },
  { k: "OR'", n: 'Soft-tissue orbital rim', g: 'soft', opt: true, d: 'Soft tissue over the osseous orbital rim below the pupil (Arnett bead).' },
  { k: "CB'", n: 'Cheekbone contour', g: 'soft', opt: true, d: 'Malar height of contour (Arnett bead).' },
  { k: "SP'", n: 'Subpupil', g: 'soft', opt: true, d: 'Midway between the orbital rim and alar base, below the pupil (Arnett bead).' },
  { k: "AB'", n: 'Alar base', g: 'soft', opt: true, d: 'Deepest depression at the alar base of the nose (Arnett bead).' },

];

export const LANDMARK_BY_KEY: Record<string, Landmark> = Object.fromEntries(
  LANDMARKS.map((l) => [l.k, l]),
);

export const GROUP_NAMES: Record<LandmarkGroup, string> = {
  calib: 'Calibration',
  skeletal: 'Skeletal',
  dental: 'Dental',
  soft: 'Soft tissue',
};

/** Marker colours — kept as literal hex because they are drawn inside SVG, not Tailwind. */
export const GROUP_COLORS: Record<LandmarkGroup, string> = {
  calib: '#9be15d',
  skeletal: '#f2c14e',
  dental: '#4fc3f7',
  soft: '#ff8fb1',
};

/** Tracing layers — each drawn line belongs to exactly one toggleable layer. */
export type TraceLayer = 'cranial' | 'maxilla' | 'mandible' | 'dental' | 'soft';

export const TRACE_LAYERS: { k: TraceLayer; n: string }[] = [
  { k: 'cranial', n: 'Cranial base' },
  { k: 'maxilla', n: 'Maxilla' },
  { k: 'mandible', n: 'Mandible' },
  { k: 'dental', n: 'Dental' },
  { k: 'soft', n: 'Soft tissue' },
];

export const LAYER_COLORS: Record<TraceLayer, string> = {
  cranial: '#7dd3fc',
  maxilla: '#f2c14e',
  mandible: '#a5b4fc',
  dental: '#4fc3f7',
  soft: '#ff8fb1',
};

/** Tracing lines drawn as soon as both ends exist. */
export const TRACE_LINES: { a: string; b: string; label: string; layer: TraceLayer }[] = [
  { a: 'S', b: 'N', label: 'SN', layer: 'cranial' },
  { a: 'Po', b: 'Or', label: 'Frankfort', layer: 'cranial' },
  { a: 'S', b: 'Ar', label: 'S-Ar', layer: 'cranial' },
  { a: 'N', b: 'A', label: 'N-A', layer: 'maxilla' },
  { a: 'ANS', b: 'PNS', label: 'Palatal plane', layer: 'maxilla' },
  { a: 'N', b: 'B', label: 'N-B', layer: 'mandible' },
  { a: 'N', b: 'Pog', label: 'Facial plane', layer: 'mandible' },
  { a: 'Go', b: 'Me', label: 'Mandibular plane', layer: 'mandible' },
  { a: 'Ar', b: 'Go', label: 'Ramus', layer: 'mandible' },
  { a: 'OcA', b: 'OcP', label: 'Occlusal plane', layer: 'dental' },
  { a: 'U1a', b: 'U1i', label: 'U1 axis', layer: 'dental' },
  { a: 'L1a', b: 'L1i', label: 'L1 axis', layer: 'dental' },
  { a: 'Pn', b: "Pog'", label: 'E-plane', layer: 'soft' },
  { a: 'Sn', b: "Pog'", label: 'Sn-Pog′', layer: 'soft' },
  { a: 'Sn', b: 'UL', label: 'Upper lip', layer: 'soft' },
  { a: 'LL', b: 'Si', label: 'Lower lip', layer: 'soft' },
];

export const ALL_LAYERS_ON: Record<TraceLayer, boolean> = {
  cranial: true, maxilla: true, mandible: true, dental: true, soft: true,
};

