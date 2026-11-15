import { useState, useCallback, useEffect } from 'react';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import {
  ZoomIn, ZoomOut, RotateCcw, RotateCw, ChevronLeft, ChevronRight,
  Download, Link2, ExternalLink, FileText, Box, Music, X, ChevronDown, ChevronUp
} from 'lucide-react';
import { toast } from 'sonner';
import { Loader2, AlertCircle } from 'lucide-react';
import { useResolvedAssetUrl } from '@/hooks/useAssetUrl';
import { getAssetUrl } from '@/lib/asset-url';
import { downloadAttachment, openAttachment } from '@/lib/attachment-download';
import { loadBranding, type BrandingSettings } from '@/components/WatermarkedImage';
import { formatProjectDate } from '@/lib/format';


export interface PreviewFile {
  name: string;
  url: string;
  type: string;
  size: number;
  category?: string;
  uploadedBy?: string;
  uploadedAt?: string;
}

interface FilePreviewModalProps {
  file: PreviewFile | null;
  allFiles?: PreviewFile[];
  isOpen: boolean;
  onClose: () => void;
  onCategoryChange?: (fileUrl: string, category: string) => void;
  /** When false, hide download/copy/open-in-tab actions and disable right-click on images. Defaults to true. */
  allowDownload?: boolean;
  /**
   * Force watermark stamping on downloads even when global branding has no
   * watermark text. Falls back to org name / "CONFIDENTIAL — {date}".
   * Set by per-asset policy resolution (force_watermark_on_download, or
   * non-owner viewing another user's file).
   */
  forceWatermarkDownload?: boolean;
}

const CATEGORIES = [
  'Clinical Photo', 'X-Ray / CBCT', 'STL Scan', 'OPG', 'Prescription',
  'Consent Form', 'Invoice / Receipt', 'Lab Report', 'Other'
];

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function getFileTypeLabel(type: string, name: string): string {
  if (type.startsWith('image/')) return type.replace('image/', '').toUpperCase() + ' Image';
  if (type === 'application/pdf') return 'PDF Document';
  if (type.startsWith('video/')) return 'Video';
  if (type.startsWith('audio/')) return 'Audio';
  if (name.endsWith('.stl')) return 'STL 3D Model';
  return type || 'Unknown';
}

