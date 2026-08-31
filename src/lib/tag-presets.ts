// Clinical tag presets for orthodontic media tagging
export interface TagPresetCategory {
  label: string;
  tags: string[];
}

export const CLINICAL_TAG_PRESETS: TagPresetCategory[] = [
  {
    label: 'Intraoral',
    tags: ['Intraoral Frontal', 'Right Buccal', 'Left Buccal', 'Upper Occlusal', 'Lower Occlusal'],
  },
  {
    label: 'Extraoral',
    tags: ['Extraoral Frontal', 'Extraoral Lateral', 'Extraoral Oblique', 'Smiling'],
  },
  {
    label: '3D / STL',
    tags: ['3D Upper', '3D Lower', '3D Bite'],
  },
  {
    label: 'Radiograph',
    tags: ['Panoramic', 'Cephalometric', 'CBCT', 'Periapical'],
  },
  {
    label: 'Stage',
    tags: ['Before', 'Progress', 'After'],
  },
  {
    label: 'General',
    tags: ['Document', 'Report', 'Consent Form', 'Other'],
  },
];

// Identifiers used by the thumbnail resolver — kept in priority order.
export const THUMBNAIL_FALLBACK_TAGS = [
  // 1. Extraoral frontal wins, then any other extraoral view…
  'Extraoral Frontal',
  'Extraoral Lateral',
  'Extraoral Oblique',
  'Smiling',
  // …then clinical stand-ins, before falling back to "any image".
  'Lateral Cephalogram',
  'Cephalometric',
  'Intraoral Frontal',
];

/** Known auto-generated system tag names the app writes on ingestion. */
const SYSTEM_TAG_NAMES = new Set([
  'plan', 'plan-section', 'patient-upload', 'companion-link',
  'clinical-voice', 'case-request', 'case_request', 'reconciliation',
  'phase', 'phase-section', 'voice-note', 'voice_note',
]);

/**
 * Detect "system" / auto-generated tags that are noise for non-admins
 * in the Global Assets tag picker (display ids, internal scopes, UUIDs).
 */
export function isSystemTag(tag: string): boolean {
  if (!tag) return false;
  const t = tag.trim();
  // UUID
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(t)) return true;
  // Conventional internal prefixes (display ids).
  if (/^(PT|CA|PL|PH|INV|RCT|JRN|JOB|LOT|VO|SHP|EXP|TASK|CONS|REQ)[-_:][A-Z0-9-]+$/i.test(t)) return true;
  // Anything starting with sys: / internal: / id:
  if (/^(sys|internal|id|ref|uuid|scope|sha|sha1|sha256|md5|hash|plan|phase|case|patient|companion|voice|section|inv|invoice|receipt|job|lot|shipment|expense|task|consent|request|rct|exp|jrn|ph|pt|pl|ca|cons|req|shp|vo)[:=]/i.test(t)) return true;
  // 16+ char hex strings
  if (/^[0-9a-f]{16,}$/i.test(t)) return true;
  // Known auto-tag slugs.
  if (SYSTEM_TAG_NAMES.has(t.toLowerCase())) return true;
  return false;
}

/** Flat list of all default preset tag names */
export const ALL_PRESET_TAGS: string[] = CLINICAL_TAG_PRESETS.flatMap(c => c.tags);

/** Merge preset tags with any admin-created custom tags from the presets table */
export function mergeWithCustomTags(customTags: string[]): TagPresetCategory[] {
  const existingFlat = new Set(ALL_PRESET_TAGS.map(t => t.toLowerCase()));
  const extras = customTags.filter(t => !existingFlat.has(t.toLowerCase()));
  if (extras.length === 0) return CLINICAL_TAG_PRESETS;
  return [
    ...CLINICAL_TAG_PRESETS,
    { label: 'Custom', tags: extras },
  ];
}
