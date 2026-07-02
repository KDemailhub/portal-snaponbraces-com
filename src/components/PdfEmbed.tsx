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
  const resolvedSrc = useAssetUrl(src);
  // Probe the URL for the %PDF magic bytes. If the server returns JSON / HTML
  // (typical for an expired or mis-resolved storage URL — e.g. the "Bucket
  // not found" 404), we render a clean fallback instead of letting the
  // browser display the error body inside the <object>.
  const [ok, setOk] = useState<boolean | null>(null);
  useEffect(() => {
    let cancelled = false;
    setOk(null);
    if (!resolvedSrc) return;
    (async () => {
      try {
        const res = await fetch(resolvedSrc, { headers: { Range: 'bytes=0-7' } });
        if (!res.ok) { if (!cancelled) setOk(false); return; }
        const buf = await res.arrayBuffer();
        const head = new TextDecoder().decode(new Uint8Array(buf).slice(0, 5));
        if (!cancelled) setOk(head.startsWith('%PDF'));
      } catch {
        if (!cancelled) setOk(false);
      }
    })();
    return () => { cancelled = true; };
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
        <object data={resolvedSrc} type="application/pdf" style={{ width: '100%', height: h }} aria-label={title}>
          <iframe src={resolvedSrc} title={title} style={{ width: '100%', height: h, border: 0 }} />
        </object>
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