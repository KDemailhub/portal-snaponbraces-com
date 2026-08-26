/**
 * useCephPhoto — resolves the selected facial photograph and renders the morph.
 *
 * The warp is computed off-screen on a canvas and handed back as a data URL, so
 * the tracing surface can draw the predicted face on the same viewBox as the
 * film without knowing anything about the morph. The field is the simulated
 * soft-tissue displacement, never a second hand-made one.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useAssetUrl } from '@/hooks/useAssetUrl';
import { morphPhoto, type MorphPair, type MorphReport, type PhotoState } from '@/lib/ceph/photo';
import type { SoftNode } from '@/lib/ceph/vto';

interface Args {
  photo: PhotoState;
  /** traced soft-tissue silhouette (before) and its simulated position (after) */
  soft: SoftNode[];
  simOutline: SoftNode[];
}

export interface CephPhotoResult {
  /** signed URL of the original photograph, null until resolved */
  src: string | null;
  natW: number;
  natH: number;
  /** what to draw: the morphed data URL when a morph is active, else the original */
  href: string | null;
  report: MorphReport | null;
  /** why no morph is being drawn, when that is the case */
  note: string | null;
  rendering: boolean;
}

export function useCephPhoto({ photo, soft, simOutline }: Args): CephPhotoResult {
  const path = usePhotoPath(photo.assetId);
  const src = useAssetUrl(path, 900);
  const [nat, setNat] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const imgRef = useRef<HTMLImageElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [href, setHref] = useState<string | null>(null);
  const [report, setReport] = useState<MorphReport | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [rendering, setRendering] = useState(false);

  useEffect(() => {
    setNat({ w: 0, h: 0 }); imgRef.current = null; setHref(null); setReport(null);
    if (!src) return;
    let live = true;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (!live) return;
      imgRef.current = img;
      setNat({ w: img.naturalWidth, h: img.naturalHeight });
    };
    img.src = src;
    return () => { live = false; };
  }, [src]);

  const pairs = useMemo<MorphPair[]>(() => {
    if (!soft.length || soft.length !== simOutline.length) return [];
    return soft.map((n, i) => ({ x: n.x, y: n.y, dx: simOutline[i].x - n.x, dy: simOutline[i].y - n.y }));
  }, [soft, simOutline]);

  /* the photograph height in cephalogram pixels is the vertical reference for
     every proportional distance in the mask */
  const faceH = nat.h * photo.fit.s;

  useEffect(() => {
    const img = imgRef.current;
    if (!img || !nat.w || !nat.h) return;
    if (!photo.morph) { setHref(src); setReport(null); setNote('Morphing off — the original photograph is shown.'); return; }
    if (!pairs.length) { setHref(src); setReport(null); setNote('Trace the soft-tissue profile and run a VTO simulation to drive the morph.'); return; }
    if (!pairs.some((p) => Math.abs(p.dx) > 0.2 || Math.abs(p.dy) > 0.2)) {
      setHref(src); setReport(null);
      setNote('No soft-tissue movement in the current simulation — the photograph is unchanged.');
      return;
    }
    let cancelled = false;
    setRendering(true);
    const raf = requestAnimationFrame(() => {
      try {
        const cv = canvasRef.current ?? (canvasRef.current = document.createElement('canvas'));
        cv.width = nat.w; cv.height = nat.h;
        const ctx = cv.getContext('2d');
        if (!ctx) return;
        const rep = morphPhoto(ctx, img, pairs, {
          fit: photo.fit, natW: nat.w, natH: nat.h, faceH,
          amount: photo.morphAmt, sigma: photo.sigma, mask: photo.mask, depth: photo.depth,
        });
        if (cancelled) return;
        setHref(cv.toDataURL('image/png'));
        setReport(rep);
        setNote(null);
      } catch {
        setHref(src);
        setNote('The morph could not be rendered — the original photograph is shown.');
      } finally {
        if (!cancelled) setRendering(false);
      }
    });
    return () => { cancelled = true; cancelAnimationFrame(raf); setRendering(false); };
  }, [pairs, nat.w, nat.h, faceH, src, photo.morph, photo.morphAmt, photo.sigma, photo.mask, photo.depth, photo.fit]);

  return { src, natW: nat.w, natH: nat.h, href: href ?? src, report, note, rendering };
}

/** Resolve the stored asset id to its storage path once, for signing. */
function usePhotoPath(assetId: string | null): string | null {
  const [path, setPath] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    if (!assetId) { setPath(null); return; }
    void (async () => {
      const { supabase } = await import('@/integrations/supabase/client');
      const { data } = await supabase
        // soft-delete-ok: resolving the already-selected photograph by id
        .from('assets').select('file_url').eq('id', assetId).maybeSingle();
      if (live) setPath((data?.file_url as string | null) ?? null);
    })();
    return () => { live = false; };
  }, [assetId]);
  return path;
}
