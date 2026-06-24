/**
 * BuilderForm — shared, presentational renderer for `BuilderSection[]`.
 *
 * Drives the preview pane in Consent / Plan / Request editors, the
 * fill-out UI inside ConsentGenerateDialog, and (via render-form-html)
 * the print + standalone-HTML export path. Pure UI, no Supabase.
 */
import { useMemo } from 'react';
import { normalizeFields, type BuilderElement, type BuilderSection } from '@/lib/form-builder';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Checkbox } from '@/components/ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { sanitizeHtml } from '@/lib/sanitize';

export type BuilderFormMode = 'preview' | 'fill' | 'print';

export interface BuilderFormProps {
  sections: unknown; // accepts raw fields or BuilderSection[]
  mode?: BuilderFormMode;
  /** Element id → value. */
  values?: Record<string, unknown>;
  onChange?: (next: Record<string, unknown>) => void;
  /** Sample values used in preview mode when `values` is missing. */
  sampleValues?: Record<string, unknown>;
  className?: string;
  emptyHint?: string;
}

export default function BuilderForm({
  sections,
  mode = 'preview',
  values,
  onChange,
  sampleValues,
  className,
  emptyHint = 'No structured form sections yet — add some on the left to see them here.',
}: BuilderFormProps) {
  const normalized: BuilderSection[] = useMemo(() => normalizeFields(sections), [sections]);
  const readOnly = mode !== 'fill';
  const effective = mode === 'preview' && !values ? (sampleValues ?? {}) : (values ?? {});

  const setValue = (id: string, v: unknown) => {
    if (!onChange) return;
    onChange({ ...(values ?? {}), [id]: v });
  };

  const isVisible = (el: BuilderElement): boolean => {
    if (!el.visible_when) return true;
    const v = effective[el.visible_when.element_id];
    const expected = el.visible_when.equals;
    if (typeof expected === 'string') return String(v ?? '').trim().toLowerCase() === expected.trim().toLowerCase();
    return v === expected;
  };

  if (normalized.length === 0) {
    return (
      <p className={['text-[11px] text-muted-foreground italic border border-dashed rounded p-3 text-center', className].filter(Boolean).join(' ')}>
        {emptyHint}
      </p>
    );
  }

  return (
    <div className={['space-y-3', className].filter(Boolean).join(' ')}>
      {normalized.map((section) => (
        <div key={section.id} className="rounded-lg border border-border bg-card">
          <div className="px-3 py-2 border-b border-border/50 flex items-center justify-between gap-2">
            <h4 className="text-sm font-semibold truncate">{section.title}</h4>
            {readOnly && <Badge variant="outline" className="text-[10px]">{mode === 'preview' ? 'Preview' : 'Print'}</Badge>}
          </div>
          <div className="p-3 space-y-3">
            {section.elements.length === 0 && (
              <p className="text-[11px] text-muted-foreground italic">No elements in this section.</p>
            )}
            {section.elements.filter(isVisible).map((el) => (
              <ElementView
                key={el.id}
                element={el}
                value={effective[el.id]}
                onChange={(v) => setValue(el.id, v)}
                readOnly={readOnly}
              />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

interface ElementViewProps {
  element: BuilderElement;
  value: unknown;
  onChange: (v: unknown) => void;
  readOnly: boolean;
}

function ElementView({ element, value, onChange, readOnly }: ElementViewProps) {
  const label = (
    <Label className="text-xs font-medium flex items-center gap-1">
      {element.label || '(unnamed)'}
      {element.required && <span className="text-destructive">*</span>}
    </Label>
  );
  const help = element.description
    ? <p className="text-[10px] text-muted-foreground">{element.description}</p>
    : null;
  const v = value as any;

  const wrap = (control: React.ReactNode) => (
    <div className="space-y-1">
      {label}
      {control}
      {help}
    </div>
  );

  switch (element.type) {
    case 'single_line':
    case 'text':
      return wrap(<Input className="h-8 text-xs" disabled={readOnly} value={v ?? ''} onChange={(e) => onChange(e.target.value)} />);
    case 'multi_line':
    case 'textarea':
    case 'notes':
      return wrap(<Textarea rows={3} className="text-xs" disabled={readOnly} value={v ?? ''} onChange={(e) => onChange(e.target.value)} />);
    case 'wysiwyg':
      return wrap(
        readOnly
          ? <div className="prose prose-sm max-w-none border rounded p-2 bg-white text-black min-h-[60px] text-xs" dangerouslySetInnerHTML={{ __html: sanitizeHtml(String(v ?? '<em class=\"text-muted-foreground\">Rich text</em>')) }} />
          : <Textarea rows={4} className="text-xs font-mono" value={v ?? ''} onChange={(e) => onChange(e.target.value)} placeholder="<p>Rich text (HTML)</p>" />
      );
    case 'number':
      return wrap(<Input type="number" className="h-8 text-xs" min={element.min} max={element.max} disabled={readOnly} value={v ?? ''} onChange={(e) => onChange(e.target.value === '' ? '' : Number(e.target.value))} />);
    case 'date':
      return wrap(<Input type="date" className="h-8 text-xs" disabled={readOnly} value={v ?? ''} onChange={(e) => onChange(e.target.value)} />);
    case 'dropdown': {
      const opts = element.options || [];
      return wrap(
        <Select value={String(v ?? '')} onValueChange={(nv) => !readOnly && onChange(nv)} disabled={readOnly}>
          <SelectTrigger className="h-8 text-xs"><SelectValue placeholder="Choose…" /></SelectTrigger>
          <SelectContent>
            {opts.map((o) => <SelectItem key={o} value={o}>{o}</SelectItem>)}
          </SelectContent>
        </Select>
      );
    }
    case 'radio': {
      const opts = element.options || [];
      return wrap(
        <RadioGroup value={String(v ?? '')} onValueChange={(nv) => !readOnly && onChange(nv)} className="flex flex-wrap gap-3">
          {opts.map((o) => (
            <label key={o} className="flex items-center gap-1.5 text-xs">
              <RadioGroupItem value={o} disabled={readOnly} /> {o}
            </label>
          ))}
        </RadioGroup>
      );
    }
    case 'yes_no':
      return wrap(
        <RadioGroup value={String(v ?? '')} onValueChange={(nv) => !readOnly && onChange(nv)} className="flex gap-4">
          {['Yes', 'No'].map((o) => (
            <label key={o} className="flex items-center gap-1.5 text-xs">
              <RadioGroupItem value={o} disabled={readOnly} /> {o}
            </label>
          ))}
        </RadioGroup>
      );
    case 'checkbox': {
      const opts = element.options || [];
      const multi = element.allow_multiple ?? opts.length > 1;
      if (!multi) {
        return wrap(
          <label className="flex items-center gap-1.5 text-xs">
            <Checkbox checked={!!v} disabled={readOnly} onCheckedChange={(nv) => onChange(!!nv)} />
            <span>{opts[0] || 'Confirm'}</span>
          </label>
        );
      }
      const arr: string[] = Array.isArray(v) ? v.map(String) : [];
      return wrap(
        <div className="flex flex-wrap gap-3">
          {opts.map((o) => (
            <label key={o} className="flex items-center gap-1.5 text-xs">
              <Checkbox
                checked={arr.includes(o)}
                disabled={readOnly}
                onCheckedChange={(nv) => {
                  if (readOnly) return;
                  const next = nv ? Array.from(new Set([...arr, o])) : arr.filter((x) => x !== o);
                  onChange(next);
                }}
              />
              {o}
            </label>
          ))}
        </div>
      );
    }
    case 'signature':
      return wrap(
        <div className="border rounded bg-white text-black h-20 flex items-end px-2 pb-1">
          <span className="text-[10px] text-muted-foreground">Signature — sign on the printed copy or upload an image.</span>
        </div>
      );
    case 'image':
    case 'gallery':
    case 'video':
    case 'audio':
    case 'pdf_doc':
    case 'html_doc':
    case 'file':
      return wrap(
        <div className="border border-dashed rounded p-3 text-[11px] text-muted-foreground bg-muted/20">
          {prettyMediaLabel(element.type)} — uploaded inside the project workspace.
        </div>
      );
    case 'table':
    case 'key_value_table':
      return wrap(
        <div className="border border-dashed rounded p-3 text-[11px] text-muted-foreground bg-muted/20">
          {element.type === 'table' ? 'Table' : 'Key / value table'} — editable on the live project page.
        </div>
      );
    case 'tooth_chart':
    case 'feasibility':
    case 'cephalometric':
    case 'model_analysis':
    case 'ipr_only':
    case 'movement_only':
    case 'ipr_combined':
    case 'ipr_data':
    case 'tooth_movement':
      return wrap(
        <div className="border border-dashed rounded p-3 text-[11px] text-muted-foreground bg-muted/20">
          Clinical widget — fully editable inside the patient/plan workspace.
        </div>
      );
    default:
      return wrap(<Input className="h-8 text-xs" disabled={readOnly} value={v ?? ''} onChange={(e) => onChange(e.target.value)} />);
  }
}

function prettyMediaLabel(t: string): string {
  switch (t) {
    case 'image': return 'Image';
    case 'gallery': return 'Image gallery';
    case 'video': return 'Video';
    case 'audio': return 'Audio';
    case 'pdf_doc': return 'PDF document';
    case 'html_doc': return 'HTML document';
    case 'file': return 'File attachment';
    default: return 'Attachment';
  }
}