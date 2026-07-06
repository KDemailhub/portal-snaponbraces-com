import { Button } from '@/components/ui/button';
import { Download, FileText, ExternalLink, AlertTriangle } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useAssetUrl } from '@/hooks/useAssetUrl';

interface Props {
  src: string | null | undefined;
  title?: string;
  height?: number | string;
  allowDownload?: boolean;
}

/**
 * Embed a PDF for inline viewing with a download / open-in-tab fallback.
 * Uses <object> with <iframe> fallback — both supported by mainstream
 * desktop browsers; mobile Safari & Chrome render via the same path.
 */
export default function PdfEmbed({ src, title = 'Document', height = 720, allowDownload = true }: Props) {
  // Strip legacy blob:/data: values that were saved into plan rows before the
  // asset-url signing fix — treating them as empty makes the "no PDF" state
  // render instead of a broken fetch.
  const cleanSrc = typeof src === 'string' && /^(blob:|data:)/i.test(src) ? null : src;
  const resolvedSrc = useAssetUrl(cleanSrc);
  // Fetch the PDF and render via a same-origin blob URL. This bypasses
  // Chrome's PDF viewer restrictions inside nested iframes (e.g. the Lovable
  // preview) which otherwise show "This page has been blocked by Chrome".
  // It also lets us verify the response is a real PDF (%PDF header) before
  // rendering, so we can show a clean fallback for missing files.
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [ok, setOk] = useState<boolean | null>(null);
  // If the blob fetch fails (CORS, auth, non-PDF response), fall back to a
  // direct <iframe src> which is what the public share page effectively uses.
  const [directFallback, setDirectFallback] = useState(false);
  useEffect(() => {
    let cancelled = false;
    setOk(null);
    setBlobUrl(null);
    setDirectFallback(false);
    if (!resolvedSrc) return;
    let createdUrl: string | null = null;
    (async () => {
      try {
        const res = await fetch(resolvedSrc);
        if (!res.ok) { if (!cancelled) { setDirectFallback(true); setOk(true); } return; }
        const buf = await res.arrayBuffer();
        const head = new TextDecoder().decode(new Uint8Array(buf).slice(0, 5));
        if (!head.startsWith('%PDF')) { if (!cancelled) { setDirectFallback(true); setOk(true); } return; }
        const blob = new Blob([buf], { type: 'application/pdf' });
        createdUrl = URL.createObjectURL(blob);
        if (cancelled) { URL.revokeObjectURL(createdUrl); return; }
        setBlobUrl(createdUrl);
        setOk(true);
      } catch {
        if (!cancelled) { setDirectFallback(true); setOk(true); }
      }
    })();
    return () => {
      cancelled = true;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [resolvedSrc]);

  if (!resolvedSrc) {
    return (
      <div className="flex items-center justify-center p-8 border border-dashed border-border rounded-lg text-sm text-muted-foreground">
        <FileText className="w-4 h-4 mr-2" /> No PDF uploaded yet
      </div>
    );
  }
  const h = typeof height === 'number' ? `${height}px` : height;
  if (ok === false) {
    return (
      <div className="space-y-2">
        <div className="flex items-start gap-2 p-4 border border-dashed border-border rounded-lg bg-muted/20 text-sm">
          <AlertTriangle className="w-4 h-4 mt-0.5 text-amber-500 shrink-0" />
          <div className="flex-1">
            <p className="font-medium">PDF preview unavailable</p>
            <p className="text-xs text-muted-foreground">Open in a new tab or download to view this document.</p>
          </div>
        </div>
        <div className="flex items-center justify-end gap-2 text-xs">
          <Button asChild variant="outline" size="sm" className="h-7 text-xs">
            <a href={resolvedSrc} target="_blank" rel="noopener noreferrer"><ExternalLink className="w-3 h-3 mr-1" /> Open</a>
          </Button>
          {allowDownload && (
            <Button asChild variant="outline" size="sm" className="h-7 text-xs">
              <a href={resolvedSrc} download><Download className="w-3 h-3 mr-1" /> Download</a>
            </Button>
          )}
        </div>
      </div>
    );
  }
  return (
    <div className="space-y-2">
      <div className="rounded-lg border border-border/50 overflow-hidden bg-muted/20">
        {directFallback && resolvedSrc ? (
          <iframe src={resolvedSrc} title={title} style={{ width: '100%', height: h, border: 0 }} />
        ) : blobUrl ? (
          <iframe src={blobUrl} title={title} style={{ width: '100%', height: h, border: 0 }} />
        ) : (
          <div style={{ height: h }} className="flex items-center justify-center text-xs text-muted-foreground">
            Loading PDF…
          </div>
        )}
      </div>
      <div className="flex items-center justify-end gap-2 text-xs">
        <Button asChild variant="ghost" size="sm" className="h-7 text-xs">
          <a href={resolvedSrc} target="_blank" rel="noopener noreferrer"><ExternalLink className="w-3 h-3 mr-1" /> Open</a>
        </Button>
        {allowDownload && (
          <Button asChild variant="outline" size="sm" className="h-7 text-xs">
            <a href={resolvedSrc} download><Download className="w-3 h-3 mr-1" /> Download</a>
          </Button>
        )}
      </div>
    </div>
  );
}