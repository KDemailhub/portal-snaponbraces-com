/**
 * specialty-colors — single source of truth for the 10 dental specialty
 * groups used across the ICD-10 chart, CDT procedures, plan sections and
 * billing categories. Replaces the previous hashed palette.
 *
 * Resolution order anywhere in the app:
 *   1. preset.specialty_group  → colour from this table
 *   2. preset.mappings.color   → explicit override
 *   3. hashed fallback (kept for free-text items)
 */

export type SpecialtyGroup =
  | 'diagnostic_preventive'
  | 'restorative'
  | 'endodontics'
  | 'periodontics'
  | 'oral_surgery'
  | 'orthodontics'
  | 'prosthodontics'
  | 'implantology'
  | 'oral_medicine_oncology'
  | 'paed_tmd_sleep_adjunctive';

export interface SpecialtyMeta {
  code: SpecialtyGroup;
  label: string;
  swatch: string;          // emoji shorthand label
  color: string;           // base hsl()
  tint: string;            // translucent fill for chart
}

export const SPECIALTIES: SpecialtyMeta[] = [
  { code: 'diagnostic_preventive',     label: 'Diagnostic & Preventive',          swatch: 'Blue',   color: 'hsl(210, 80%, 55%)', tint: 'hsla(210, 80%, 55%, 0.22)' },
  { code: 'restorative',               label: 'Restorative',                       swatch: 'Green',  color: 'hsl(150, 55%, 42%)', tint: 'hsla(150, 55%, 42%, 0.22)' },
  { code: 'endodontics',               label: 'Endodontics',                       swatch: 'Amber',  color: 'hsl(42, 92%, 50%)',  tint: 'hsla(42, 92%, 50%, 0.22)'  },
  { code: 'periodontics',              label: 'Periodontics',                      swatch: 'Purple', color: 'hsl(278, 55%, 55%)', tint: 'hsla(278, 55%, 55%, 0.22)' },
  { code: 'oral_surgery',              label: 'Oral Surgery',                      swatch: 'Red',    color: 'hsl(0, 72%, 52%)',   tint: 'hsla(0, 72%, 52%, 0.22)'   },
  { code: 'orthodontics',              label: 'Orthodontics',                      swatch: 'Orange', color: 'hsl(24, 92%, 55%)',  tint: 'hsla(24, 92%, 55%, 0.22)'  },
  { code: 'prosthodontics',            label: 'Prosthodontics & Maxillofacial',    swatch: 'Plum',   color: 'hsl(322, 50%, 52%)', tint: 'hsla(322, 50%, 52%, 0.22)' },
  { code: 'implantology',              label: 'Implantology',                      swatch: 'Teal',   color: 'hsl(180, 60%, 40%)', tint: 'hsla(180, 60%, 40%, 0.22)' },
  { code: 'oral_medicine_oncology',    label: 'Oral Medicine & Oncology',          swatch: 'Rose',   color: 'hsl(345, 75%, 58%)', tint: 'hsla(345, 75%, 58%, 0.22)' },
  { code: 'paed_tmd_sleep_adjunctive', label: 'Paediatric / TMD / Sleep / Adjunctive', swatch: 'Slate', color: 'hsl(215, 16%, 47%)', tint: 'hsla(215, 16%, 47%, 0.22)' },
];

const BY_CODE: Record<string, SpecialtyMeta> = Object.fromEntries(
  SPECIALTIES.map((s) => [s.code, s])
);

export function getSpecialty(code?: string | null): SpecialtyMeta | undefined {
  if (!code) return undefined;
  return BY_CODE[code];
}

export function specialtyColor(code?: string | null): string | undefined {
  return getSpecialty(code)?.color;
}

export function specialtyTint(code?: string | null): string | undefined {
  return getSpecialty(code)?.tint;
}

export function specialtyLabel(code?: string | null): string | undefined {
  return getSpecialty(code)?.label;
}

/** Valid specialty codes for import validation. */
export const SPECIALTY_CODES = SPECIALTIES.map((s) => s.code);
