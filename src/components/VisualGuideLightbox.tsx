/**
 * Full-screen lightbox for a single visual guide. Supports prev/next when an
 * ordered list is provided.
 */
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { useEffect } from 'react';
import { useAssetUrl } from '@/hooks/useAssetUrl';
import { moduleTagLabel } from '@/lib/module-tags';
import { Badge } from '@/components/ui/badge';
import type { VisualGuide } from '@/lib/visual-guides';

interface Props {
  open: boolean;
  guide: VisualGuide | null;
  list: VisualGuide[];
  onClose: () => void;
  onNavigate: (g: VisualGuide) => void;
}

export default function VisualGuideLightbox({ open, guide, list, onClose, onNavigate }: Props) {
  const url = useAssetUrl(guide?.image_path, 600);
  const idx = guide ? list.findIndex((g) => g.id === guide.id) : -1;
  const prev = idx > 0 ? list[idx - 1] : null;
  const next = idx >= 0 && idx < list.length - 1 ? list[idx + 1] : null;

  useEffect(() => {
    if (!open) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' && prev) onNavigate(prev);
      else if (e.key === 'ArrowRight' && next) onNavigate(next);
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [open, prev, next, onNavigate]);

  if (!guide) return null;

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-6xl w-[95vw] h-[90vh] p-0 flex flex-col bg-background">
        <div className="flex items-start justify-between p-4 border-b border-border/50 gap-3 shrink-0">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 mb-1 flex-wrap">
              <h2 className="text-lg font-semibold truncate">{guide.name}</h2>
              <Badge variant="secondary" className="text-[10px]">
                {moduleTagLabel(guide.module_tag)}
              </Badge>
            </div>
            {guide.description && (
              <p className="text-sm text-muted-foreground">{guide.description}</p>
            )}
          </div>
          <Button variant="ghost" size="icon" onClick={onClose} aria-label="Close">
            <X className="h-4 w-4" />
          </Button>
        </div>
        <div className="flex-1 relative bg-muted/30 overflow-auto flex items-center justify-center">
          {url ? (
            <img
              src={url}
              alt={guide.name}
              className="max-w-full max-h-full object-contain"
            />
          ) : (
            <div className="text-sm text-muted-foreground">Loading…</div>
          )}
          {prev && (
            <Button
              variant="secondary"
              size="icon"
              className="absolute left-3 top-1/2 -translate-y-1/2 rounded-full shadow-lg"
              onClick={() => onNavigate(prev)}
              aria-label="Previous"
            >
              <ChevronLeft className="h-5 w-5" />
            </Button>
          )}
          {next && (
            <Button
              variant="secondary"
              size="icon"
              className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full shadow-lg"
              onClick={() => onNavigate(next)}
              aria-label="Next"
            >
              <ChevronRight className="h-5 w-5" />
            </Button>
          )}
        </div>
        {list.length > 1 && (
          <div className="px-4 py-2 border-t border-border/50 text-xs text-muted-foreground text-center shrink-0">
            {idx + 1} / {list.length} · use ← → to navigate
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
