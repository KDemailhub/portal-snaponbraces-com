/**
 * PlanEmbedFrame — hidden embedded viewer.
 *
 * Renders a third-party viewer inside a sandboxed iframe pointed at an internal
 * `/pv/<token>` path, so the real URL never appears in the DOM, in a share
 * payload, or in a right-click "copy link" menu. Corner masks cover the
 * viewer's own external-open control on every screen size and swallow clicks.
 */
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Maximize2, Minimize2, Loader2, AlertTriangle } from 'lucide-react';
import { mintPlanEmbedSource } from '@/lib/plan-embed.functions';
import { useServerFn } from '@tanstack/react-start';

export type MaskCorner = 'top-right' | 'top-left' | 'bottom-right' | 'bottom-left';

interface Props {
  /** Pre-minted source from a public share payload (`/pv/<token>`). */
  embedSrc?: string | null;
  /** For signed-in views: mint on demand from plan + section key. */
  planId?: string | null;
  sectionKey?: string | null;
  label?: string | null;
  aspect?: string | null;
  maskCorners?: MaskCorner[] | null;
}

const CORNER_CLASS: Record<MaskCorner, string> = {
  'top-right': 'top-0 right-0',
  'top-left': 'top-0 left-0',
  'bottom-right': 'bottom-0 right-0',
  'bottom-left': 'bottom-0 left-0',
};

function aspectStyle(aspect: string | null | undefined) {
  const value = (aspect || '16/9').replace(':', '/');
  return /^\d+\s*\/\s*\d+$/.test(value) ? value : '16/9';
}

export default function PlanEmbedFrame({
  embedSrc,
  planId,
  sectionKey,
  label,
  aspect,
  maskCorners,
}: Props) {
  const mint = useServerFn(mintPlanEmbedSource);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [src, setSrc] = useState<string | null>(embedSrc || null);
  const [corners, setCorners] = useState<MaskCorner[]>((maskCorners as MaskCorner[]) || ['top-right']);
  const [ratio, setRatio] = useState(aspectStyle(aspect));
  const [loading, setLoading] = useState(!embedSrc);
  const [error, setError] = useState<string | null>(null);
  const [full, setFull] = useState(false);

  useEffect(() => {
    if (embedSrc) { setSrc(embedSrc); setLoading(false); return; }
    if (!planId || !sectionKey) { setLoading(false); setError('No viewer configured yet.'); return; }
    let alive = true;
    setLoading(true);
    mint({ data: { plan_id: planId, section_key: sectionKey } })
      .then((res: any) => {
        if (!alive) return;
        if (!res?.src) { setError('No viewer configured yet.'); return; }
        setSrc(res.src);
        if (res.aspect) setRatio(aspectStyle(res.aspect));
        if (Array.isArray(res.mask_corners) && res.mask_corners.length) setCorners(res.mask_corners);
      })
      .catch(() => { if (alive) setError('The viewer could not be opened.'); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [embedSrc, planId, sectionKey]);

  useEffect(() => {
    const onChange = () => setFull(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  const toggleFull = async () => {
    const node = wrapRef.current;
    if (!node) return;
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await node.requestFullscreen();
    } catch { /* fullscreen unavailable — ignore */ }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center gap-2 rounded-lg border border-border/50 bg-muted/20 py-10 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> Opening viewer…
      </div>
    );
  }

  if (error || !src) {
    return (
      <div className="flex items-center gap-2 rounded-lg bg-muted/30 p-4 text-sm text-muted-foreground">
        <AlertTriangle className="h-4 w-4 shrink-0 text-warning" />
        <span>{error || 'This viewer is not available right now.'}</span>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        {label ? <p className="text-sm font-medium">{label}</p> : <span />}
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-7 gap-1 text-xs print:hidden"
          onClick={toggleFull}
        >
          {full ? <Minimize2 className="h-3 w-3" /> : <Maximize2 className="h-3 w-3" />}
          {full ? 'Exit full screen' : 'Full screen'}
        </Button>
      </div>

      <div
        ref={wrapRef}
        className="relative w-full overflow-hidden rounded-lg border border-border/50 bg-black/90"
        style={full ? undefined : { aspectRatio: ratio }}
      >
        <iframe
          src={src}
          title={label || 'Embedded viewer'}
          className="absolute inset-0 h-full w-full border-0"
          // No allow-downloads and no popups: the frame cannot save or open the
          // underlying document elsewhere. allow-same-origin only preserves the
          // third-party's own origin — it grants no access to this app.
          sandbox="allow-scripts allow-same-origin allow-forms allow-pointer-lock"
          referrerPolicy="no-referrer"
          allow="fullscreen"
          loading="lazy"
          onContextMenu={(e) => e.preventDefault()}
        />

        {/* Corner masks: cover the viewer's own open-in-new-tab control and
            absorb taps, on phone, tablet and desktop alike. */}
        {corners.map((corner) => (
          <div
            key={corner}
            aria-hidden
            className={`absolute ${CORNER_CLASS[corner]} h-12 w-12 sm:h-14 sm:w-14 bg-black/95 rounded-sm`}
            onContextMenu={(e) => e.preventDefault()}
            onClick={(e) => { e.preventDefault(); e.stopPropagation(); }}
          />
        ))}
      </div>
      <p className="text-[10px] text-muted-foreground print:hidden">
        Interactive viewer — pinch or drag to explore. Content is streamed securely.
      </p>
    </div>
  );
}
