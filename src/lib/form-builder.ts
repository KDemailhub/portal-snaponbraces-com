/**
 * Form Builder shared types + normalizer.
 *
 * Shape stored in `presets.fields` (jsonb). Two levels:
 *   • Section  — renamable container with its own title
 *   • Element  — input / media / clinical widget inside a section
 *
 * Backward compatible: legacy flat `[{type,label,...}]` arrays from older
 * presets are normalized on read into a single section per element so
 * existing plan presets, consent templates, and request types keep
 * rendering unchanged. The new builder writes the section-shaped form.
 */

export type BuilderKind = 'plan' | 'consent' | 'request' | 'note';

/** All element types the builder can place inside a section. */
export type BuilderElementType =
  // Form primitives
  | 'single_line'      // <input type=text>
  | 'multi_line'       // <textarea>
  | 'wysiwyg'          // rich text
  | 'number'
  | 'date'
  | 'dropdown'
  | 'radio'            // single-choice
  | 'checkbox'         // single or multi (see allow_multiple)
  | 'yes_no'
  // Media
  | 'image'
  | 'gallery'
  | 'video'
  | 'audio'
  | 'pdf_doc'
  | 'html_doc'
  | 'file'
  // Tables
  | 'table'
  | 'key_value_table'
  // Clinical specials (existing components, just relocatable)
  | 'tooth_chart'
  | 'feasibility'
  | 'cephalometric'
  | 'model_analysis'
  | 'notes'
  | 'ipr_only'         // IPR chart only
  | 'movement_only'    // Movement chart parser only
  | 'ipr_combined'     // Combined IPR + Movement parser
  // Embedded external viewer (URL kept hidden from viewers)
  | 'embed_url'
  // Consent
  | 'signature'
  // Back-compat legacy aliases (still rendered for old data)
  | 'text' | 'textarea' | 'ipr_data' | 'tooth_movement';

export interface VisibleWhen {
  element_id: string;
  equals: string | number | boolean;
}

export interface BuilderElement {
  id: string;
  kind: 'element';
  type: BuilderElementType;
  label: string;
  description?: string;
  required?: boolean;
  options?: string[];
  /** For checkbox: allow multiple selections. */
  allow_multiple?: boolean;
  /** Min/max for number, checkbox count, etc. */
  min?: number;
  max?: number;
  /** Link this element to a Service/Item preset (used by billing wiring). */
  linked_service_preset_id?: string;
  linked_plan_preset_id?: string;
  fee?: number;
  /** Conditional visibility. */
  visible_when?: VisibleWhen;
  /** Arbitrary element-specific config bag. */
  config?: Record<string, unknown>;
}

export interface BuilderSection {
  id: string;
  kind: 'section';
  title: string;
  description?: string;
  collapsed?: boolean;
  elements: BuilderElement[];
}

export type BuilderNode = BuilderSection | BuilderElement;

/** Read `presets.fields` as a section-tree, regardless of legacy shape. */
export function normalizeFields(raw: unknown): BuilderSection[] {
  if (!Array.isArray(raw)) return [];
  // Detect new shape: at least one node has kind:'section'.
  const hasSections = raw.some(
    (n) => n && typeof n === 'object' && (n as any).kind === 'section'
  );
  if (hasSections) {
    return (raw as any[])
      .filter((n) => n && typeof n === 'object' && n.kind === 'section')
      .map((s) => ({
        id: String(s.id || cryptoId()),
        kind: 'section',
        title: String(s.title ?? s.label ?? 'Section'),
        description: s.description,
        collapsed: !!s.collapsed,
        elements: Array.isArray(s.elements)
          ? s.elements.map(normalizeElement)
          : [],
      }));
  }
  // Legacy flat shape — clinical elements are grouped under their category
  // section (Feasibility, Images, Analysis, Simulation, Table…) so element
  // labels become sub-sections, never top-level tabs. Other elements keep a
  // single-element section titled by their label.
  const grouped = new Map<string, BuilderSection>();
  const out: BuilderSection[] = [];
  for (const f of raw as any[]) {
    if (!f || typeof f !== 'object') continue;
    const el = normalizeElement(f);
    const cat = LEGACY_CATEGORY[el.type];
    if (cat) {
      let sec = grouped.get(cat);
      if (!sec) {
        sec = { id: `sec_cat_${cat.toLowerCase().replace(/\s+/g, '_')}`, kind: 'section', title: cat, elements: [] };
        grouped.set(cat, sec);
      }
      sec.elements.push(el);
    } else {
      out.push({ id: `sec_${el.id}`, kind: 'section', title: el.label, elements: [el] });
    }
  }
  const ordered = LEGACY_CATEGORY_ORDER.map((c) => grouped.get(c)).filter(Boolean) as BuilderSection[];
  return [...ordered, ...out];
}

/** Category section for legacy flat clinical elements. */
export const LEGACY_CATEGORY: Partial<Record<string, string>> = {
  feasibility: 'Feasibility',
  ipr_data: 'IPR Data', ipr_only: 'IPR Data', ipr_combined: 'IPR Data',
  tooth_movement: 'Tooth Movement', movement_only: 'Tooth Movement',
  image: 'Images', images: 'Images', gallery: 'Images',
  model_analysis: 'Analysis', cephalometric: 'Analysis',
  video: 'Simulation',
  table: 'Table', key_value_table: 'Table',
};
const LEGACY_CATEGORY_ORDER = ['Feasibility', 'IPR Data', 'Tooth Movement', 'Images', 'Analysis', 'Simulation', 'Table'];

