import DOMPurify from 'dompurify';

/**
 * Sanitise rich-text HTML before rendering with dangerouslySetInnerHTML.
 * Used for consent forms, plan rich text, and any staff/patient-authored content
 * that may end up rendered inside public share links.
 */
export function sanitizeHtml(html: string | null | undefined): string {
  if (!html) return '';
  return DOMPurify.sanitize(html, {
    USE_PROFILES: { html: true },
    // Strip event handlers and inline scripts; keep typical formatting.
    FORBID_TAGS: ['script', 'style', 'iframe', 'object', 'embed', 'form'],
    FORBID_ATTR: ['onerror', 'onload', 'onclick', 'onmouseover', 'onfocus', 'onblur'],
  });
}

/**
 * Sanitise inline SVG markup (e.g. cephalometric tracings) before rendering.
 * Allows SVG profile but strips scripts and event handlers.
 */
export function sanitizeSvg(svg: string | null | undefined): string {
  if (!svg) return '';
  return DOMPurify.sanitize(svg, {
    USE_PROFILES: { svg: true, svgFilters: true },
    FORBID_TAGS: ['script', 'foreignObject'],
    FORBID_ATTR: ['onerror', 'onload', 'onclick'],
  });
}
