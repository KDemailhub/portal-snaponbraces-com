/**
 * CephPhotoPanel — the facial photograph instrument.
 *
 * The picture itself lives on the tracing surface, so this panel is the control
 * side of it: selection, placement, the fit and its residual, the photographic
 * point set, the photographic analysis, and the morph with its anatomical mask.
 * Every value here is derived from the analysis row, so it resumes anywhere.
 */
import { useMemo } from 'react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';
import { Loader2, MousePointerClick, Move, RotateCcw, Target } from 'lucide-react';
import { toast } from 'sonner';
import CephImagePicker from '@/components/ceph/CephImagePicker';
import type { Points, Pt } from '@/lib/ceph/landmarks';
import { LANDMARK_BY_KEY } from '@/lib/ceph/landmarks';
import {
  PH_NEEDS, PH_NORMS, PH_OWN, PH_OWN_BY, PH_SHARED, fitAbout, fitPin, initialFit,
  phCompute, solveFit, toCeph, type MorphReport, type PhotoState,
} from '@/lib/ceph/photo';

interface Props {
  patientId: string;
  points: Points;
  mmPerPx: number | null;
  photo: PhotoState;
  onChange: (p: PhotoState) => void;
  natW: number;
  natH: number;
  filmW: number;
  filmH: number;
  /** the point currently armed for plotting, lifted so the film can record it */
  plotting: string | null;
  onPlotting: (key: string | null) => void;
  dragging: boolean;
  onDragging: (v: boolean) => void;
  report: MorphReport | null;
  note: string | null;
  rendering: boolean;
}

