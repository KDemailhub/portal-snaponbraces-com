import { Button } from '@/components/ui/button';
import { Download, FileText, ExternalLink } from 'lucide-react';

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
  if (!src) {
    return (
      <div className="flex items-center justify-center p-8 border border-dashed border-border rounded-lg text-sm text-muted-foreground">
        <FileText className="w-4 h-4 mr-2" /> No PDF uploaded yet
      </div>
    );
  }
  const h = typeof height === 'number' ? `${height}px` : height;
  return (
    <div className="space-y-2">
      <div className="rounded-lg border border-border/50 overflow-hidden bg-muted/20">
        <object data={src} type="application/pdf" style={{ width: '100%', height: h }} aria-label={title}>
          <iframe src={src} title={title} style={{ width: '100%', height: h, border: 0 }} />
        </object>
      </div>
      <div className="flex items-center justify-end gap-2 text-xs">
        <Button asChild variant="ghost" size="sm" className="h-7 text-xs">
          <a href={src} target="_blank" rel="noopener noreferrer"><ExternalLink className="w-3 h-3 mr-1" /> Open</a>
        </Button>
        {allowDownload && (
          <Button asChild variant="outline" size="sm" className="h-7 text-xs">
            <a href={src} download><Download className="w-3 h-3 mr-1" /> Download</a>
          </Button>
        )}
      </div>
    </div>
  );
}