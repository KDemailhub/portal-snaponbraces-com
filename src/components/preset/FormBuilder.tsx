/**
 * FormBuilder — true nested Section → Elements builder.
 *
 * Used by Plan Presets, Consent Templates, Request Types and Clinical Note
 * templates. Reads/writes the sectioned shape stored in `presets.fields`
 * (or `consent_templates.fields`); legacy flat shapes are normalized on
 * read via `normalizeFields()` so nothing has to be migrated.
 */
import { useMemo, useState } from 'react';
import {
  BuilderElement,
  BuilderElementType,
  BuilderKind,
  BuilderSection,
  ELEMENT_PALETTE,
  SECTION_TEMPLATES,
  normalizeFields,
  paletteFor,
} from '@/lib/form-builder';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { ChevronDown, ChevronUp, GripVertical, Plus, Trash2, Settings2, Copy } from 'lucide-react';

function uid(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return `id_${Math.random().toString(36).slice(2, 10)}`;
}

interface Props {
  kind: BuilderKind;
  /** Raw value (either legacy flat array or sectioned). */
  value: unknown;
  onChange: (sections: BuilderSection[]) => void;
  className?: string;
}

export default function FormBuilder({ kind, value, onChange, className }: Props) {
  // Controlled: always derive from the parent's value so opening Edit on an
  // existing preset immediately reflects its saved sections/elements.
  const sections = useMemo(() => normalizeFields(value), [value]);
  const groups = paletteFor(kind);

  const commit = (next: BuilderSection[]) => {
    onChange(next);
  };

  const addSection = (template?: typeof SECTION_TEMPLATES[number]) => {
    const section: BuilderSection = {
      id: uid(),
      kind: 'section',
      title: template?.title || 'New section',
      elements: (template?.elements || []).map((t) => makeElement(t)),
    };
    commit([...sections, section]);
  };

  const updateSection = (i: number, patch: Partial<BuilderSection>) => {
    commit(sections.map((s, idx) => (idx === i ? { ...s, ...patch } : s)));
  };
  const removeSection = (i: number) => commit(sections.filter((_, idx) => idx !== i));
  const moveSection = (i: number, dir: -1 | 1) => {
    const j = i + dir;
    if (j < 0 || j >= sections.length) return;
    const next = [...sections];
    [next[i], next[j]] = [next[j], next[i]];
    commit(next);
  };
  const duplicateSection = (i: number) => {
    const src = sections[i];
    const copy: BuilderSection = {
      ...src,
      id: uid(),
      title: `${src.title} (copy)`,
      elements: src.elements.map((e) => ({ ...e, id: uid() })),
    };
    commit([...sections.slice(0, i + 1), copy, ...sections.slice(i + 1)]);
  };

  const addElement = (sectionIdx: number, type: BuilderElementType) => {
    const next = [...sections];
    next[sectionIdx] = {
      ...next[sectionIdx],
      elements: [...next[sectionIdx].elements, makeElement(type)],
    };
    commit(next);
  };
  const updateElement = (sectionIdx: number, elemIdx: number, patch: Partial<BuilderElement>) => {
    const next = [...sections];
    const elements = [...next[sectionIdx].elements];
    elements[elemIdx] = { ...elements[elemIdx], ...patch };
    next[sectionIdx] = { ...next[sectionIdx], elements };
    commit(next);
  };
  const removeElement = (sectionIdx: number, elemIdx: number) => {
    const next = [...sections];
    next[sectionIdx] = {
      ...next[sectionIdx],
      elements: next[sectionIdx].elements.filter((_, i) => i !== elemIdx),
    };
    commit(next);
  };
  const moveElement = (sectionIdx: number, elemIdx: number, dir: -1 | 1) => {
    const elements = [...sections[sectionIdx].elements];
    const j = elemIdx + dir;
    if (j < 0 || j >= elements.length) return;
    [elements[elemIdx], elements[j]] = [elements[j], elements[elemIdx]];
    updateSection(sectionIdx, { elements });
  };

  return (
    <div className={['space-y-3', className].filter(Boolean).join(' ')}>
      {/* Section starter chips */}
      <div className="rounded-lg border border-border/50 bg-muted/30 p-3 space-y-2">
        <div className="flex items-center justify-between">
          <Label className="text-xs font-semibold">Quick-add section</Label>
          <span className="text-[10px] text-muted-foreground">Section names are suggestions — rename freely after adding.</span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {SECTION_TEMPLATES.map((t) => (
            <Badge
              key={t.title}
              variant="outline"
              className="cursor-pointer hover:bg-accent text-xs py-1 gap-1"
              onClick={() => addSection(t)}
            >
              <Plus className="w-2.5 h-2.5" /> {t.title}
            </Badge>
          ))}
          <Badge
            variant="default"
            className="cursor-pointer text-xs py-1 gap-1"
            onClick={() => addSection()}
          >
            <Plus className="w-2.5 h-2.5" /> Blank section
          </Badge>
        </div>
      </div>

      {sections.length === 0 && (
        <p className="text-xs text-muted-foreground text-center py-6 border border-dashed rounded">
          No sections yet — pick a quick-add chip above or start blank.
        </p>
      )}

      {sections.map((section, sIdx) => (
        <div key={section.id} className="rounded-lg border border-border bg-card">
          {/* Section header */}
          <div className="flex items-center gap-2 p-2 border-b border-border/50">
            <GripVertical className="w-4 h-4 text-muted-foreground shrink-0" />
            <Input
              value={section.title}
              onChange={(e) => updateSection(sIdx, { title: e.target.value })}
              placeholder="Section title (rename freely)"
              className="h-8 text-sm font-medium flex-1"
              title="Section title — fully renamable"
            />
            <Button variant="ghost" size="icon" className="h-7 w-7" title="Move up" onClick={() => moveSection(sIdx, -1)}><ChevronUp className="w-3 h-3" /></Button>
            <Button variant="ghost" size="icon" className="h-7 w-7" title="Move down" onClick={() => moveSection(sIdx, 1)}><ChevronDown className="w-3 h-3" /></Button>
            <Button variant="ghost" size="icon" className="h-7 w-7" title="Duplicate" onClick={() => duplicateSection(sIdx)}><Copy className="w-3 h-3" /></Button>
            <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive" title="Remove section" onClick={() => removeSection(sIdx)}><Trash2 className="w-3 h-3" /></Button>
          </div>

          {/* Elements */}
          <div className="p-3 space-y-2">
            {section.elements.length === 0 && (
              <p className="text-[11px] text-muted-foreground italic">No elements yet — add one below.</p>
            )}
            {section.elements.map((el, eIdx) => (
              <ElementRow
                key={el.id}
                element={el}
                allElementsInSection={section.elements}
                onChange={(patch) => updateElement(sIdx, eIdx, patch)}
                onRemove={() => removeElement(sIdx, eIdx)}
                onMoveUp={() => moveElement(sIdx, eIdx, -1)}
                onMoveDown={() => moveElement(sIdx, eIdx, 1)}
              />
            ))}

            {/* Add element popover */}
            <Popover>
              <PopoverTrigger asChild>
                <Button variant="outline" size="sm" className="gap-1 text-xs h-7">
                  <Plus className="w-3 h-3" /> Add element
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-72 p-2" align="start">
                <div className="space-y-2 max-h-[60vh] overflow-y-auto">
                  {groups.map((g) => (
                    <div key={g}>
                      <div className="text-[10px] uppercase tracking-wide text-muted-foreground px-1 py-0.5">{g}</div>
                      <div className="flex flex-wrap gap-1">
                        {ELEMENT_PALETTE[g]?.map((p) => (
                          <button
                            key={p.type}
                            className="text-[11px] px-2 py-1 rounded border border-border hover:bg-accent text-left"
                            onClick={() => addElement(sIdx, p.type)}
                          >
                            {p.icon} {p.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </PopoverContent>
            </Popover>
          </div>
        </div>
      ))}
    </div>
  );
}

function makeElement(type: BuilderElementType): BuilderElement {
  return {
    id: uid(),
    kind: 'element',
    type,
    label: defaultLabel(type),
    required: false,
    options: needsOptions(type) ? ['Option 1', 'Option 2'] : undefined,
  };
}

function defaultLabel(type: BuilderElementType): string {
  const map: Partial<Record<BuilderElementType, string>> = {
    single_line: 'Text',
    multi_line: 'Notes',
    wysiwyg: 'Rich text',
    number: 'Number',
    date: 'Date',
    dropdown: 'Choose one',
    radio: 'Pick one',
    checkbox: 'Select all that apply',
    yes_no: 'Yes / No',
    image: 'Image',
    gallery: 'Photos',
    video: 'Video',
    audio: 'Audio',
    pdf_doc: 'PDF',
    html_doc: 'HTML',
    file: 'Attachment',
    table: 'Table',
    key_value_table: 'Key / value',
    embed_url: 'Embedded viewer',
    tooth_chart: 'Tooth chart',
    feasibility: 'Feasibility',
    cephalometric: 'Cephalometric',
    model_analysis: 'Model analysis',
    notes: 'Notes',
    ipr_only: 'IPR chart',
    movement_only: 'Tooth movement',
    ipr_combined: 'IPR + Movement',
    signature: 'Signature',
  };
  return map[type] || 'Field';
}

function needsOptions(type: BuilderElementType): boolean {
  return type === 'dropdown' || type === 'radio' || type === 'checkbox';
}

interface ElementRowProps {
  element: BuilderElement;
  allElementsInSection: BuilderElement[];
  onChange: (patch: Partial<BuilderElement>) => void;
  onRemove: () => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
}

function ElementRow({ element, allElementsInSection, onChange, onRemove, onMoveUp, onMoveDown }: ElementRowProps) {
  const [open, setOpen] = useState(false);
  const showOptions = needsOptions(element.type);
  const otherElements = allElementsInSection.filter((e) => e.id !== element.id);

  return (
    <div className="rounded border border-border/50 bg-muted/20">
      <div className="flex items-start gap-2 p-2">
        <GripVertical className="w-3 h-3 text-muted-foreground mt-2 shrink-0" />
        <div className="flex-1 grid grid-cols-12 gap-2">
          <Input
            value={element.label}
            onChange={(e) => onChange({ label: e.target.value })}
            placeholder="Element label"
            className="h-7 text-xs col-span-7"
          />
          <Select value={element.type} onValueChange={(v) => onChange({ type: v as BuilderElementType })}>
            <SelectTrigger className="h-7 text-xs col-span-5"><SelectValue /></SelectTrigger>
            <SelectContent className="max-h-80">
              {Object.entries(ELEMENT_PALETTE).map(([group, items]) => (
                <div key={group}>
                  <div className="text-[10px] uppercase tracking-wide text-muted-foreground px-2 pt-1">{group}</div>
                  {items.map((p) => (
                    <SelectItem key={p.type} value={p.type}>{p.icon} {p.label}</SelectItem>
                  ))}
                </div>
              ))}
            </SelectContent>
          </Select>
          {showOptions && (
            <div className="col-span-12">
              <OptionListEditor
                options={element.options || []}
                onChange={(opts) => onChange({ options: opts })}
              />
            </div>
          )}
        </div>
        <div className="flex items-center gap-0.5 mt-0.5">
          <Button variant="ghost" size="icon" className="h-6 w-6" title="Settings" onClick={() => setOpen((o) => !o)}><Settings2 className="w-3 h-3" /></Button>
          <Button variant="ghost" size="icon" className="h-6 w-6" title="Move up" onClick={onMoveUp}><ChevronUp className="w-3 h-3" /></Button>
          <Button variant="ghost" size="icon" className="h-6 w-6" title="Move down" onClick={onMoveDown}><ChevronDown className="w-3 h-3" /></Button>
          <Button variant="ghost" size="icon" className="h-6 w-6 text-destructive" title="Remove" onClick={onRemove}><Trash2 className="w-3 h-3" /></Button>
        </div>
      </div>
      <Collapsible open={open}>
        <CollapsibleContent>
          <div className="px-3 pb-3 pt-1 border-t border-border/50 space-y-2 text-xs">
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-1.5">
                <Switch checked={!!element.required} onCheckedChange={(v) => onChange({ required: v })} />
                <span>Required</span>
              </label>
              {element.type === 'checkbox' && (
                <label className="flex items-center gap-1.5">
                  <Switch checked={!!element.allow_multiple} onCheckedChange={(v) => onChange({ allow_multiple: v })} />
                  <span>Allow multiple</span>
                </label>
              )}
              {(element.type === 'number' || element.type === 'checkbox') && (
                <>
                  <label className="flex items-center gap-1">
                    <span className="text-muted-foreground">Min</span>
                    <Input type="number" value={element.min ?? ''} onChange={(e) => onChange({ min: e.target.value === '' ? undefined : Number(e.target.value) })} className="h-6 w-16 text-xs" />
                  </label>
                  <label className="flex items-center gap-1">
                    <span className="text-muted-foreground">Max</span>
                    <Input type="number" value={element.max ?? ''} onChange={(e) => onChange({ max: e.target.value === '' ? undefined : Number(e.target.value) })} className="h-6 w-16 text-xs" />
                  </label>
                </>
              )}
            </div>
            <div>
              <Label className="text-[10px] text-muted-foreground">Help text</Label>
              <Textarea
                rows={2}
                value={element.description || ''}
                onChange={(e) => onChange({ description: e.target.value })}
                className="text-xs"
              />
            </div>
            {/* Conditional visibility */}
            <div className="grid grid-cols-3 gap-2">
              <div>
                <Label className="text-[10px] text-muted-foreground">Show only when</Label>
                <Select
                  value={element.visible_when?.element_id || '__none__'}
                  onValueChange={(v) => onChange({
                    visible_when: v === '__none__' ? undefined : { element_id: v, equals: element.visible_when?.equals ?? '' },
                  })}
                >
                  <SelectTrigger className="h-7 text-xs"><SelectValue placeholder="Always shown" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">Always shown</SelectItem>
                    {otherElements.map((e) => (
                      <SelectItem key={e.id} value={e.id}>{e.label || '(unnamed)'}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="col-span-2">
                <Label className="text-[10px] text-muted-foreground">Equals</Label>
                <Input
                  className="h-7 text-xs"
                  disabled={!element.visible_when}
                  value={element.visible_when?.equals?.toString() ?? ''}
                  onChange={(e) => onChange({
                    visible_when: element.visible_when
                      ? { ...element.visible_when, equals: e.target.value }
                      : undefined,
                  })}
                  placeholder="e.g. Yes"
                />
              </div>
            </div>
          </div>
        </CollapsibleContent>
      </Collapsible>
    </div>
  );
}

/** Per-row option editor for dropdown / radio / checkbox elements. */
function OptionListEditor({
  options,
  onChange,
}: {
  options: string[];
  onChange: (next: string[]) => void;
}) {
  const [paste, setPaste] = useState(false);
  const [pasteVal, setPasteVal] = useState('');

  const setAt = (i: number, v: string) => {
    const next = [...options];
    next[i] = v;
    onChange(next);
  };
  const removeAt = (i: number) => onChange(options.filter((_, idx) => idx !== i));
  const add = () => onChange([...options, `Option ${options.length + 1}`]);
  const move = (i: number, dir: -1 | 1) => {
    const j = i + dir;
    if (j < 0 || j >= options.length) return;
    const next = [...options];
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
  };
  const applyPaste = () => {
    const parts = pasteVal.split(/[,\n]/).map((s) => s.trim()).filter(Boolean);
    if (parts.length) onChange([...options, ...parts]);
    setPasteVal('');
    setPaste(false);
  };

  return (
    <div className="space-y-1 rounded border border-border/40 bg-background/60 p-1.5">
      <div className="flex items-center justify-between">
        <Label className="text-[10px] text-muted-foreground">Options</Label>
        <button
          type="button"
          className="text-[10px] text-primary hover:underline"
          onClick={() => setPaste((p) => !p)}
        >
          {paste ? 'Cancel paste' : 'Paste comma / lines'}
        </button>
      </div>
      {paste && (
        <div className="flex gap-1">
          <Textarea
            rows={2}
            value={pasteVal}
            onChange={(e) => setPasteVal(e.target.value)}
            placeholder="A, B, C  (or one per line)"
            className="text-xs"
          />
          <Button size="sm" className="h-7 text-xs self-end" onClick={applyPaste}>Append</Button>
        </div>
      )}
      {options.length === 0 && (
        <p className="text-[10px] text-muted-foreground italic px-1">No options yet — add one below.</p>
      )}
      {options.map((opt, i) => (
        <div key={i} className="flex items-center gap-1">
          <Input
            value={opt}
            onChange={(e) => setAt(i, e.target.value)}
            placeholder={`Option ${i + 1}`}
            className="h-7 text-xs flex-1"
          />
          <Button variant="ghost" size="icon" className="h-6 w-6" title="Move up" onClick={() => move(i, -1)}><ChevronUp className="w-3 h-3" /></Button>
          <Button variant="ghost" size="icon" className="h-6 w-6" title="Move down" onClick={() => move(i, 1)}><ChevronDown className="w-3 h-3" /></Button>
          <Button variant="ghost" size="icon" className="h-6 w-6 text-destructive" title="Remove" onClick={() => removeAt(i)}><Trash2 className="w-3 h-3" /></Button>
        </div>
      ))}
      <Button variant="outline" size="sm" className="h-6 text-[11px] gap-1" onClick={add}>
        <Plus className="w-3 h-3" /> Add option
      </Button>
    </div>
  );
}