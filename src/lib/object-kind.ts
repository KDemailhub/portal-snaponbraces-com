/**
 * The four object kinds a name can belong to.
 *
 * Two of them are habitually given the SAME name — an organisation (a tenant
 * with its own logins) and a record (the clinic / lab / company / vendor work
 * is booked to). Nothing in the database stops that, and nothing on screen
 * used to say which one you were looking at. This is the single vocabulary
 * every surface uses, so a name is never ambiguous again.
 */
export type ObjectKind = 'organisation' | 'record' | 'person' | 'circle';

export const OBJECT_KIND_LABEL: Record<ObjectKind, string> = {
  organisation: 'Organisation',
  record: 'Record',
  person: 'Person',
  circle: 'Circle',
};

/** One plain sentence per kind — used in tooltips, never jargon. */
export const OBJECT_KIND_MEANING: Record<ObjectKind, string> = {
  organisation: 'A tenant — it has its own people and logins.',
  record: 'A place work is booked to — a clinic, lab, company or vendor.',
  person: 'A login — somebody who signs in.',
  circle: 'A group that shares tools and documents.',
};

/**
 * Records keep their own type word so a lab is never mistaken for a clinic.
 * Anything else falls back to the generic kind label.
 */
export function kindTagText(kind: ObjectKind, subtype?: string | null): string {
  if (kind === 'record' && subtype) {
    const word = subtype.replace(/_/g, ' ').trim();
    return word.charAt(0).toUpperCase() + word.slice(1);
  }
  return OBJECT_KIND_LABEL[kind];
}
