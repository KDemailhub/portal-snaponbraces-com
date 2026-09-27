/**
 * kb-governance — shared vocabulary for the governed Knowledge Base.
 *
 * Three kinds of knowledge exist in this application and they are deliberately
 * NOT interchangeable:
 *
 *  1. Knowledge Base documents (this file) — approved, citable reference
 *     material. Answerable only when published, effective, not archived and
 *     not superseded, and only for the use it was approved for.
 *  2. Terminology (`kb_lexicon`) — spelling and spoken variants used to repair
 *     dictation. Never returned as a citation.
 *  3. Internal guidance (`kb_internal_guidance`) — prompt/extraction/safety
 *     instructions. Never citable, never listed to ordinary users, and
 *     restricted to platform administrators.
 *
 * Client-safe: constants and types only, no server imports.
 */

/** What the document IS. */
export const KB_CONTENT_TYPES = [
  { value: 'reference', label: 'Reference' },
  { value: 'user_guide', label: 'User guide' },
  { value: 'policy', label: 'SOP / policy' },
  { value: 'clinical_reference', label: 'Clinical reference' },
  { value: 'help', label: 'Navigation / help' },
] as const;
export type KbContentType = (typeof KB_CONTENT_TYPES)[number]['value'];

/** What the document may be USED for. Every consumer must ask for one. */
export const KB_USES = [
  { value: 'reference_answer', label: 'Knowledge answers' },
  { value: 'clinical_reference', label: 'Clinical references' },
] as const;
export type KbUse = (typeof KB_USES)[number]['value'];

export const KB_PUBLICATION_STATES = [
  { value: 'draft', label: 'Draft' },
  { value: 'submitted', label: 'Submitted for review' },
  { value: 'approved', label: 'Approved' },
  { value: 'published', label: 'Published' },
  { value: 'rejected', label: 'Changes requested' },
  { value: 'superseded', label: 'Superseded' },
  { value: 'archived', label: 'Archived' },
] as const;
export type KbPublicationState = (typeof KB_PUBLICATION_STATES)[number]['value'];

export const KB_SCOPES = [
  { value: 'role', label: 'Chosen roles' },
  { value: 'org', label: 'One organisation' },
  { value: 'public', label: 'Everyone signed in' },
] as const;

export const KB_REGIONS = [
  'global', 'india', 'kenya', 'tanzania', 'uganda', 'rwanda', 'ethiopia',
] as const;

export const KB_GUIDANCE_KINDS = [
  { value: 'prompt', label: 'Prompt instruction' },
  { value: 'extraction', label: 'Extraction rule' },
  { value: 'classification', label: 'Classification rule' },
  { value: 'transcript_repair', label: 'Transcript repair rule' },
  { value: 'safety', label: 'Safety constraint' },
  { value: 'routing', label: 'Routing instruction' },
  { value: 'model_behaviour', label: 'Model behaviour' },
] as const;
export type KbGuidanceKind = (typeof KB_GUIDANCE_KINDS)[number]['value'];

export const KB_SOURCE_BUCKET = 'kb-assets';

export function kbStateLabel(state: string | null | undefined): string {
  return KB_PUBLICATION_STATES.find((s) => s.value === state)?.label ?? 'Draft';
}

export function kbUseLabel(use: string): string {
  return KB_USES.find((u) => u.value === use)?.label ?? use.replace(/_/g, ' ');
}

export function kbContentTypeLabel(t: string | null | undefined): string {
  return KB_CONTENT_TYPES.find((c) => c.value === t)?.label ?? 'Reference';
}

/** A document is answerable only in this exact condition. */
export function kbIsLive(doc: {
  publication_state?: string | null;
  status?: string | null;
  archived_at?: string | null;
  superseded_by?: string | null;
  effective_from?: string | null;
}): boolean {
  if (doc.publication_state !== 'published') return false;
  if (doc.status !== 'ready') return false;
  if (doc.archived_at) return false;
  if (doc.superseded_by) return false;
  if (doc.effective_from && doc.effective_from > new Date().toISOString().slice(0, 10)) return false;
  return true;
}

/** Review warning shown in the library and beside citations. */
export function kbReviewWarning(reviewDue: string | null | undefined): string | null {
  if (!reviewDue) return null;
  const due = new Date(`${reviewDue}T00:00:00Z`).getTime();
  if (Number.isNaN(due)) return null;
  const days = Math.floor((due - Date.now()) / 86_400_000);
  if (days < 0) return `Review overdue by ${Math.abs(days)} day${Math.abs(days) === 1 ? '' : 's'}`;
  if (days <= 30) return `Review due in ${days} day${days === 1 ? '' : 's'}`;
  return null;
}

export interface KbCitation {
  n: number;
  doc_id: string;
  chunk_id: string;
  title: string;
  version: string;
  section: number | null;
  content_type: string;
  effective_from: string | null;
  review_due: string | null;
  review_warning: string | null;
  owner_user_id: string | null;
  score: number;
  match: 'semantic' | 'keyword';
}
