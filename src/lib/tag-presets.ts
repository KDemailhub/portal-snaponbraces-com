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
    label: 'General',
    tags: ['Document', 'Report', 'Consent Form', 'Other'],
  },
];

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