export default function FilePreviewModal({ file, allFiles, isOpen, onClose, onCategoryChange, allowDownload = true, forceWatermarkDownload = false }: FilePreviewModalProps) {
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [metaOpen, setMetaOpen] = useState(false);
  const [branding, setBranding] = useState<BrandingSettings | null>(null);

  useEffect(() => {
    let cancelled = false;
    loadBranding().then((b) => { if (!cancelled) setBranding(b); });
    const onChange = () => loadBranding().then((b) => { if (!cancelled) setBranding(b); });
    window.addEventListener('branding:changed', onChange);
    return () => { cancelled = true; window.removeEventListener('branding:changed', onChange); };
  }, []);

  const brandingWmText = (branding?.watermark_text || '').trim();
  // Effective watermark text used for canvas-stamped downloads. When the
  // policy forces watermarking but admin hasn't configured branding text,
  // fall back so the download is never un-stamped.
  const wmText = brandingWmText
    || (forceWatermarkDownload ? `CONFIDENTIAL — ${new Date().toISOString().slice(0, 10)}` : '');
  const wmPos = (branding?.watermark_position || 'bottom-right') as NonNullable<BrandingSettings['watermark_position']>;
  const wmTiled = wmPos === 'tiled';
  const wmOpacityRaw = typeof branding?.watermark_opacity === 'number' ? branding!.watermark_opacity : 0.25;
  const wmOpacity = Math.max(0.1, Math.min(0.9, wmOpacityRaw));

  const wmPosStyle: React.CSSProperties = (() => {
    const base: React.CSSProperties = { position: 'absolute', pointerEvents: 'none', maxWidth: '90%' };
    switch (wmPos) {
      case 'top-left': return { ...base, top: 12, left: 16 };
      case 'top-right': return { ...base, top: 12, right: 16 };
      case 'bottom-left': return { ...base, bottom: 12, left: 16 };
      case 'bottom-right': return { ...base, bottom: 12, right: 16 };
      case 'center':
      default: return { ...base, top: '50%', left: '50%', transform: 'translate(-50%, -50%)', textAlign: 'center' };
    }
  })();

  const downloadWithWatermark = useCallback(async (url: string, filename: string) => {
    try {
      if (!wmText) {
        // No watermark configured — straight download via fetch (preserves filename)
        const r = await fetch(url);
        const b = await r.blob();
        const a = document.createElement('a');
        a.href = URL.createObjectURL(b);
        a.download = filename;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
        return;
      }
      const img = new Image();
      img.crossOrigin = 'anonymous';
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('image load failed'));
        img.src = url;
      });
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('no 2d ctx');
      ctx.drawImage(img, 0, 0);
      const fontPx = Math.max(18, Math.round(Math.min(canvas.width, canvas.height) * 0.035));
      ctx.font = `600 ${fontPx}px system-ui, -apple-system, sans-serif`;
      ctx.textBaseline = 'middle';
      ctx.fillStyle = `rgba(255,255,255,${wmOpacity})`;
      ctx.shadowColor = 'rgba(0,0,0,0.75)';
      ctx.shadowBlur = 4;
      ctx.shadowOffsetY = 1;
      if (wmTiled) {
        ctx.save();
        ctx.translate(canvas.width / 2, canvas.height / 2);
        ctx.rotate((-20 * Math.PI) / 180);
        const step = fontPx * 8;
        const reach = Math.max(canvas.width, canvas.height);
        ctx.textAlign = 'center';
        for (let y = -reach; y < reach; y += step) {
          for (let x = -reach; x < reach; x += step * 1.2) {
            ctx.fillText(wmText, x, y);
          }
        }
        ctx.restore();
      } else {
        const pad = fontPx;
        const metrics = ctx.measureText(wmText);
        const tw = metrics.width;
        let x = pad, y = pad + fontPx / 2;
        if (wmPos === 'top-right') { x = canvas.width - tw - pad; }
        else if (wmPos === 'bottom-left') { y = canvas.height - pad - fontPx / 2; }
        else if (wmPos === 'bottom-right') { x = canvas.width - tw - pad; y = canvas.height - pad - fontPx / 2; }
        else if (wmPos === 'center') { x = (canvas.width - tw) / 2; y = canvas.height / 2; }
        ctx.fillText(wmText, x, y);
      }
      const blob: Blob = await new Promise((resolve, reject) =>
        canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('toBlob failed'))), 'image/png')
      );
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = filename.replace(/\.[^.]+$/, '') + '.png';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    } catch (e) {
      // Fallback: open in new tab so user can save it manually
      toast.error('Could not embed watermark — opening original');
      window.open(url, '_blank');
    }
  }, [wmText, wmOpacity, wmPos, wmTiled]);


  // Resolve potentially-private case-files URL → fresh signed URL.
  const { url: signedUrl, loading: signing, error: signError } = useResolvedAssetUrl(file?.url);
  const displayUrl = signedUrl || '';

  // Self-correct obvious type mismatches stored in `assets.file_type`
  // (e.g. audio recordings saved as `video/webm`, images saved as octet-stream).
  const lowerFileName = (file?.name || '').toLowerCase();
  const lowerName = `${file?.name || ''} ${file?.url || ''}`.toLowerCase();
  const lowerType = (file?.type || '').toLowerCase();
  const looksAudio = /^audio_|\.(mp3|m4a|wav|ogg|aac)(\?|#|$)/.test(lowerName)
    || (/webm$/.test(lowerName) && /^audio_/.test(lowerName.split('/').pop() || ''));
  const looksImage = /\.(jpe?g|png|gif|webp|heic|bmp|svg)(\?|#|$)/.test(lowerName);
  const looksVideo = /\.(mp4|mov|webm|m4v|avi)(\?|#|$)/.test(lowerName) && !looksAudio;

  const isImage = lowerType.startsWith('image/') || ((!lowerType || lowerType === 'application/octet-stream') && looksImage);
  const isPdf = lowerType === 'application/pdf' || /\.pdf(\?|#|$)/.test(lowerName);
  const isAudio = lowerType.startsWith('audio/') || looksAudio;
  const isVideo = (lowerType.startsWith('video/') && !isAudio) || (!isAudio && looksVideo);
  const isStl = lowerFileName.endsWith('.stl') || lowerType === 'model/stl';

  const imageFiles = allFiles?.filter(f => f.type?.startsWith('image/'));
  const currentIndex = imageFiles && file ? imageFiles.findIndex(f => f.url === file.url) : -1;
  const hasGallery = imageFiles && imageFiles.length > 1 && currentIndex >= 0;

  const resetTransform = useCallback(() => { setZoom(1); setRotation(0); }, []);

  const navigateImage = useCallback((dir: number) => {
    if (!imageFiles || currentIndex < 0) return;
    const next = currentIndex + dir;
    if (next >= 0 && next < imageFiles.length) {
      // We can't change file directly — caller should handle via allFiles
    }
  }, [imageFiles, currentIndex]);

  if (!file) return null;

  const openCurrent = async () => { await openAttachment(file.url); };
  const downloadCurrent = async () => {
    if (isImage) {
      const fresh = await getAssetUrl(file.url);
      if (!fresh) { toast.error('This file could not be downloaded. You may not have access to it.'); return; }
      await downloadWithWatermark(fresh, file.name);
    } else await downloadAttachment(file.url, file.name);
  };
  const copyCurrentLink = async () => {
    const fresh = await getAssetUrl(file.url);
    if (!fresh) { toast.error('This file link could not be created.'); return; }
    await navigator.clipboard.writeText(fresh);
    toast.success('Temporary link copied');
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => { if (!open) { resetTransform(); onClose(); } }}>
      <DialogContent className="max-w-full h-full md:max-w-4xl md:max-h-[90vh] p-0 gap-0 flex flex-col md:flex-row overflow-hidden">
        {/* Preview Area */}
        <div className="flex-1 flex flex-col min-h-0 bg-muted/30">
          {/* Header */}
          <div className="flex items-center justify-between p-3 border-b bg-background">
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="text-sm font-medium truncate max-w-[240px]">{file.name}</span>
              </TooltipTrigger>
              <TooltipContent>{file.name}</TooltipContent>
            </Tooltip>
            <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => { resetTransform(); onClose(); }}>
              <X className="h-4 w-4" />
            </Button>
          </div>

          {/* Content */}
          <div className="flex-1 flex items-center justify-center overflow-hidden p-4 relative">
            {signing && (
              <div className="flex flex-col items-center gap-2 text-muted-foreground">
                <Loader2 className="h-8 w-8 animate-spin" />
                <p className="text-xs">Loading media…</p>
              </div>
            )}
            {!signing && signError && (
              <div className="flex flex-col items-center gap-3 text-center max-w-md">
                <AlertCircle className="h-10 w-10 text-destructive/70" />
                <p className="text-sm font-medium">This file is no longer accessible</p>
                <p className="text-xs text-muted-foreground">
                  It may have been removed, or you may not have permission to view it.
                </p>
                {/* A raw private-storage path cannot work as a fallback. External
                    URLs already pass through the resolver without an error. */}
              </div>
            )}
            {!signing && !signError && isImage && (
              <>
                <div
                  className="relative inline-block transition-transform duration-200"
                  style={{ transform: `scale(${zoom}) rotate(${rotation}deg)`, lineHeight: 0 }}
                >
                  <img
                    src={displayUrl}
                    alt={file.name}
                    className="max-h-[70vh] object-contain block"
                    style={{ ...(allowDownload ? {} : { userSelect: 'none' as const, WebkitUserSelect: 'none' as const }) }}
                    onContextMenu={allowDownload ? undefined : (e) => e.preventDefault()}
                    onDragStart={allowDownload ? undefined : (e) => e.preventDefault()}
                    draggable={allowDownload}
                  />
                  {wmText && !wmTiled && (
                    <div
                      aria-hidden
                      style={{
                        ...wmPosStyle,
                        color: `rgba(255,255,255,${wmOpacity})`,
                        fontWeight: 600,
                        fontSize: 'clamp(14px, 2.4vw, 22px)',
                        fontFamily: 'system-ui, -apple-system, sans-serif',
                        textShadow: '0 1px 2px rgba(0,0,0,0.75), 0 0 1px rgba(0,0,0,0.9)',
                        letterSpacing: '0.02em',
                        whiteSpace: 'nowrap',
                        userSelect: 'none',
                      }}
                    >
                      {wmText}
                    </div>
                  )}
                  {wmText && wmTiled && (
                    <div
                      aria-hidden
                      style={{
                        position: 'absolute', inset: 0, pointerEvents: 'none', overflow: 'hidden',
                        transform: 'rotate(-20deg) scale(1.4)', transformOrigin: 'center',
                        color: `rgba(255,255,255,${wmOpacity})`,
                        fontWeight: 600, fontSize: 'clamp(13px, 2vw, 18px)',
                        fontFamily: 'system-ui, -apple-system, sans-serif',
                        textShadow: '0 1px 2px rgba(0,0,0,0.75)',
                        display: 'flex', flexWrap: 'wrap',
                        alignContent: 'space-around', justifyContent: 'space-around',
                        gap: '36px 56px', padding: 16, userSelect: 'none',
                      }}
                    >
                      {Array.from({ length: 36 }).map((_, i) => (
                        <span key={i} style={{ whiteSpace: 'nowrap' }}>{wmText}</span>
                      ))}
                    </div>
                  )}
                </div>
                {hasGallery && currentIndex > 0 && (
                  <Button variant="secondary" size="icon" className="absolute left-2 top-1/2 -translate-y-1/2 rounded-full opacity-80 hover:opacity-100" onClick={() => navigateImage(-1)}>
                    <ChevronLeft className="h-5 w-5" />
                  </Button>
                )}
                {hasGallery && currentIndex < imageFiles!.length - 1 && (
                  <Button variant="secondary" size="icon" className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full opacity-80 hover:opacity-100" onClick={() => navigateImage(1)}>
                    <ChevronRight className="h-5 w-5" />
                  </Button>
                )}
                {hasGallery && (
                  <Badge variant="secondary" className="absolute bottom-2 left-1/2 -translate-x-1/2 text-xs">
                    {currentIndex + 1} / {imageFiles!.length}
                  </Badge>
                )}
              </>
            )}


            {!signing && !signError && isPdf && (
              <iframe src={displayUrl} className="w-full h-[70vh] border-0 rounded-lg" title={file.name} />
            )}

            {!signing && !signError && isVideo && (
              <video controls src={displayUrl} className="w-full max-h-[60vh] rounded-lg" />
            )}

            {!signing && !signError && isAudio && (
              <div className="flex flex-col items-center gap-4">
                <Music className="h-16 w-16 text-muted-foreground" />
                <audio controls src={displayUrl} className="w-full max-w-md" />
              </div>
            )}

            {!signing && !signError && isStl && (
              <div className="flex flex-col items-center gap-3 text-center">
                <Box className="h-16 w-16 text-muted-foreground" />
                <p className="font-medium">3D File — STL format</p>
                <p className="text-sm text-muted-foreground">Cannot preview in browser</p>
                {allowDownload && (
                  <Button onClick={openCurrent}>
                    <ExternalLink className="h-4 w-4 mr-2" /> Open in New Tab
                  </Button>
                )}
              </div>
            )}

            {!signing && !signError && !isImage && !isPdf && !isVideo && !isAudio && !isStl && (
              <div className="flex flex-col items-center gap-3 text-center">
                <FileText className="h-16 w-16 text-muted-foreground" />
                <p className="font-medium">{file.name}</p>
                <p className="text-sm text-muted-foreground">{formatFileSize(file.size)} · {file.type}</p>
                {allowDownload && (
                  <Button onClick={downloadCurrent}>
                    <Download className="h-4 w-4 mr-2" /> Download File
                  </Button>
                )}

              </div>
            )}
          </div>

          {/* Image Controls */}
          {isImage && (
            <div className="flex items-center justify-center gap-1 p-2 border-t bg-background">
              <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => setZoom(z => Math.min(z + 0.25, 3))}>
                <ZoomIn className="h-4 w-4" />
              </Button>
              <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => setZoom(z => Math.max(z - 0.25, 0.25))}>
                <ZoomOut className="h-4 w-4" />
              </Button>
              <Button variant="ghost" size="icon" className="h-8 w-8" onClick={resetTransform}>
                <RotateCcw className="h-4 w-4" />
              </Button>
              <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => setRotation(r => r - 90)}>
                <RotateCcw className="h-4 w-4" />
              </Button>
              <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => setRotation(r => r + 90)}>
                <RotateCw className="h-4 w-4" />
              </Button>
            </div>
          )}
        </div>

        {/* Metadata Panel — desktop: right side, mobile: collapsible bottom */}
        <div className="md:w-[260px] border-t md:border-t-0 md:border-l bg-background">
          <button
            className="md:hidden w-full flex items-center justify-between p-3 text-sm font-medium"
            onClick={() => setMetaOpen(!metaOpen)}
          >
            File Details
            {metaOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </button>

          <div className={`${metaOpen ? '' : 'hidden'} md:block p-4 space-y-4`}>
            <div>
              <p className="text-xs text-muted-foreground mb-1">Filename</p>
              <Tooltip>
                <TooltipTrigger asChild>
                  <p className="text-sm font-medium truncate">{file.name}</p>
                </TooltipTrigger>
                <TooltipContent>{file.name}</TooltipContent>
              </Tooltip>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <p className="text-xs text-muted-foreground mb-1">Size</p>
                <p className="text-sm">{formatFileSize(file.size)}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground mb-1">Type</p>
                <p className="text-sm">{getFileTypeLabel(file.type, file.name)}</p>
              </div>
            </div>

            {onCategoryChange && (
              <div>
                <p className="text-xs text-muted-foreground mb-1">Category</p>
                <Select
                  value={file.category || 'Other'}
                  onValueChange={(val) => onCategoryChange(file.url, val)}
                >
                  <SelectTrigger className="h-8 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CATEGORIES.map(c => (
                      <SelectItem key={c} value={c}>{c}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            {file.uploadedBy && (
              <div>
                <p className="text-xs text-muted-foreground mb-1">Uploaded by</p>
                <p className="text-sm">{file.uploadedBy}</p>
              </div>
            )}

            {file.uploadedAt && (
              <div>
                <p className="text-xs text-muted-foreground mb-1">Uploaded at</p>
                <p className="text-sm">{formatProjectDate(file.uploadedAt)}</p>
              </div>
            )}

            {allowDownload ? (
              <div className="border-t pt-3 space-y-2">
                <Button variant="outline" size="sm" className="w-full justify-start text-xs" onClick={downloadCurrent}>
                  <Download className="h-3 w-3 mr-2" /> Download
                </Button>

                <Button variant="outline" size="sm" className="w-full justify-start text-xs" onClick={copyCurrentLink}>
                  <Link2 className="h-3 w-3 mr-2" /> Copy temporary link
                </Button>
                <Button variant="outline" size="sm" className="w-full justify-start text-xs" onClick={openCurrent}>
                  <ExternalLink className="h-3 w-3 mr-2" /> Open in New Tab
                </Button>
              </div>
            ) : (
              <div className="border-t pt-3 text-[11px] text-muted-foreground leading-snug">
                Downloads are disabled for this share link by the practice.
              </div>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
