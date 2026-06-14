/**
 * clinical-labels — small helper to render short human descriptions
 * instead of raw ICD-10 / CDT codes. Code is kept as the `title`
 * attribute so a hover still reveals it for audit / power users.
 *
 * Lookup order:
 *   1. presets list (in-memory, already cached by useClinicalColorMap)
 *   2. clinical_codes catalogue rows (passed in or undefined)
 *   3. fallback string (description supplied by caller, then the code)
 */
export interface LabelLookupSources {
  presetByCode?: Map<string, { name: string; description?: string | null }>;
  codeCatalogue?: Map<string, { description: string }>;
}

export function shortDescribe(
  code: string | null | undefined,
  fallback: string | null | undefined,
  sources?: LabelLookupSources,
): { label: string; title: string } {
  const c = (code || '').trim();
  const key = c.toLowerCase();
  if (key && sources?.presetByCode?.has(key)) {
    const p = sources.presetByCode.get(key)!;
    return { label: p.name, title: c };
  }
  if (key && sources?.codeCatalogue?.has(key)) {
    return { label: sources.codeCatalogue.get(key)!.description, title: c };
  }
  if (fallback && fallback.trim()) return { label: fallback.trim(), title: c || fallback.trim() };
  return { label: c || '—', title: c };
}

export function buildPresetByCode(
  presets: Array<{ name: string; code?: string | null }>,
): Map<string, { name: string }> {
  const m = new Map<string, { name: string }>();
  presets.forEach((p) => {
    if (p.code) m.set(p.code.toLowerCase(), { name: p.name });
  });
  return m;
}
