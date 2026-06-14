/**
 * clinical-code-specialty — infer a SpecialtyGroup from an ICD-10 or CDT code
 * (or, as a last resort, a clinical name token) so that every finding /
 * procedure rendered on the chart, plan, journey or PDF gets the SAME colour
 * even when no `presets` row exists for it.
 *
 * Resolution order used by `clinical-color-map.ts`:
 *   1. preset colour (already specialty-aware)
 *   2. this module (code → specialty → SPECIALTIES[].color)
 *   3. deterministic hash fallback
 *
 * Keep the rules conservative — only map ranges we're confident about.
 */
import type { SpecialtyGroup } from './specialty-colors';

/** ICD-10 prefix → specialty. Longer prefixes match first. */
const ICD10_PREFIX: Array<[string, SpecialtyGroup]> = [
  ['K02', 'restorative'],            // dental caries
  ['K03', 'restorative'],            // other diseases of hard tissues (erosion, wear)
  ['K04', 'endodontics'],            // pulp & periapical
  ['K05', 'periodontics'],           // gingivitis / periodontal
  ['K06', 'periodontics'],           // gingiva & edentulous ridge
  ['K07', 'orthodontics'],           // dentofacial anomalies / malocclusion
  ['K08', 'prosthodontics'],         // loss of teeth, edentulism
  ['K09', 'oral_surgery'],           // cysts of oral region
  ['K11', 'oral_medicine_oncology'], // salivary glands
  ['K12', 'oral_medicine_oncology'], // stomatitis
  ['K13', 'oral_medicine_oncology'], // other lip / oral mucosa
  ['K14', 'oral_medicine_oncology'], // tongue
  ['S02.5', 'restorative'],          // tooth fracture
  ['S03',  'oral_surgery'],          // dislocation / sprain jaw
  ['M26', 'orthodontics'],           // dentofacial anomalies inc. malocclusion
  ['M27', 'oral_surgery'],           // other diseases of jaws
  ['C00', 'oral_medicine_oncology'], // lip
  ['C01', 'oral_medicine_oncology'], // base of tongue
  ['C02', 'oral_medicine_oncology'], // other tongue
  ['C03', 'oral_medicine_oncology'], // gum
  ['C04', 'oral_medicine_oncology'], // floor of mouth
  ['C05', 'oral_medicine_oncology'], // palate
  ['C06', 'oral_medicine_oncology'], // other mouth
  ['Z01.2', 'diagnostic_preventive'],// dental exam
  ['Z29.3', 'diagnostic_preventive'],// prophylactic fluoride
];

/** CDT first-digit → specialty (ADA Code on Dental Procedures and Nomenclature). */
const CDT_RANGE: Record<string, SpecialtyGroup> = {
  D0: 'diagnostic_preventive',  // diagnostic
  D1: 'diagnostic_preventive',  // preventive
  D2: 'restorative',            // restorations
  D3: 'endodontics',            // endodontics
  D4: 'periodontics',           // periodontics
  D5: 'prosthodontics',         // prosthodontics — removable
  D6: 'implantology',           // implant + fixed prosth (we treat 6xxx as implant-leaning)
  D7: 'oral_surgery',           // oral & maxillofacial surgery
  D8: 'orthodontics',           // orthodontics
  D9: 'paed_tmd_sleep_adjunctive', // adjunctive general services
};

/** Free-text keyword tokens — used only when no code is available. */
const NAME_TOKEN: Array<[RegExp, SpecialtyGroup]> = [
  [/\b(caries|cavity|filling|composite|amalgam|inlay|onlay|restorat)/i, 'restorative'],
  [/\b(rct|root\s*canal|pulp|endo|apicoectomy|apex)/i, 'endodontics'],
  [/\b(scaling|sr[pP]|periodont|gingiv|flap|curettage|gingivectomy)/i, 'periodontics'],
  [/\b(extract|surger|biopsy|cyst|impacted|exodont|alveol)/i, 'oral_surgery'],
  [/\b(align|braces|brackets|ortho|retainer|invisalign|ipr)/i, 'orthodontics'],
  [/\b(crown|bridge|denture|veneer|inlay|onlay|prosth)/i, 'prosthodontics'],
  [/\b(implant|abutment|osseointegr)/i, 'implantology'],
  [/\b(oncolog|cancer|tumor|leukoplak|lichen|ulcer|mucos|tongue)/i, 'oral_medicine_oncology'],
  [/\b(paed|pediatr|child|tmd|tmj|sleep|apnea|splint|nightguard)/i, 'paed_tmd_sleep_adjunctive'],
  [/\b(exam|consult|x-?ray|opg|cbct|panoramic|prophyl|fluor|sealant|cleaning)/i, 'diagnostic_preventive'],
];

/** Infer specialty from an ICD-10 / CDT code. Returns undefined if unmapped. */
export function specialtyFromCode(code?: string | null): SpecialtyGroup | undefined {
  if (!code) return undefined;
  const c = code.trim().toUpperCase();
  if (!c) return undefined;
  // CDT: D followed by 4 digits.
  if (/^D\d/.test(c)) {
    const key = c.slice(0, 2);
    return CDT_RANGE[key];
  }
  // ICD-10: try longest prefix first.
  const sorted = [...ICD10_PREFIX].sort((a, b) => b[0].length - a[0].length);
  for (const [pref, grp] of sorted) {
    if (c.startsWith(pref)) return grp;
  }
  return undefined;
}

/** Infer specialty from a free-text procedure / finding name. */
export function specialtyFromName(name?: string | null): SpecialtyGroup | undefined {
  if (!name) return undefined;
  for (const [re, grp] of NAME_TOKEN) {
    if (re.test(name)) return grp;
  }
  return undefined;
}
