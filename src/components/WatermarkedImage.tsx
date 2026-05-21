/**
 * WatermarkedImage — renders an image with a baked-in canvas watermark using
 * the shared branding settings. Used on public/share viewers so screenshots
 * carry attribution and an optional no-download veneer is applied.
 *
 * The watermark composition runs in a single <canvas>; we expose the
 * resulting blob: URL so a Download button can serve the watermarked copy
 * instead of the raw original. Honest UX: a determined user can still
 * screenshot. The point is friction + provenance, not DRM.
 *
 * Props:
 *  - src: signed/public image URL (already resolved upstream)
 *  - alt: accessibility text
 *  - allowDownload: when false (default for companion viewers), context
 *    menu + drag are suppressed and a transparent overlay sits over the img
 *  - onBakedUrl: receives the watermarked blob URL once compose finishes
 */
import { useEffect, useRef, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';

type Position = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right' | 'center' | 'tiled';

interface Branding {
  logo_url: string | null;
  watermark_text: string;
  watermark_opacity: number;
  watermark_position: Position;
  allow_companion_download: boolean;
}

let cached: Branding | null = null;
let inflight: Promise<Branding | null> | null = null;

async function loadBranding(): Promise<Branding | null> {
  if (cached) return cached;
  if (inflight) return inflight;
  inflight = (async () => {
    const { data } = await supabase
      .from('branding_settings')
      .select('logo_url, watermark_text, watermark_opacity, watermark_position, allow_companion_download')
      .eq('scope', 'global')
      .maybeSingle();
    cached = (data as any) || null;
    inflight = null;
    return cached;
  })();
  return inflight;
}

/** Allow callers (e.g. BrandingCard after Save, share viewers with payload-bundled branding) to seed/clear the cache. */
export function primeBrandingCache(next: Branding | null) {
  cached = next;
}
export function invalidateBrandingCache() {
  cached = null;
  inflight = null;
}

if (typeof window !== 'undefined') {
  window.addEventListener('branding:changed', () => invalidateBrandingCache());
}

function drawTextWatermark(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  text: string,
  position: Position,
  opacity: number,
) {
  if (!text) return;
  const fontSize = Math.max(14, Math.round(Math.min(w, h) * 0.035));
  ctx.font = `600 ${fontSize}px system-ui, -apple-system, sans-serif`;
  ctx.fillStyle = `rgba(255,255,255,${opacity})`;
  ctx.strokeStyle = `rgba(0,0,0,${Math.min(1, opacity + 0.25)})`;
  ctx.lineWidth = Math.max(1, fontSize / 14);
  ctx.textBaseline = 'middle';

  if (position === 'tiled') {
    ctx.save();
    ctx.translate(w / 2, h / 2);
    ctx.rotate(-Math.PI / 6);
    const step = fontSize * 8;
    ctx.textAlign = 'center';
    for (let y = -h; y < h; y += step) {
      for (let x = -w; x < w; x += step) {
        ctx.strokeText(text, x, y);
        ctx.fillText(text, x, y);
      }
    }
    ctx.restore();
    return;
  }

  const pad = fontSize;
  let x = w / 2, y = h / 2;
  ctx.textAlign = 'center';
  switch (position) {
    case 'top-left': ctx.textAlign = 'left'; x = pad; y = pad * 1.2; break;
    case 'top-right': ctx.textAlign = 'right'; x = w - pad; y = pad * 1.2; break;
    case 'bottom-left': ctx.textAlign = 'left'; x = pad; y = h - pad; break;
    case 'bottom-right': ctx.textAlign = 'right'; x = w - pad; y = h - pad; break;
    case 'center': break;
  }
  ctx.strokeText(text, x, y);
  ctx.fillText(text, x, y);
}

interface Props {
  src: string | null | undefined;
  alt?: string;
  className?: string;
  allowDownload?: boolean;
  onBakedUrl?: (url: string | null) => void;
}

export default function WatermarkedImage({ src, alt, className, allowDownload, onBakedUrl }: Props) {
  const [bakedUrl, setBakedUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const lastBlobRef = useRef<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setBakedUrl(null);
    setFailed(false);
    if (!src) return;

    (async () => {
      try {
        const branding = await loadBranding();
        const text = branding?.watermark_text || '';
        // Fast path: nothing to bake — render raw image directly.
        if (!text) {
          setFailed(true);
          onBakedUrl?.(null);
          return;
        }
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => {
          if (cancelled) return;
          try {
            const canvas = document.createElement('canvas');
            canvas.width = img.naturalWidth || 800;
            canvas.height = img.naturalHeight || 600;
            const ctx = canvas.getContext('2d');
            if (!ctx) throw new Error('no ctx');
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

            const opacity = branding?.watermark_opacity ?? 0.25;
            const position = (branding?.watermark_position ?? 'bottom-right') as Position;
            drawTextWatermark(ctx, canvas.width, canvas.height, text, position, opacity);

            canvas.toBlob((blob) => {
              if (cancelled || !blob) return;
              const url = URL.createObjectURL(blob);
              if (lastBlobRef.current) URL.revokeObjectURL(lastBlobRef.current);
              lastBlobRef.current = url;
              setBakedUrl(url);
              onBakedUrl?.(url);
            }, 'image/jpeg', 0.92);
          } catch {
            setFailed(true);
            onBakedUrl?.(null);
          }
        };
        img.onerror = () => { setFailed(true); onBakedUrl?.(null); };
        img.src = src;
      } catch {
        setFailed(true);
      }
    })();

    return () => { cancelled = true; };
    // Intentionally omit onBakedUrl from deps — parents pass fresh callbacks
    // each render, which would cause a re-bake loop. Watermark output depends
    // only on the src.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src]);

  useEffect(() => () => {
    if (lastBlobRef.current) URL.revokeObjectURL(lastBlobRef.current);
  }, []);

  const handlers = allowDownload ? {} : {
    onContextMenu: (e: React.MouseEvent) => { e.preventDefault(); },
    onDragStart: (e: React.DragEvent) => { e.preventDefault(); },
    style: { userSelect: 'none' as const, WebkitUserSelect: 'none' as const, pointerEvents: 'auto' as const },
  };

  const finalSrc = bakedUrl || (failed ? src || undefined : undefined);

  return (
    <div className={className} style={{ position: 'relative', display: 'inline-block', maxWidth: '100%' }}>
      {finalSrc ? (
        <img src={finalSrc} alt={alt || ''} {...handlers} style={{ ...(handlers as any).style, display: 'block', maxWidth: '100%', height: 'auto' }} />
      ) : (
        <div style={{ minHeight: 80, background: 'hsl(var(--muted))', borderRadius: 4 }} />
      )}
      {!allowDownload && (
        <div
          onContextMenu={(e) => e.preventDefault()}
          style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}
          aria-hidden
        />
      )}
    </div>
  );
}

