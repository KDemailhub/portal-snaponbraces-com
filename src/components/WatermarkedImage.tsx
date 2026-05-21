/**
 * WatermarkedImage — renders an image with a CSS-overlay watermark using the
 * shared global branding settings. Used on public/share viewers so screenshots
 * carry attribution and an optional no-download veneer is applied.
 *
 * Why CSS overlay (and not <canvas>)?
 * Supabase Storage signed URLs don't return CORS headers in every bucket
 * config, which taints the canvas and silently drops the watermark. An overlay
 * is dependency-free, always visible, and survives screenshot/print.
 *
 * Honest UX: a determined user can still screenshot. The point is friction
 * + provenance, not DRM.
 */
import { useEffect, useState } from 'react';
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

export async function loadBranding(): Promise<Branding | null> {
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

export type BrandingSettings = Branding;


/** Allow callers (BrandingCard after Save, share viewers with payload-bundled branding) to seed/clear the cache. */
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

interface Props {
  src: string | null | undefined;
  alt?: string;
  className?: string;
  allowDownload?: boolean;
  /** Force-override the global branding (used by admin live preview). */
  brandingOverride?: Branding | null;
}

/** Clamp opacity to a legible range. opacity=1 from DB still reads with shadow. */
function clampOpacity(v: number | undefined | null): number {
  const n = typeof v === 'number' ? v : 0.25;
  if (!isFinite(n)) return 0.25;
  return Math.max(0.1, Math.min(0.9, n));
}

function positionStyle(pos: Position): React.CSSProperties {
  const base: React.CSSProperties = { position: 'absolute', pointerEvents: 'none', maxWidth: '90%' };
  switch (pos) {
    case 'top-left': return { ...base, top: 8, left: 12 };
    case 'top-right': return { ...base, top: 8, right: 12 };
    case 'bottom-left': return { ...base, bottom: 8, left: 12 };
    case 'bottom-right': return { ...base, bottom: 8, right: 12 };
    case 'center':
    default:
      return { ...base, top: '50%', left: '50%', transform: 'translate(-50%, -50%)', textAlign: 'center' };
  }
}

export default function WatermarkedImage({ src, alt, className, allowDownload, brandingOverride }: Props) {
  const [branding, setBranding] = useState<Branding | null>(brandingOverride ?? cached);

  useEffect(() => {
    if (brandingOverride !== undefined) {
      setBranding(brandingOverride);
      return;
    }
    let cancelled = false;
    loadBranding().then((b) => { if (!cancelled) setBranding(b); });
    const onChange = () => loadBranding().then((b) => { if (!cancelled) setBranding(b); });
    window.addEventListener('branding:changed', onChange);
    return () => { cancelled = true; window.removeEventListener('branding:changed', onChange); };
  }, [brandingOverride]);

  const text = (branding?.watermark_text || '').trim();
  const position = (branding?.watermark_position ?? 'bottom-right') as Position;
  const opacity = clampOpacity(branding?.watermark_opacity);

  const noDownloadHandlers: React.HTMLAttributes<HTMLImageElement> & { style?: React.CSSProperties } = allowDownload
    ? {}
    : {
        onContextMenu: (e) => e.preventDefault(),
        onDragStart: (e) => e.preventDefault(),
        style: { userSelect: 'none', WebkitUserSelect: 'none' },
      };

  const isTiled = position === 'tiled' && !!text;

  return (
    <div
      className={className}
      style={{ position: 'relative', display: 'inline-block', maxWidth: '100%', lineHeight: 0 }}
    >
      {src ? (
        <img
          src={src}
          alt={alt || ''}
          {...noDownloadHandlers}
          style={{ ...(noDownloadHandlers.style || {}), display: 'block', maxWidth: '100%', height: 'auto' }}
        />
      ) : (
        <div style={{ minHeight: 80, background: 'hsl(var(--muted))', borderRadius: 4 }} />
      )}

      {/* Watermark overlay */}
      {text && !isTiled && (
        <div
          aria-hidden
          style={{
            ...positionStyle(position),
            color: `rgba(255,255,255,${opacity})`,
            fontWeight: 600,
            fontSize: 'clamp(11px, 2.2vw, 18px)',
            fontFamily: 'system-ui, -apple-system, sans-serif',
            textShadow: '0 1px 2px rgba(0,0,0,0.75), 0 0 1px rgba(0,0,0,0.9)',
            letterSpacing: '0.02em',
            whiteSpace: 'nowrap',
            userSelect: 'none',
          }}
        >
          {text}
        </div>
      )}

      {text && isTiled && (
        <div
          aria-hidden
          style={{
            position: 'absolute',
            inset: 0,
            pointerEvents: 'none',
            overflow: 'hidden',
            transform: 'rotate(-20deg) scale(1.4)',
            transformOrigin: 'center',
            color: `rgba(255,255,255,${opacity})`,
            fontWeight: 600,
            fontSize: 'clamp(11px, 2vw, 16px)',
            fontFamily: 'system-ui, -apple-system, sans-serif',
            textShadow: '0 1px 2px rgba(0,0,0,0.75)',
            display: 'flex',
            flexWrap: 'wrap',
            alignContent: 'space-around',
            justifyContent: 'space-around',
            gap: '32px 48px',
            padding: 16,
            userSelect: 'none',
          }}
        >
          {Array.from({ length: 24 }).map((_, i) => (
            <span key={i} style={{ whiteSpace: 'nowrap' }}>{text}</span>
          ))}
        </div>
      )}

      {/* Transparent no-right-click veneer (also blocks long-press save on mobile) */}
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
