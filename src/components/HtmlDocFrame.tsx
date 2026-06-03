import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { ExternalLink, Download } from 'lucide-react';

interface Props {
  /** Inline HTML markup (preferred — renders without a network call). */
  html?: string | null;
  /** Signed URL to an .html file. Used when `html` is not provided. */
  src?: string | null;
  /** Optional download filename for the fallback card. */
  downloadName?: string;
  className?: string;
  maxHeight?: number;
}

/**
 * Render a full HTML document (e.g. a Cephalometric report uploaded by the
 * doctor) inside a sandboxed iframe so author CSS cannot bleed into the app
 * shell. Scripts and top-level navigation are disabled by the sandbox.
 */
export default function HtmlDocFrame({ html, src, downloadName, className, maxHeight = 1200 }: Props) {
  const ref = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(420);
  // Prefer a direct URL embed (raw, untouched HTML) when we have one. Only
  // fall back to inline srcdoc rendering when no URL is available. This
  // matches user intent: an uploaded HTML report should display as-is.
  const [srcMode, setSrcMode] = useState<'inline' | 'src' | 'fallback'>(src ? 'src' : html ? 'inline' : 'fallback');

  // When only a URL is provided, probe it once: if it's not actually HTML
  // (e.g. storage returns a JSON error body), drop to the "Open / Download"
  // fallback instead of rendering a broken iframe.
  useEffect(() => {
    if (!src) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(src, { method: 'GET', headers: { Range: 'bytes=0-511' } });
        if (!res.ok) { if (!cancelled) setSrcMode(html ? 'inline' : 'fallback'); return; }
        const ct = (res.headers.get('content-type') || '').toLowerCase();
        const sample = (await res.text()).slice(0, 256).trimStart().toLowerCase();
        const looksHtml = ct.includes('html') || sample.startsWith('<!doctype') || sample.startsWith('<html') || sample.startsWith('<svg');
        if (!cancelled) setSrcMode(looksHtml ? 'src' : (html ? 'inline' : 'fallback'));
      } catch { if (!cancelled) setSrcMode(html ? 'inline' : 'fallback'); }
    })();
    return () => { cancelled = true; };
  }, [html, src]);

  // Embed the author's HTML verbatim. The sandboxed iframe (no allow-scripts,
  // no allow-top-navigation) is what isolates the document — running it
  // through DOMPurify also strips inline <style>, custom layout markup, and
  // CSS @page rules, which is exactly what users said "parsed weirdly".
  const safeDoc = html || '';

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
    if (srcMode !== 'src' && srcMode !== 'inline') return;
    iframe.addEventListener('load', resize);
    const t = window.setInterval(resize, 800);
    return () => { iframe.removeEventListener('load', resize); window.clearInterval(t); };
  }, [safeDoc, src, srcMode, maxHeight]);

  if (srcMode === 'fallback' || (!safeDoc && !src)) {
    if (!src) return null;
    return (
      <div className={className} style={{ border: '1px solid hsl(var(--border))', borderRadius: 8, padding: 16, background: 'hsl(var(--card))' }}>
        <p className="text-sm text-muted-foreground mb-3">Preview unavailable. Open the report directly:</p>
        <div className="flex gap-2 flex-wrap">
          <Button asChild variant="default" size="sm"><a href={src} target="_blank" rel="noreferrer"><ExternalLink className="w-3.5 h-3.5 mr-1.5" /> Open report</a></Button>
          <Button asChild variant="outline" size="sm"><a href={src} download={downloadName || 'report.html'}><Download className="w-3.5 h-3.5 mr-1.5" /> Download</a></Button>
        </div>
      </div>
    );
  }

  return (
    <iframe
      ref={ref}
      title="Embedded report"
      {...(srcMode === 'inline' ? { srcDoc: safeDoc } : { src: src! })}
      sandbox="allow-same-origin"
      className={className}
      style={{ width: '100%', height, border: '1px solid hsl(var(--border))', borderRadius: 8, background: '#fff' }}
    />
  );
}