export default function CephPhotoPanel({
  patientId, points, mmPerPx, photo, onChange, natW, natH, filmW, filmH,
  plotting, onPlotting, dragging, onDragging, report, note, rendering,
}: Props) {
  const set = (p: Partial<PhotoState>) => onChange({ ...photo, ...p });
  const mm = (px: number) => (mmPerPx === null ? null : px * mmPerPx);
  const loaded = !!photo.assetId && natW > 0;

  /** A photograph key resolved into cephalogram space. */
  const P = (k: string): Pt | null => {
    const l = photo.lm[k];
    if (l) return toCeph(photo.fit, l.u, l.v);
    return points[k] ?? null;
  };

  const shared = PH_SHARED.filter((k) => LANDMARK_BY_KEY[k]);
  const anchorKeys = Object.keys(photo.fitLocal);
  const results = useMemo(
    () => phCompute((k) => {
      const l = photo.lm[k];
      if (l) return toCeph(photo.fit, l.u, l.v);
      return points[k] ?? null;
    }, mmPerPx),
    [photo.lm, photo.fit, points, mmPerPx],
  );

  const solve = () => {
    const pairs = anchorKeys
      .filter((k) => points[k])
      .map((k) => ({ key: k, local: photo.fitLocal[k], ceph: points[k] }));
    if (pairs.length < 2) { toast.error('Plot at least two anchors that are also placed on the cephalogram.'); return; }
    const out = solveFit(pairs);
    if (!out) { toast.error('The anchors coincide on the photograph — pick points that are far apart.'); return; }
    set({ fit: out.fit, rms: out.rms, accepted: true });
    toast.success('Fit solved and accepted.');
  };

  const resetPlacement = () => {
    if (!natW || !natH) return;
    set({ fit: initialFit(natW, natH, filmW || natW, filmH || natH), rms: null, accepted: false });
  };

  const rotate = (deg: number) => {
    const pin = fitPin(photo, natW, natH);
    set({ fit: fitAbout(photo.fit, pin, (deg * Math.PI) / 180, photo.fit.s), accepted: false });
  };
  const rescale = (s: number) => {
    const pin = fitPin(photo, natW, natH);
    set({ fit: fitAbout(photo.fit, pin, photo.fit.rot, s), accepted: false });
  };

  const plot = (key: string) => {
    if (!loaded) { toast.error('Load a photograph first.'); return; }
    onPlotting(plotting === key ? null : key);
    onDragging(false);
  };

  const rmsMM = photo.rms === null ? null : mm(photo.rms);
  const scaleHint = mmPerPx === null ? null : (photo.fit.s / mmPerPx);

  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <CephImagePicker
          patientId={patientId}
          selectedAssetId={photo.assetId}
          onSelect={(id) => onChange({
            ...photo, assetId: id, fit: { tx: 0, ty: 0, s: 1, rot: 0 },
            fitLocal: {}, lm: {}, accepted: false, rms: null,
          })}
        />
        <p className="text-xs text-muted-foreground">
          Use a lateral photograph in natural head position, taken on the same side as the cephalogram. The
          photograph is never resampled while it is placed: it sits over the film under a similarity transform, so
          no anatomy is distorted during fitting.
        </p>
      </div>

      {!loaded ? (
        <p className="text-sm text-muted-foreground">
          Select or upload a lateral facial photograph to begin.
        </p>
      ) : (
        <>
          {/* ---------------- placement ---------------- */}
          <section className="space-y-3">
            <h4 className="text-sm font-medium">Placement</h4>
            <p className="text-xs text-muted-foreground">
              Dragging the photograph moves it. Rotation and scale act about the pin — the first fit anchor, or the
              image centre when no anchor is set.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant={dragging ? 'default' : 'outline'} onClick={() => { onDragging(!dragging); onPlotting(null); }}>
                <Move className="w-3.5 h-3.5 mr-1" /> {dragging ? 'Dragging — click to stop' : 'Drag photo'}
              </Button>
              <Button size="sm" variant="outline" onClick={solve}>
                <Target className="w-3.5 h-3.5 mr-1" /> Solve fit
              </Button>
              <Button size="sm" variant="ghost" onClick={resetPlacement}>
                <RotateCcw className="w-3.5 h-3.5 mr-1" /> Reset placement
              </Button>
              {rendering && <Loader2 className="w-4 h-4 animate-spin text-muted-foreground self-center" />}
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <span className="text-xs text-muted-foreground">Rotation — {((photo.fit.rot * 180) / Math.PI).toFixed(1)}°</span>
                <Slider
                  min={-30} max={30} step={0.5}
                  value={[(photo.fit.rot * 180) / Math.PI]}
                  onValueChange={([v]) => rotate(v)}
                />
              </div>
              <div className="space-y-1">
                <span className="text-xs text-muted-foreground">Scale — ×{photo.fit.s.toFixed(3)}</span>
                <Slider
                  min={0.1} max={4} step={0.005}
                  value={[photo.fit.s]}
                  onValueChange={([v]) => rescale(v)}
                />
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <span className="text-xs text-muted-foreground">Photograph opacity — {Math.round(photo.opacity * 100)}%</span>
                <Slider min={0} max={100} step={5} value={[photo.opacity * 100]} onValueChange={([v]) => set({ opacity: v / 100 })} />
              </div>
              <div className="flex items-center justify-between gap-2">
                <Label className="text-xs">Show photograph on the film</Label>
                <Switch checked={photo.show} onCheckedChange={(v) => set({ show: v })} />
              </div>
            </div>
          </section>

          {/* ---------------- anchors ---------------- */}
          <section className="space-y-2">
            <h4 className="text-sm font-medium">Fit anchors</h4>
            <p className="text-xs text-muted-foreground">
              Pick two or three soft-tissue landmarks already placed on the cephalogram, then click the same anatomy
              on the photograph. The transform is solved exactly for two anchors and by least squares for three or more.
            </p>
            <div className="flex flex-wrap gap-1">
              {shared.map((k) => {
                const placed = !!points[k];
                const set2 = !!photo.fitLocal[k];
                return (
                  <Button
                    key={`fit-${k}`} size="sm"
                    variant={plotting === `fit:${k}` ? 'default' : set2 ? 'secondary' : 'outline'}
                    className="h-7 px-2 text-xs"
                    disabled={!placed}
                    title={placed ? 'Click, then click the same point on the photograph' : 'Place this landmark on the cephalogram first'}
                    onClick={() => plot(`fit:${k}`)}
                  >
                    {k}
                  </Button>
                );
              })}
            </div>
            {photo.rms === null ? (
              <p className="text-xs text-amber-600 dark:text-amber-400">No fit accepted yet — the analysis below is provisional.</p>
            ) : (
              <p className="text-xs text-muted-foreground">
                Residual {rmsMM !== null ? `${rmsMM.toFixed(1)} mm` : `${photo.rms.toFixed(1)} px`} over {anchorKeys.length} anchor(s).
                {scaleHint !== null && ` The photograph inherits the film calibration: ${(scaleHint).toFixed(2)} photograph px per mm.`}
                {' '}
                {rmsMM !== null && rmsMM > 4
                  ? 'That is a large residual — check that the anchors mark the same anatomy on both images, and that the head position matches.'
                  : 'That is an acceptable superimposition.'}
              </p>
            )}
          </section>

          {/* ---------------- points ---------------- */}
          <section className="space-y-2">
            <h4 className="text-sm font-medium">Photograph points</h4>
            <p className="text-xs text-muted-foreground">
              Shared soft-tissue points are taken straight from the cephalometric tracing — re-plot one only if the
              photograph disagrees with the film. Photograph-only points are plotted here. All of them are stored in
              photograph coordinates, so they follow the picture through any later nudge, rotation or scaling.
            </p>
            <div className="flex flex-wrap gap-1">
              {shared.map((k) => (
                <Button
                  key={`lm-${k}`} size="sm"
                  variant={plotting === `lm:${k}` ? 'default' : photo.lm[k] ? 'secondary' : 'outline'}
                  className={`h-7 px-2 text-xs ${photo.lm[k] ? '' : 'border-dashed'}`}
                  disabled={!points[k] && !photo.lm[k]}
                  onClick={() => plot(`lm:${k}`)}
                >
                  {k}
                </Button>
              ))}
            </div>
            <div className="flex flex-wrap gap-1">
              {PH_OWN.map((p) => (
                <Button
                  key={`own-${p.k}`} size="sm"
                  variant={plotting === `lm:${p.k}` ? 'default' : photo.lm[p.k] ? 'secondary' : 'outline'}
                  className="h-7 px-2 text-xs"
                  title={`${p.n} — ${p.d}`}
                  onClick={() => plot(`lm:${p.k}`)}
                >
                  {p.k}
                </Button>
              ))}
            </div>
            {plotting && (
              <p className="text-xs text-primary flex items-center gap-1">
                <MousePointerClick className="w-3.5 h-3.5" />
                Click {plotting.slice(plotting.indexOf(':') + 1)} on the photograph.
              </p>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="secondary">{Object.keys(photo.lm).length} plotted</Badge>
              <Button size="sm" variant="ghost" onClick={() => set({ lm: {} })} disabled={!Object.keys(photo.lm).length}>
                Clear photograph points
              </Button>
              <Button size="sm" variant="ghost" onClick={() => set({ fitLocal: {}, rms: null, accepted: false })} disabled={!anchorKeys.length}>
                Clear anchors
              </Button>
            </div>
          </section>

          {/* ---------------- analysis ---------------- */}
          <section className="space-y-2">
            <h4 className="text-sm font-medium">Photographic analysis</h4>
            {mmPerPx === null && (
              <p className="text-xs text-amber-600 dark:text-amber-400">
                The cephalogram is not calibrated, so photographic millimetre values are suppressed. Angles and
                proportions remain valid.
              </p>
            )}
            <div className="rounded-md border overflow-hidden">
              <table className="w-full text-xs">
                <thead className="bg-muted/60">
                  <tr>
                    <th className="text-left p-2 font-medium">Parameter</th>
                    <th className="text-right p-2 font-medium">Norm</th>
                    <th className="text-right p-2 font-medium">Value</th>
                  </tr>
                </thead>
                <tbody>
                  {PH_NORMS.map((n) => {
                    const v = results[n.k];
                    const has = typeof v === 'number' && Number.isFinite(v);
                    const missing = (PH_NEEDS[n.k] ?? []).filter((k) => !photo.lm[k] && !points[k]);
                    const unit = n.u === '%' ? ' %' : n.u === 'mm' ? ' mm' : '°';
                    const txt = has
                      ? `${v.toFixed(1)}${unit}`
                      : n.u === 'mm' && mmPerPx === null && !missing.length
                        ? 'needs calibration'
                        : missing.length ? `needs ${missing.join(', ')}` : '—';
                    const tone = !has ? 'text-muted-foreground'
                      : v < n.lo ? 'text-amber-600 dark:text-amber-400'
                        : v > n.hi ? 'text-rose-600 dark:text-rose-400'
                          : 'text-emerald-600 dark:text-emerald-400';
                    return (
                      <tr key={n.k} className="border-t">
                        <td className="p-2">{n.n}</td>
                        <td className="p-2 text-right text-muted-foreground">{n.lo}–{n.hi}{unit}</td>
                        <td className={`p-2 text-right font-medium ${tone}`}>{txt}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          {/* ---------------- morph ---------------- */}
          <section className="space-y-3">
            <h4 className="text-sm font-medium">Predicted photograph</h4>
            <p className="text-xs text-muted-foreground">
              The photograph is warped by the same displacement field that moves the soft-tissue silhouette in the
              VTO, so the predicted profile and the predicted face stay in agreement. The anatomical mask confines
              the warp to the tissue that actually responds to the planned movement — the profile envelope between
              the highest and lowest moving nodes — so forehead, orbits, ear and background stay untouched.
            </p>
            <div className="flex items-center justify-between gap-2">
              <Label className="text-xs">Morph the photograph with the VTO</Label>
              <Switch checked={photo.morph} onCheckedChange={(v) => set({ morph: v })} />
            </div>
            <div className="flex items-center justify-between gap-2">
              <Label className="text-xs">Anatomical mask</Label>
              <Switch checked={photo.mask} onCheckedChange={(v) => set({ mask: v })} />
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1">
                <span className="text-xs text-muted-foreground">Amount — {Math.round(photo.morphAmt * 100)}%</span>
                <Slider min={0} max={100} step={5} value={[photo.morphAmt * 100]} onValueChange={([v]) => set({ morphAmt: v / 100 })} />
              </div>
              <div className="space-y-1">
                <span className="text-xs text-muted-foreground">Falloff — {photo.sigma.toFixed(2)}</span>
                <Slider min={4} max={40} step={1} value={[photo.sigma * 100]} onValueChange={([v]) => set({ sigma: v / 100 })} />
              </div>
              <div className="space-y-1">
                <span className="text-xs text-muted-foreground">Mask depth — {photo.depth.toFixed(2)}</span>
                <Slider min={4} max={40} step={1} value={[photo.depth * 100]} onValueChange={([v]) => set({ depth: v / 100 })} disabled={!photo.mask} />
              </div>
            </div>
            <p className="text-[11px] text-muted-foreground">
              {note ?? (report
                ? `Photograph warped by the VTO soft-tissue field · largest node displacement ${fmt(mm(report.maxNodeDisplacementPx), report.maxNodeDisplacementPx)} · largest warp on the picture ${fmt(mm(report.maxWarpPx), report.maxWarpPx)}`
                + (report.masked
                  ? ` · mask on: ${report.movingNodes} moving node${report.movingNodes === 1 ? '' : 's'} over a ${fmt(mm(report.spanPx), report.spanPx, 0)} vertical span, tissue depth ${photo.depth.toFixed(2)} of face height — forehead, orbits, ear and background untouched`
                  : ' · mask off: the whole picture is free to move')
                + ` · falloff ${photo.sigma.toFixed(2)} of face height · amount ${Math.round(photo.morphAmt * 100)}%.`
                : 'Trace the soft-tissue profile and move a segment to drive the morph.')}
            </p>
            <p className="text-[11px] text-muted-foreground">
              A morph is an illustration of a prediction, not a photograph of an outcome.
            </p>
          </section>
        </>
      )}
    </div>
  );
}

function fmt(mmValue: number | null, px: number, dp = 1): string {
  return mmValue !== null ? `${mmValue.toFixed(dp)} mm` : `${px.toFixed(dp)} px`;
}