function normalizeElement(f: any): BuilderElement {
  return {
    id: String(f.id || cryptoId()),
    kind: 'element',
    type: (f.type || 'single_line') as BuilderElementType,
    label: String(f.label ?? ''),
    description: f.description,
    required: !!f.required,
    options: Array.isArray(f.options) ? f.options.map(String) : undefined,
    allow_multiple: f.allow_multiple,
    min: typeof f.min === 'number' ? f.min : undefined,
    max: typeof f.max === 'number' ? f.max : undefined,
    linked_service_preset_id: f.linked_service_preset_id ?? f.linked_work_order_id ?? undefined,
    linked_plan_preset_id: f.linked_plan_preset_id,
    fee: typeof f.fee === 'number' ? f.fee : undefined,
    visible_when: f.visible_when,
    config: f.config,
  };
}

/** Flatten a section-tree into the legacy flat element list (for old call sites). */
export function flattenForLegacy(sections: BuilderSection[]): Array<Record<string, unknown>> {
  const out: Array<Record<string, unknown>> = [];
  for (const [sectionIndex, s] of sections.entries()) {
    for (const [elementIndex, el] of s.elements.entries()) {
      out.push({ ...el, section_id: s.id, section_title: s.title, section_sort_order: sectionIndex, element_sort_order: elementIndex });
    }
  }
  return out;
}

function cryptoId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return `id_${Math.random().toString(36).slice(2, 10)}`;
}

/** Default element palette grouped for the Add-Element menu. */
export const ELEMENT_PALETTE: Record<string, Array<{ type: BuilderElementType; label: string; icon?: string }>> = {
  Form: [
    { type: 'single_line', label: 'Single line text', icon: '📝' },
    { type: 'multi_line', label: 'Multi line text', icon: '📄' },
    { type: 'wysiwyg', label: 'Rich text (WYSIWYG)', icon: '🅰️' },
    { type: 'number', label: 'Number', icon: '🔢' },
    { type: 'date', label: 'Date', icon: '📅' },
    { type: 'dropdown', label: 'Dropdown', icon: '⬇️' },
    { type: 'radio', label: 'Radio (single choice)', icon: '🔘' },
    { type: 'checkbox', label: 'Checkbox (one or many)', icon: '☑️' },
    { type: 'yes_no', label: 'Yes / No', icon: '✅' },
  ],
  Media: [
    { type: 'image', label: 'Image', icon: '🖼️' },
    { type: 'gallery', label: 'Image gallery', icon: '🖼️' },
    { type: 'video', label: 'Video', icon: '🎥' },
    { type: 'audio', label: 'Audio', icon: '🎙️' },
    { type: 'pdf_doc', label: 'PDF document', icon: '📄' },
    { type: 'html_doc', label: 'HTML document', icon: '🌐' },
    { type: 'file', label: 'File attachment', icon: '📎' },
  ],
  Tables: [
    { type: 'table', label: 'Table', icon: '🧮' },
    { type: 'key_value_table', label: 'Key / value table', icon: '🗂️' },
  ],
  Embedded: [
    { type: 'embed_url', label: 'Embedded viewer (hidden link)', icon: '🖥️' },
  ],
  Clinical: [
    { type: 'tooth_chart', label: 'Dental / Palmer chart', icon: '🦷' },
    { type: 'ipr_only', label: 'IPR chart only', icon: '📊' },
    { type: 'movement_only', label: 'Movement chart parser only', icon: '🦷' },
    { type: 'ipr_combined', label: 'Combined IPR + Movement parser', icon: '🔀' },
    { type: 'feasibility', label: 'Feasibility', icon: '🔬' },
    { type: 'cephalometric', label: 'Cephalometric', icon: '📏' },
    { type: 'model_analysis', label: 'Model analysis', icon: '📐' },
    { type: 'notes', label: 'Notes', icon: '📝' },
  ],
  Consent: [
    { type: 'signature', label: 'Signature', icon: '✍️' },
  ],
};

/** Suggested section starter templates — title is just a default and can be renamed. */
export const SECTION_TEMPLATES: Array<{ title: string; elements: BuilderElementType[] }> = [
  { title: 'Feasibility', elements: ['feasibility', 'wysiwyg'] },
  { title: 'IPR', elements: ['ipr_only'] },
  { title: 'Movement', elements: ['movement_only'] },
  { title: 'Combined IPR + Movement', elements: ['ipr_combined'] },
  { title: 'Cephalometric Analysis', elements: ['cephalometric'] },
  { title: 'Model Analysis', elements: ['model_analysis'] },
  { title: 'Photos', elements: ['gallery'] },
  { title: 'Notes', elements: ['wysiwyg'] },
];

/** Which element groups are valid for each builder kind. */
export function paletteFor(kind: BuilderKind): string[] {
  switch (kind) {
    case 'plan': return ['Form', 'Media', 'Tables', 'Embedded', 'Clinical'];
    case 'note': return ['Form', 'Media', 'Tables', 'Clinical'];
    case 'consent': return ['Form', 'Media', 'Tables', 'Consent'];
    case 'request': return ['Form', 'Media', 'Tables', 'Clinical'];
  }
}