/**
 * renderFormToHtml — pure HTML serializer for `BuilderSection[]`, used by
 * print windows and the "Download HTML" export. Mirrors BuilderForm's
 * element switch in plain HTML so a printed/exported document looks
 * close to the on-screen preview without React.
 */
import { normalizeFields, type BuilderElement, type BuilderSection } from '@/lib/form-builder';
import { sanitizeHtml } from '@/lib/sanitize';

function escape(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function valueFor(el: BuilderElement, values: Record<string, unknown>): string {
  const v = values[el.id];
  if (v == null || v === '') return '';
  if (Array.isArray(v)) return v.map(String).join(', ');
  return String(v);
}

function isVisible(el: BuilderElement, values: Record<string, unknown>): boolean {
  if (!el.visible_when) return true;
  const cur = values[el.visible_when.element_id];
  const expected = el.visible_when.equals;
  if (typeof expected === 'string') return String(cur ?? '').trim().toLowerCase() === expected.trim().toLowerCase();
  return cur === expected;
}

function renderElement(el: BuilderElement, values: Record<string, unknown>): string {
  const labelHtml = `<div class="bf-label">${escape(el.label || '(unnamed)')}${el.required ? ' <span style="color:#b91c1c">*</span>' : ''}</div>`;
  const helpHtml = el.description ? `<div class="bf-help">${escape(el.description)}</div>` : '';
  const v = valueFor(el, values);

  let control = '';
  switch (el.type) {
    case 'yes_no':
      control = ['Yes', 'No']
        .map((o) => `<span class="bf-opt">${v === o ? '☑' : '☐'} ${escape(o)}</span>`)
        .join(' ');
      break;
    case 'radio':
    case 'dropdown':
      control = (el.options || [])
        .map((o) => `<span class="bf-opt">${v === o ? '☑' : '☐'} ${escape(o)}</span>`)
        .join(' ');
      break;
    case 'checkbox': {
      const opts = el.options || [];
      const multi = el.allow_multiple ?? opts.length > 1;
      if (!multi) {
        control = `<span class="bf-opt">${v ? '☑' : '☐'} ${escape(opts[0] || 'Confirm')}</span>`;
      } else {
        const arr = (values[el.id] as unknown[] | undefined)?.map(String) ?? [];
        control = opts.map((o) => `<span class="bf-opt">${arr.includes(o) ? '☑' : '☐'} ${escape(o)}</span>`).join(' ');
      }
      break;
    }
    case 'multi_line':
    case 'notes':
    case 'textarea':
      control = `<div class="bf-textarea">${v ? escape(v).replace(/\n/g, '<br/>') : '&nbsp;'}</div>`;
      break;
    case 'wysiwyg':
      control = `<div class="bf-rich">${sanitizeHtml(v || '&nbsp;')}</div>`;
      break;
    case 'signature':
      control = `<div class="bf-sig"><div class="bf-sig-line"></div><div class="bf-sig-cap">Signature</div></div>`;
      break;
    case 'image':
    case 'gallery':
    case 'video':
    case 'audio':
    case 'pdf_doc':
    case 'html_doc':
    case 'file':
    case 'table':
    case 'key_value_table':
    case 'tooth_chart':
    case 'feasibility':
    case 'cephalometric':
    case 'model_analysis':
    case 'ipr_only':
    case 'movement_only':
    case 'ipr_combined':
    case 'ipr_data':
    case 'tooth_movement':
      control = `<div class="bf-placeholder">[ ${escape(el.label || 'Attachment')} captured in workspace ]</div>`;
      break;
    default:
      control = `<div class="bf-input">${v ? escape(v) : '&nbsp;'}</div>`;
  }
  return `<div class="bf-field">${labelHtml}${control}${helpHtml}</div>`;
}

export const RENDER_FORM_CSS = `
.bf-wrap{margin-top:18px}
.bf-section{border:1px solid #ddd;border-radius:6px;margin:10px 0;page-break-inside:avoid}
.bf-section-h{background:#f7f7f9;border-bottom:1px solid #e3e3e6;padding:6px 10px;font-weight:600;font-size:12px}
.bf-section-b{padding:10px 12px}
.bf-field{margin:8px 0}
.bf-label{font-size:11px;font-weight:600;color:#222;margin-bottom:2px}
.bf-help{font-size:10px;color:#666;margin-top:2px}
.bf-input,.bf-textarea{border-bottom:1px solid #999;min-height:18px;font-size:11px;padding:1px 2px}
.bf-textarea{min-height:44px;border:1px solid #ccc;border-radius:4px;padding:4px 6px}
.bf-rich{border:1px solid #eee;border-radius:4px;padding:4px 6px;font-size:11px}
.bf-opt{display:inline-block;margin-right:14px;font-size:11px}
.bf-sig{margin-top:10px}
.bf-sig-line{border-bottom:1px solid #333;height:38px}
.bf-sig-cap{font-size:10px;color:#666;margin-top:2px}
.bf-placeholder{font-size:10px;color:#777;font-style:italic;border:1px dashed #ccc;padding:6px;border-radius:4px}
`;

export function renderFormToHtml(sectionsRaw: unknown, values: Record<string, unknown> = {}): string {
  const sections: BuilderSection[] = normalizeFields(sectionsRaw);
  if (sections.length === 0) return '';
  const body = sections
    .map((s) => {
      const els = s.elements.filter((el) => isVisible(el, values)).map((el) => renderElement(el, values)).join('');
      return `<div class="bf-section"><div class="bf-section-h">${escape(s.title || 'Section')}</div><div class="bf-section-b">${els || '<em>(no elements)</em>'}</div></div>`;
    })
    .join('');
  return `<div class="bf-wrap">${body}</div>`;
}

/** Build a fully standalone HTML document for download. */
export function buildStandaloneHtml(opts: {
  title: string;
  bodyHtml: string;
  sections?: unknown;
  values?: Record<string, unknown>;
  brandLine?: string;
}): string {
  const formHtml = renderFormToHtml(opts.sections ?? [], opts.values ?? {});
  return `<!doctype html><html><head><meta charset="utf-8"/><title>${escape(opts.title)}</title>
<style>
@page{size:A4;margin:18mm}
body{font-family:Arial,sans-serif;color:#111;line-height:1.55;max-width:820px;margin:0 auto;padding:8px}
.brand{font-size:11px;color:#666;border-bottom:1px solid #ddd;padding-bottom:6px;margin-bottom:14px;display:flex;justify-content:space-between}
h1,h2,h3{margin:.5em 0}
${RENDER_FORM_CSS}
</style></head><body>
${opts.brandLine ? `<div class="brand"><span>${escape(opts.brandLine)}</span><span>${escape(opts.title)}</span></div>` : ''}
${sanitizeHtml(opts.bodyHtml || '')}
${formHtml}
</body></html>`;
}