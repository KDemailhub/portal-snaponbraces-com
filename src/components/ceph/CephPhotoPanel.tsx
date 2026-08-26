/**
 * CephPhotoPanel — facial photograph fitting and morphing.
 *
 * The fit is a similarity transform solved from anchors the clinician plots on
 * both the cephalogram and the photograph. The morph is then driven by the same
 * simulated soft-tissue displacement as the profile prediction, carried through
 * that transform — so the photograph never disagrees with the VTO.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Slider } from '@/components/ui/slider';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Download, Loader2, RotateCcw, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import CephImagePicker from '@/components/ceph/CephImagePicker';
import { useAssetUrl } from '@/hooks/useAssetUrl';
import type { Points, Pt } from '@/lib/ceph/landmarks';
import { LANDMARK_BY_KEY } from '@/lib/ceph/landmarks';
import {
  applySim, fieldAt, fitResidual, invertSim, simAngleDeg, simScale, simVector,
  solveSimilarity, warpImage, type AnchorPair, type FieldAnchor,
} from '@/lib/ceph/photo';

export interface PhotoState {
  assetId: string | null;
  anchors: { key: string; x: number; y: number }[];
  morph: number;
}

export const emptyPhoto = (): PhotoState => ({ assetId: null, anchors: [], morph: 100 });

interface Props {
  patientId: string;
  points: Points;
  /** predicted soft-tissue displacement in radiograph pixels, per landmark key */
  softDelta: Record<string, Pt>;
  photo: PhotoState;
  onChange: (p: PhotoState) => void;
}

