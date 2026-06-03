import { useEffect, useRef, useState } from 'react';
import DOMPurify from 'dompurify';

interface Props {
  html: string | null | undefined;
  className?: string;
  maxHeight?: number;
}

/**
 * Render a full HTML document (e.g. a Cephalometric report uploaded by the
 * doctor) inside a sandboxed iframe so author CSS cannot bleed into the app
 * shell. Scripts and top-level navigation are disabled by the sandbox.
 */
export default function HtmlDocFrame({ html, className, maxHeight = 1200 }: Props) {
  const ref = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(420);

  // Sanitise once per html change. WHOLE_DOCUMENT preserves <html><head><style>.
  const safeDoc = html ? DOMPurify.sanitize(html, {
    WHOLE_DOCUMENT: true,
    USE_PROFILES: { html: true, svg: true, svgFilters: true },
    FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'form'],
    FORBID_ATTR: ['onerror', 'onload', 'onclick', 'onmouseover', 'onfocus', 'onblur', 'srcdoc'],
    ADD_TAGS: ['svg', 'g', 'path', 'circle', 'rect', 'text', 'line', 'polyline', 'polygon', 'ellipse', 'defs', 'use'],
  }) : '';

  useEffect(() => {
    const iframe = ref.current;
    if (!iframe) return;
    const resize = () => {
      try {
        const doc = iframe.contentDocument;
        if (!doc) return;
        const h = Math.min(maxHeight, Math.max(240, doc.documentElement.scrollHeight + 16));
        setHeight(h);
      } catch { /* cross-origin guard */ }
    };
    iframe.addEventListener('load', resize);
    const t = window.setInterval(resize, 800);
    return () => { iframe.removeEventListener('load', resize); window.clearInterval(t); };
  }, [safeDoc, maxHeight]);

  if (!safeDoc) return null;

  return (
    <iframe
      ref={ref}
      title="Embedded report"
      srcDoc={safeDoc}
      sandbox="allow-same-origin"
      className={className}
      style={{ width: '100%', height, border: '1px solid hsl(var(--border))', borderRadius: 8, background: '#fff' }}
    />
  );
}