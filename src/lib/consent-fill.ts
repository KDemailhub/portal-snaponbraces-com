/**
 * consent-fill — turns the answers typed into a consent's structured fields
 * into placeholder values, so a template can mix two kinds of blank:
 *
 *   {{patient_name}}          → filled automatically from the project
 *   {{fill.treatment_years}}  → filled by whoever prepares the form
 *
 * A fill token is the element's label, lower-cased with non-letters collapsed
 * to underscores: "Estimated treatment duration (years)" →
 * {{fill.estimated_treatment_duration_years}}. Unanswered fills print as a
 * blank line so the form can still be completed by hand.
 */
import { normalizeFields, type BuilderSection } from '@/lib/form-builder';

export const FILL_PREFIX = 'fill.';
/** Printed in place of an unanswered fill so the paper form keeps its blank. */
export const BLANK = '__________';

export function fillToken(label: string): string {
  return String(label || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

/** All fill tokens a template offers, in section order. */
export function fillTokensOf(fields: unknown): { token: string; label: string; section: string }[] {
  const sections: BuilderSection[] = normalizeFields(fields);
  const out: { token: string; label: string; section: string }[] = [];
  for (const s of sections) {
    for (const el of s.elements) {
      const token = fillToken(el.label);
      if (token) out.push({ token, label: el.label, section: s.title });
    }
  }
  return out;
}

/**
 * Map of `fill.<token>` → text, built from the element answers. Every token the
 * template offers is present, so an unanswered one renders as a blank line
 * instead of disappearing.
 */
export function buildFillValues(fields: unknown, responses: Record<string, unknown>): Record<string, string> {
  const sections: BuilderSection[] = normalizeFields(fields);
  const values: Record<string, string> = {};
  for (const s of sections) {
    for (const el of s.elements) {
      const token = fillToken(el.label);
      if (!token) continue;
      const raw = responses?.[el.id];
      const text = Array.isArray(raw) ? raw.filter(Boolean).join(', ') : raw == null ? '' : String(raw);
      values[`${FILL_PREFIX}${token}`] = text.trim() ? text.trim() : BLANK;
    }
  }
  return values;
}

/** True when the html still contains at least one unanswered fill blank. */
export function hasUnfilledBlanks(html: string): boolean {
  return html.includes(BLANK);
}