export default function CephPhotoPanel({ patientId, points, softDelta, photo, onChange }: Props) {
  const url = useAssetUrl(usePhotoPath(photo.assetId), 900);
  const [nat, setNat] = useState<{ w: number; h: number } | null>(null);
  const [pick, setPick] = useState<string>('');
  const [rendering, setRendering] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);

  const placedSoft = useMemo(
    () => Object.keys(points).filter((k) => LANDMARK_BY_KEY[k]?.g === 'soft'),
    [points],
  );

  useEffect(() => {
    setNat(null); imgRef.current = null;
    if (!url) return;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => { imgRef.current = img; setNat({ w: img.naturalWidth, h: img.naturalHeight }); };
    img.src = url;
  }, [url]);

  const pairs: AnchorPair[] = useMemo(
    () => photo.anchors.filter((a) => points[a.key]).map((a) => ({ key: a.key, ceph: points[a.key], photo: { x: a.x, y: a.y } })),
    [photo.anchors, points],
  );
  const sim = useMemo(() => solveSimilarity(pairs), [pairs]);
  const residual = useMemo(() => (sim ? fitResidual(sim, pairs) : 0), [sim, pairs]);

  /** Displacement field in photograph pixels, from the simulated soft tissue. */
  const anchorsPhoto: FieldAnchor[] = useMemo(() => {
    if (!sim) return [];
    return Object.entries(softDelta)
      .filter(([k]) => points[k])
      .map(([k, d]) => ({ p: applySim(sim, points[k]), d: simVector(sim, d) }));
  }, [sim, softDelta, points]);

  const draw = useCallback(() => {
    const cv = canvasRef.current, img = imgRef.current;
    if (!cv || !img || !nat) return;
    cv.width = nat.w; cv.height = nat.h;
    const ctx = cv.getContext('2d');
    if (!ctx) return;
    if (!sim || !anchorsPhoto.length || photo.morph === 0) {
      ctx.clearRect(0, 0, nat.w, nat.h);
      ctx.drawImage(img, 0, 0, nat.w, nat.h);
      return;
    }
    const k = photo.morph / 100;
    setRendering(true);
    warpImage(ctx, img, nat.w, nat.h, (p) => {
      const d = fieldAt(p, anchorsPhoto);
      return { x: d.x * k, y: d.y * k };
    });
    setRendering(false);
  }, [nat, sim, anchorsPhoto, photo.morph]);

  useEffect(() => { draw(); }, [draw]);

  const clickPhoto = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!pick) { toast.error('Choose the landmark you are about to click on the photograph.'); return; }
    if (!nat) return;
    const r = (e.currentTarget as HTMLDivElement).getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * nat.w;
    const y = ((e.clientY - r.top) / r.height) * nat.h;
    onChange({
      ...photo,
      anchors: [...photo.anchors.filter((a) => a.key !== pick), { key: pick, x, y }],
    });
    setPick('');
  };

  const download = () => {
    const cv = canvasRef.current;
    if (!cv) return;
    const a = document.createElement('a');
    a.href = cv.toDataURL('image/png');
    a.download = 'photo-morph.png';
    a.click();
  };

  const inv = sim ? invertSim(sim) : null;

  return (
    <div className="space-y-4">
      <CephImagePicker
        patientId={patientId}
        selectedAssetId={photo.assetId}
        onSelect={(id) => onChange({ ...photo, assetId: id })}
      />

      {!photo.assetId ? (
        <p className="text-sm text-muted-foreground">
          Select or upload a lateral facial photograph. Two or three anchors shared with the cephalogram are enough to fit it.
        </p>
      ) : (
        <>
          <div className="flex flex-wrap items-end gap-2">
            <div className="space-y-1">
              <Label className="text-xs">Next anchor</Label>
              <Select value={pick} onValueChange={setPick}>
                <SelectTrigger className="h-8 w-[220px]"><SelectValue placeholder="Pick a soft-tissue landmark" /></SelectTrigger>
                <SelectContent className="max-h-72">
                  {placedSoft.length === 0 && <SelectItem value="" disabled>Place soft-tissue landmarks first</SelectItem>}
                  {placedSoft.map((k) => (
                    <SelectItem key={k} value={k}>{k} — {LANDMARK_BY_KEY[k]?.n}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <Button size="sm" variant="ghost" onClick={() => onChange({ ...photo, anchors: [] })} disabled={!photo.anchors.length}>
              <RotateCcw className="w-3.5 h-3.5 mr-1" /> Clear anchors
            </Button>
            <Button size="sm" variant="outline" onClick={download} disabled={!nat}>
              <Download className="w-3.5 h-3.5 mr-1" /> Save morph
            </Button>
            {rendering && <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" />}
          </div>

          <div className="flex flex-wrap gap-1">
            {photo.anchors.map((a) => (
              <Badge key={a.key} variant="secondary" className="gap-1">
                {a.key}
                <button
                  type="button" aria-label={`Remove ${a.key} anchor`}
                  onClick={() => onChange({ ...photo, anchors: photo.anchors.filter((x) => x.key !== a.key) })}
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </Badge>
            ))}
          </div>

          {sim ? (
            <p className="text-xs text-muted-foreground">
              Fit: scale {simScale(sim).toFixed(3)} photo-px per film-px, rotation {simAngleDeg(sim).toFixed(1)}°,
              residual {residual.toFixed(1)} px over {pairs.length} anchor(s).
              {pairs.length === 2 && ' Two anchors fit exactly — add a third to see whether the fit is honest.'}
            </p>
          ) : (
            <p className="text-xs text-amber-600 dark:text-amber-400">
              Plot at least two anchors — pick a landmark, then click the same anatomy on the photograph.
            </p>
          )}

          <div className="space-y-1">
            <span className="text-xs text-muted-foreground">Morph — {photo.morph}% of the predicted soft-tissue change</span>
            <Slider min={0} max={100} step={5} value={[photo.morph]} onValueChange={([v]) => onChange({ ...photo, morph: v })} />
          </div>

          <div
            className="relative rounded-md border overflow-hidden bg-muted/40 cursor-crosshair"
            onClick={clickPhoto}
          >
            <canvas ref={canvasRef} className="w-full block" />
            {nat && (
              <svg viewBox={`0 0 ${nat.w} ${nat.h}`} className="absolute inset-0 w-full h-full pointer-events-none">
                {photo.anchors.map((a) => (
                  <g key={a.key}>
                    <circle cx={a.x} cy={a.y} r={Math.max(4, nat.w / 160)} fill="#22d3ee" fillOpacity={0.85} stroke="#0b0b0b" strokeWidth={1} />
                    <text x={a.x + nat.w / 100} y={a.y - nat.w / 140} fontSize={nat.w / 45} fill="#22d3ee" stroke="#000" strokeWidth={nat.w / 900} paintOrder="stroke">{a.key}</text>
                  </g>
                ))}
                {inv && Object.keys(softDelta).filter((k) => points[k]).map((k) => {
                  const p = applySim(sim!, points[k]);
                  return <circle key={`g-${k}`} cx={p.x} cy={p.y} r={Math.max(2, nat.w / 320)} fill="none" stroke="#f8fafc" strokeOpacity={0.5} strokeWidth={1} />;
                })}
              </svg>
            )}
          </div>
          <p className="text-[11px] text-muted-foreground">
            The projected film landmarks are drawn faintly — if they do not sit on the matching anatomy, the fit is wrong
            and the morph is not trustworthy. A morph is an illustration of a prediction, not a photograph of an outcome.
          </p>
        </>
      )}
    </div>
  );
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
