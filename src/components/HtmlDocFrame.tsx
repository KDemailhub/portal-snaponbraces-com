import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { ExternalLink, Download } from 'lucide-react';
import { useAssetUrl } from '@/hooks/useAssetUrl';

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
  const resolvedSrc = useAssetUrl(src);
  const ref = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(800);
  // Prefer a direct URL embed (raw, untouched HTML) when we have one. The
  // iframe sandbox below is what isolates the document — no pre-flight fetch
  // probe (those fail on CORS/Range and dropped users into a broken-looking
  // fallback card even when the HTML was perfectly valid).
  const initialMode: 'inline' | 'src' | 'fallback' = resolvedSrc ? 'src' : html ? 'inline' : 'fallback';
  const [srcMode, setSrcMode] = useState<'inline' | 'src' | 'fallback'>(initialMode);
  useEffect(() => { setSrcMode(resolvedSrc ? 'src' : html ? 'inline' : 'fallback'); }, [resolvedSrc, html]);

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
      } catch { /* cross-origin: keep default min-height */ }
    };
    if (srcMode !== 'src' && srcMode !== 'inline') return;
    iframe.addEventListener('load', resize);
    const t = window.setInterval(resize, 800);
    return () => { iframe.removeEventListener('load', resize); window.clearInterval(t); };
  }, [safeDoc, resolvedSrc, srcMode, maxHeight]);

  if (srcMode === 'fallback' || (!safeDoc && !resolvedSrc)) {
    if (!resolvedSrc) return null;
    return (
      <div className={className} style={{ border: '1px solid hsl(var(--border))', borderRadius: 8, padding: 16, background: 'hsl(var(--card))' }}>
        <p className="text-sm text-muted-foreground mb-3">Preview unavailable. Open the report directly:</p>
        <div className="flex gap-2 flex-wrap">
          <Button asChild variant="default" size="sm"><a href={resolvedSrc} target="_blank" rel="noreferrer"><ExternalLink className="w-3.5 h-3.5 mr-1.5" /> Open report</a></Button>
          <Button asChild variant="outline" size="sm"><a href={resolvedSrc} download={downloadName || 'report.html'}><Download className="w-3.5 h-3.5 mr-1.5" /> Download</a></Button>
        </div>
      </div>
    );
  }

  return (
    <div className={className}>
      <iframe
        ref={ref}
        title="Embedded report"
        {...(srcMode === 'inline' ? { srcDoc: safeDoc } : { src: resolvedSrc! })}
        sandbox="allow-same-origin"
        onError={() => { if (resolvedSrc) setSrcMode('fallback'); }}
        style={{ width: '100%', height, border: '1px solid hsl(var(--border))', borderRadius: 8, background: '#fff' }}
      />
      {srcMode === 'src' && resolvedSrc && (
        <div className="mt-2 flex gap-2 flex-wrap">
          <Button asChild variant="outline" size="sm"><a href={resolvedSrc} target="_blank" rel="noreferrer"><ExternalLink className="w-3.5 h-3.5 mr-1.5" /> Open in new tab</a></Button>
          <Button asChild variant="ghost" size="sm"><a href={resolvedSrc} download={downloadName || 'report.html'}><Download className="w-3.5 h-3.5 mr-1.5" /> Download</a></Button>
        </div>
      )}
    </div>
  );
}