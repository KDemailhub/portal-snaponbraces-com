/**
 * clinical-color-map — shared colour source for the Clinical Tooth Chart.
 *
 * Goal: every finding (ICD-10 code) and every chargeable service preset gets a
 * stable, distinguishable colour, used consistently across the chart fill,
 * popover swatches, tooltip dots and the legend.
 *
 * Resolution order for a given key:
 *   1. Explicit colour stored on the preset row (`mappings.color`).
 *   2. Deterministic hash → curated HSL palette.
 *
 * The palette is intentionally semantic-token friendly (HSL strings) so the
 * same value works in light + dark mode and prints cleanly.
 */

const PALETTE: string[] = [
  // Distinct, mid-saturation, mid-lightness HSL hues.
  'hsl(210, 80%, 55%)', // blue
  'hsl(150, 55%, 45%)', // green
  'hsl(280, 60%, 60%)', // purple
  'hsl(30, 85%, 55%)',  // orange
  'hsl(345, 75%, 58%)', // rose
  'hsl(190, 70%, 45%)', // teal
  'hsl(50, 85%, 50%)',  // amber
  'hsl(260, 55%, 60%)', // indigo
  'hsl(120, 45%, 45%)', // forest
  'hsl(15, 80%, 55%)',  // vermilion
  'hsl(330, 55%, 55%)', // magenta
  'hsl(170, 60%, 40%)', // emerald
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
  presets: Array<{ id: string; code?: string | null; name?: string | null; mappings?: any }> | null | undefined,
): Map<string, string> {
  const map = new Map<string, string>();
  (presets || []).forEach((p) => {
    const override = typeof p.mappings === 'object' && p.mappings && typeof p.mappings.color === 'string'
      ? p.mappings.color
      : null;
    const colour = override || colorForKey(p.id);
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
      return presetColors.get(`code:${code.toLowerCase()}`) || colorForKey(code);
    },
    forPresetId: (id) => {
      if (!id) return 'hsl(var(--muted-foreground))';
      return presetColors.get(id) || colorForKey(id);
    },
    forName: (name) => {
      if (!name) return 'hsl(var(--muted-foreground))';
      return presetColors.get(`name:${name.toLowerCase()}`) || colorForKey(name);
    },
  };
}