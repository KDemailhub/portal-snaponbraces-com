/**
 * clinical-color-map — shared colour source for the Clinical Tooth Chart.
 *
 * Now anchored to the 10 dental specialty groups (see specialty-colors.ts).
 * Resolution order:
 *   1. preset.specialty_group → SPECIALTIES table colour
 *   2. preset.mappings.color  → explicit override
 *   3. deterministic hash fallback (free-text items only)
 */
import { specialtyColor } from '@/lib/specialty-colors';
import { specialtyFromCode, specialtyFromName } from '@/lib/clinical-code-specialty';

const PALETTE: string[] = [
  'hsl(210, 80%, 55%)',
  'hsl(150, 55%, 42%)',
  'hsl(278, 55%, 55%)',
  'hsl(24, 92%, 55%)',
  'hsl(345, 75%, 58%)',
  'hsl(180, 60%, 40%)',
  'hsl(42, 92%, 50%)',
  'hsl(322, 50%, 52%)',
  'hsl(0, 72%, 52%)',
  'hsl(215, 16%, 47%)',
];

function hash(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

/** Stable colour for any string key (ICD-10 code, preset id, service name). */
export function colorForKey(key: string): string {
  if (!key) return 'hsl(var(--muted-foreground))';
  return PALETTE[hash(key) % PALETTE.length];
}

/** Convert HSL → translucent fill variant. */
export function tint(hsl: string, alpha = 0.25): string {
  const m = /^hsl\(([^)]+)\)$/i.exec(hsl);
  if (!m) return hsl;
  return `hsla(${m[1]}, ${alpha})`;
}

/** Build a lookup map from preset rows that may carry a custom colour. */
export function buildPresetColorMap(
  presets: Array<{ id: string; code?: string | null; name?: string | null; mappings?: any; specialty_group?: string | null }> | null | undefined,
): Map<string, string> {
  const map = new Map<string, string>();
  (presets || []).forEach((p) => {
    const grp = specialtyColor(p.specialty_group);
    const override = typeof p.mappings === 'object' && p.mappings && typeof p.mappings.color === 'string'
      ? p.mappings.color
      : null;
    const colour = grp || override || colorForKey(p.id);
    if (p.id) map.set(p.id, colour);
    if (p.code) map.set(`code:${p.code.toLowerCase()}`, colour);
    if (p.name) map.set(`name:${p.name.toLowerCase()}`, colour);
  });
  return map;
}

export type ClinicalColorMap = {
  /** Resolve a colour for a given finding-code / preset-id / procedure-name. */
  forCode: (code?: string | null) => string;
  forPresetId: (id?: string | null) => string;
  forName: (name?: string | null) => string;
};

export function makeColorMap(presetColors: Map<string, string>): ClinicalColorMap {
  return {
    forCode: (code) => {
      if (!code) return 'hsl(var(--muted-foreground))';
      const preset = presetColors.get(`code:${code.toLowerCase()}`);
      if (preset) return preset;
      const specialty = specialtyColor(specialtyFromCode(code));
      if (specialty) return specialty;
      return colorForKey(code);
    },
    forPresetId: (id) => {
      if (!id) return 'hsl(var(--muted-foreground))';
      return presetColors.get(id) || colorForKey(id);
    },
    forName: (name) => {
      if (!name) return 'hsl(var(--muted-foreground))';
      const preset = presetColors.get(`name:${name.toLowerCase()}`);
      if (preset) return preset;
      const specialty = specialtyColor(specialtyFromName(name));
      if (specialty) return specialty;
      return colorForKey(name);
    },
  };
}