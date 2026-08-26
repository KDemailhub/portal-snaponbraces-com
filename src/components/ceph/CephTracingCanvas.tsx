/**
 * CephTracingCanvas — the single drawing surface for the whole module.
 *
 * Three modes share one geometry so nothing has to be re-registered:
 *   landmark — click places the active landmark; markers drag and select.
 *   region   — click builds a hard-tissue region polygon (double-click closes).
 *   soft     — click builds the soft-tissue silhouette; nodes drag afterwards.
 *
 * The VTO overlay (moved regions, predicted profile, growth-only profile,
 * predicted landmarks and an optional comparison profile) is drawn on the same
 * viewBox, so zoom and pan apply to everything at once. Mouse, pen and touch all
 * drive the same pointer handlers. Coordinates are always natural image pixels,
 * so a re-render at another size is identical.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ALL_LAYERS_ON, GROUP_COLORS, LANDMARKS, LANDMARK_BY_KEY, LAYER_COLORS,
  TRACE_LINES, type Points, type Pt, type TraceLayer,
} from '@/lib/ceph/landmarks';
import { closedPath, nodePath, regionTransformAttr, type Region, type SoftNode } from '@/lib/ceph/vto';
import { toLocal, type PhotoFit } from '@/lib/ceph/photo';
import { Button } from '@/components/ui/button';
import { Minus, Plus, Maximize2, Undo2, Redo2, Hand, MousePointer2 } from 'lucide-react';

/** Keep the visible window inside the film, whatever the zoom. */
function clampPan(v: number, natSize: number, windowSize: number) {
  return Math.max(0, Math.min(Math.max(0, natSize - windowSize), v));
}

export type CanvasMode = 'landmark' | 'region' | 'soft';

/** The facial photograph, superimposed on the film under a similarity fit. */
export interface CanvasPhoto {
  href: string;
  natW: number;
  natH: number;
  fit: PhotoFit;
  opacity: number;
  show: boolean;
  /** photograph points, in photograph-local pixels */
  points: { key: string; u: number; v: number; own: boolean }[];
  /** while plotting, a click on the film records a photograph point instead */
  plotting?: boolean;
  onPlot?: (u: number, v: number) => void;
  /** while dragging, a drag moves the photograph instead of panning the film */
  dragging?: boolean;
  onDrag?: (dxCeph: number, dyCeph: number) => void;
}

export interface CanvasOverlay {
  regions: Region[];
  soft: SoftNode[];
  /** simulated silhouette (treatment, growth included when on) */
  simOutline: SoftNode[];
  /** growth-only silhouette, when a growth increment is active */
  growthOutline?: SoftNode[] | null;
  simPoints?: Points | null;
  /** a second scenario's predicted profile, for A/B comparison */
  compareOutline?: SoftNode[] | null;
  compareLabel?: string | null;
  mmPerPx: number | null;
  facing: 1 | -1;
  opacity: number;
  showSim: boolean;
  selectedUid?: number | null;
}

interface Props {
  imageUrl: string;
  points: Points;
  activeKey: string | null;
  selectedKey?: string | null;
  onSelect?: (key: string) => void;
  onPlace: (key: string, x: number, y: number) => void;
  onMove: (key: string, x: number, y: number) => void;
  onUndo?: () => void;
  onRedo?: () => void;
  canUndo?: boolean;
  canRedo?: boolean;
  layers?: Record<TraceLayer, boolean>;
  showTracing?: boolean;
  showLabels?: boolean;
  className?: string;
  /* drawing modes */
  mode?: CanvasMode;
  draft?: Pt[];
  onDraftPoint?: (p: Pt) => void;
  onDraftClose?: () => void;
  onSoftMove?: (index: number, x: number, y: number) => void;
  onRegionPick?: (uid: number) => void;
  overlay?: CanvasOverlay | null;
  photo?: CanvasPhoto | null;
  /** natural film size, once the radiograph has loaded */
  onImageSize?: (w: number, h: number) => void;
}

export default function CephTracingCanvas({
  imageUrl, points, activeKey, selectedKey = null, onSelect,
  onPlace, onMove, onUndo, onRedo, canUndo = true, canRedo = false,
  layers = ALL_LAYERS_ON, showTracing = true, showLabels = true, className,
  mode = 'landmark', draft = [], onDraftPoint, onDraftClose, onSoftMove, onRegionPick,
  overlay = null, photo = null, onImageSize,
}: Props) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [nat, setNat] = useState<{ w: number; h: number } | null>(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [panMode, setPanMode] = useState(false);
  const drag = useRef<{ key: string; moved: boolean } | null>(null);
  const softDrag = useRef<{ i: number; moved: boolean } | null>(null);
  const panning = useRef<{ x: number; y: number; ox: number; oy: number; moved: boolean } | null>(null);
  const photoDrag = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  // The native wheel listener is registered once, so it reads live view state
  // through refs rather than a stale closure.
  const view = useRef({ nat: null as { w: number; h: number } | null, zoom: 1, pan: { x: 0, y: 0 } });
  view.current = { nat, zoom, pan };
  const onImageSizeRef = useRef(onImageSize);
  onImageSizeRef.current = onImageSize;

  useEffect(() => {
    setNat(null); setZoom(1); setPan({ x: 0, y: 0 });
    const img = new Image();
    img.onload = () => {
      setNat({ w: img.naturalWidth, h: img.naturalHeight });
      onImageSizeRef.current?.(img.naturalWidth, img.naturalHeight);
    };
    img.src = imageUrl;
  }, [imageUrl]);

  /**
   * Screen point → natural image pixel.
   *
   * The SVG preserves the film's aspect ratio inside whatever box the layout
   * gives it, so there are usually empty bands at the sides or the top. Mapping
   * the element's bounding box straight onto the viewBox ignores those bands and
   * every placed point lands away from the cursor — badly so in full screen,
   * where the box is much taller than the film. The element's own screen matrix
   * accounts for the letterboxing, so it is correct at any container shape.
   */
  const toImage = useCallback((clientX: number, clientY: number) => {
    const svg = svgRef.current;
    if (!svg || !nat) return null;
    const ctm = svg.getScreenCTM();
    if (!ctm) return null;
    const pt = svg.createSVGPoint();
    pt.x = clientX; pt.y = clientY;
    const l = pt.matrixTransform(ctm.inverse());
    return { x: l.x, y: l.y };
  }, [nat]);

  /** Screen displacement → image displacement, through the same matrix. */
  const toImageDelta = useCallback((fromX: number, fromY: number, toX: number, toY: number) => {
    const a = toImage(fromX, fromY); const b = toImage(toX, toY);
    if (!a || !b) return null;
    return { dx: b.x - a.x, dy: b.y - a.y };
  }, [toImage]);


  const handleClick = (e: React.MouseEvent) => {
    if (panMode || drag.current?.moved || softDrag.current?.moved || panning.current?.moved || photoDrag.current?.moved) return;
    const p = toImage(e.clientX, e.clientY);
    if (!p) return;
    if (photo?.plotting) {
      const l = toLocal(photo.fit, p.x, p.y);
      photo.onPlot?.(l.u, l.v);
      return;
    }
    if (mode !== 'landmark') { onDraftPoint?.(p); return; }
    if (!activeKey) return;
    onPlace(activeKey, p.x, p.y);
  };

  const handleMove = (e: React.PointerEvent) => {
    const pd = photoDrag.current;
    if (pd && nat) {
      if (!pd.moved && Math.hypot(e.clientX - pd.x, e.clientY - pd.y) < 3) return;
      const d = toImageDelta(pd.x, pd.y, e.clientX, e.clientY);
      if (!d) return;
      pd.moved = true;
      pd.x = e.clientX; pd.y = e.clientY;
      photo?.onDrag?.(d.dx, d.dy);
      return;
    }
    if (drag.current) {
      const p = toImage(e.clientX, e.clientY);
      if (p) { drag.current.moved = true; onMove(drag.current.key, p.x, p.y); }
      return;
    }
    if (softDrag.current) {
      const p = toImage(e.clientX, e.clientY);
      if (p) { softDrag.current.moved = true; onSoftMove?.(softDrag.current.i, p.x, p.y); }
      return;
    }
    const st = panning.current;
    if (st && nat) {
      // A few pixels of hand tremor must never move the film out from under a
      // click that is about to place a landmark.
      if (!st.moved && Math.hypot(e.clientX - st.x, e.clientY - st.y) < 4) return;
      const d = toImageDelta(st.x, st.y, e.clientX, e.clientY);
      if (!d) return;
      st.moved = true;
      setPan({ x: st.ox - d.dx, y: st.oy - d.dy });
    }
  };


  const endDrag = () => {
    if (photoDrag.current) {
      const st = photoDrag.current;
      if (st.moved) window.setTimeout(() => { if (photoDrag.current === st) photoDrag.current = null; }, 0);
      else photoDrag.current = null;
    }
    if (drag.current) window.setTimeout(() => { drag.current = null; }, 0);
    if (softDrag.current) window.setTimeout(() => { softDrag.current = null; }, 0);
    if (panning.current?.moved) {
      const st = panning.current;
      window.setTimeout(() => { if (panning.current === st) panning.current = null; }, 0);
    } else {
      panning.current = null;
    }
  };

  /** Zoom about a fixed screen point so the anatomy under the cursor stays put. */
  const zoomAt = useCallback((factor: number, clientX?: number, clientY?: number) => {
    const svg = svgRef.current;
    const { nat: n, zoom: z, pan: p } = view.current;
    if (!svg || !n) return;
    const next = Math.max(1, Math.min(12, z * factor));
    if (next === z) return;
    const vw = n.w / z; const vh = n.h / z;
    const nvw = n.w / next; const nvh = n.h / next;
    const px = clampPan(p.x, n.w, vw); const py = clampPan(p.y, n.h, vh);
    // Anchor through the element's own matrix so the letterboxed bands around
    // the film do not skew where the cursor is taken to be.
    const ctm = clientX === undefined || clientY === undefined ? null : svg.getScreenCTM();
    let ax = px + 0.5 * vw; let ay = py + 0.5 * vh;
    if (ctm) {
      const pt = svg.createSVGPoint();
      pt.x = clientX!; pt.y = clientY!;
      const l = pt.matrixTransform(ctm.inverse());
      ax = l.x; ay = l.y;
    }
    const fx = (ax - px) / vw; const fy = (ay - py) / vh;
    setZoom(next);
    setPan({ x: ax - fx * nvw, y: ay - fy * nvh });

  }, []);

  // React attaches onWheel passively, so preventDefault there is ignored and the
  // page scrolls behind the film. Register the listener natively instead.
  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const onWheelNative = (e: WheelEvent) => {
      e.preventDefault();
      const dy = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 100 : 1);
      zoomAt(Math.exp(-dy * 0.0015), e.clientX, e.clientY);
    };
    el.addEventListener('wheel', onWheelNative, { passive: false });
    return () => el.removeEventListener('wheel', onWheelNative);
  }, [zoomAt]);

  const viewBox = useMemo(() => {
    if (!nat) return '0 0 100 100';
    const vw = nat.w / zoom; const vh = nat.h / zoom;
    return `${clampPan(pan.x, nat.w, vw)} ${clampPan(pan.y, nat.h, vh)} ${vw} ${vh}`;
  }, [nat, pan, zoom]);

  const r = nat ? Math.max(3, Math.min(nat.w, nat.h) / 220) : 4;
  const stroke = nat ? Math.max(1, Math.min(nat.w, nat.h) / 500) / zoom : 1;
  const fontSize = nat ? Math.max(8, Math.min(nat.w, nat.h) / 60) / zoom : 10;
  const ov = overlay;
  const simOpacity = ov ? Math.max(0.15, Math.min(1, ov.opacity / 100)) : 0.85;

  const hint = panMode
    ? 'Pan mode — drag to move the film'
    : mode === 'region'
      ? `Click the outline of the segment — ${draft.length} point(s). Double-click, or press Enter, to close it.`
      : mode === 'soft'
        ? `Click along the soft-tissue profile from forehead to throat — ${draft.length} node(s). Double-click, or press Enter, to finish. Existing nodes drag.`
        : activeKey
          ? `Click to place ${activeKey} — ${LANDMARK_BY_KEY[activeKey]?.n ?? ''}`
          : 'All landmarks placed — click a marker to select, arrows to nudge';

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-1 flex-wrap">
        <Button type="button" variant="outline" size="icon" className="h-7 w-7" onClick={() => zoomAt(1.25)} aria-label="Zoom in">
          <Plus className="w-3.5 h-3.5" />
        </Button>
        <Button type="button" variant="outline" size="icon" className="h-7 w-7" onClick={() => zoomAt(1 / 1.25)} aria-label="Zoom out">
          <Minus className="w-3.5 h-3.5" />
        </Button>
        <Button type="button" variant="outline" size="icon" className="h-7 w-7" onClick={() => { setZoom(1); setPan({ x: 0, y: 0 }); }} aria-label="Fit image">
          <Maximize2 className="w-3.5 h-3.5" />
        </Button>
        <Button
          type="button" variant={panMode ? 'default' : 'outline'} size="icon" className="h-7 w-7"
          onClick={() => setPanMode((v) => !v)} aria-label={panMode ? 'Switch to place mode' : 'Switch to pan mode'}
          title={panMode ? 'Pan mode — clicks pan instead of placing' : 'Place mode — click places the active landmark'}
        >
          {panMode ? <Hand className="w-3.5 h-3.5" /> : <MousePointer2 className="w-3.5 h-3.5" />}
        </Button>
        {onUndo && (
          <Button type="button" variant="outline" size="icon" className="h-7 w-7" onClick={onUndo} disabled={!canUndo} aria-label="Undo">
            <Undo2 className="w-3.5 h-3.5" />
          </Button>
        )}
        {onRedo && (
          <Button type="button" variant="outline" size="icon" className="h-7 w-7" onClick={onRedo} disabled={!canRedo} aria-label="Redo">
            <Redo2 className="w-3.5 h-3.5" />
          </Button>
        )}
        <span className="text-xs text-muted-foreground ml-2">{hint}</span>
        <span className="text-xs text-muted-foreground ml-auto">{Math.round(zoom * 100)}%</span>
      </div>

      <div className={className ?? 'rounded-md border bg-muted/40 overflow-hidden'}>
        <svg
          ref={svgRef}
          viewBox={viewBox}
          className={`w-full block touch-none select-none ${className ? 'h-full' : 'max-h-[70vh]'}`}
          style={{ cursor: photo?.dragging ? 'move' : panMode ? 'grab' : photo?.plotting || mode !== 'landmark' || activeKey ? 'crosshair' : 'default' }}
          onClick={handleClick}
          onDoubleClick={(e) => { if (mode !== 'landmark') { e.preventDefault(); onDraftClose?.(); } }}
          onPointerMove={handleMove}
          onPointerUp={endDrag}
          onPointerLeave={endDrag}
          onPointerCancel={endDrag}
          onPointerDown={(e) => {
            if (drag.current || softDrag.current) return;
            if (photo?.dragging) { photoDrag.current = { x: e.clientX, y: e.clientY, moved: false }; return; }
            panning.current = { x: e.clientX, y: e.clientY, ox: pan.x, oy: pan.y, moved: false };
          }}
        >
          <image href={imageUrl} x={0} y={0} width={nat?.w} height={nat?.h} />

          {/* ---------- facial photograph ---------- */}
          {photo && photo.show && photo.natW > 0 && (
            <g
              transform={`translate(${photo.fit.tx} ${photo.fit.ty}) rotate(${(photo.fit.rot * 180) / Math.PI}) scale(${photo.fit.s})`}
              style={{ pointerEvents: 'none' }}
            >
              <image
                href={photo.href} x={0} y={0} width={photo.natW} height={photo.natH}
                opacity={photo.opacity} preserveAspectRatio="none"
              />
              {photo.points.map((pp) => (
                <g key={`ph-${pp.key}`}>
                  <circle
                    cx={pp.u} cy={pp.v} r={(r * 1.4) / (zoom * photo.fit.s)}
                    fill={pp.own ? '#ffd166' : '#7ee2a8'} stroke="#0b1220"
                    strokeWidth={stroke / (2 * photo.fit.s)}
                  />
                  {showLabels && (
                    <text
                      x={pp.u + (r * 2) / photo.fit.s} y={pp.v - r / photo.fit.s}
                      fontSize={fontSize / photo.fit.s} fill="#ffe08a"
                      stroke="#0b1220" strokeWidth={fontSize / (14 * photo.fit.s)} paintOrder="stroke"
                    >
                      {pp.key}
                    </text>
                  )}
                </g>
              ))}
            </g>
          )}

          {showTracing && TRACE_LINES.filter((l) => layers[l.layer] !== false).map((l) => {
            const a = points[l.a]; const b = points[l.b];
            if (!a || !b) return null;
            return (
              <line
                key={`${l.a}-${l.b}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y}
                stroke={LAYER_COLORS[l.layer]} strokeWidth={stroke} strokeOpacity={0.85}
              />
            );
          })}

          {/* ---------- VTO overlay ---------- */}
          {ov && (
            <g>
              {/* original soft profile */}
              {ov.soft.length > 1 && (
                <path d={nodePath(ov.soft)} fill="none" stroke="#f8fafc" strokeWidth={stroke * 1.2}
                  strokeOpacity={0.6} strokeDasharray={`${stroke * 4} ${stroke * 3}`} />
              )}
              {/* growth-only profile */}
              {ov.showSim && ov.growthOutline && ov.growthOutline.length > 1 && (
                <path d={nodePath(ov.growthOutline)} fill="none" stroke="#f59e0b"
                  strokeWidth={stroke * 1.4} strokeOpacity={simOpacity * 0.8}
                  strokeDasharray={`${stroke * 6} ${stroke * 3}`} />
              )}
              {/* comparison scenario profile */}
              {ov.showSim && ov.compareOutline && ov.compareOutline.length > 1 && (
                <path d={nodePath(ov.compareOutline)} fill="none" stroke="#a855f7"
                  strokeWidth={stroke * 1.6} strokeOpacity={simOpacity * 0.9}
                  strokeDasharray={`${stroke * 2} ${stroke * 2}`} />
              )}
              {/* predicted profile */}
              {ov.showSim && ov.simOutline.length > 1 && (
                <path d={nodePath(ov.simOutline)} fill="none" stroke="#22d3ee" strokeWidth={stroke * 2} strokeOpacity={simOpacity} />
              )}
              {/* regions: original in outline, moved copy filled */}
              {ov.regions.map((rg) => rg.poly.length > 2 && (
                <g key={rg.uid}>
                  <path d={closedPath(rg.poly, rg.smooth)} fill="none" stroke="#94a3b8"
                    strokeWidth={stroke} strokeOpacity={0.5} strokeDasharray={`${stroke * 3} ${stroke * 3}`} />
                  {ov.showSim && (
                    <path
                      d={closedPath(rg.poly, rg.smooth)}
                      transform={regionTransformAttr(rg, ov.mmPerPx, ov.facing)}
                      fill={ov.selectedUid === rg.uid ? '#22d3ee' : '#38bdf8'}
                      fillOpacity={ov.selectedUid === rg.uid ? 0.22 : 0.12}
                      stroke={ov.selectedUid === rg.uid ? '#22d3ee' : '#38bdf8'}
                      strokeWidth={stroke * 1.4} strokeOpacity={simOpacity}
                      style={{ cursor: 'pointer' }}
                      onClick={(e) => { e.stopPropagation(); onRegionPick?.(rg.uid); }}
                    />
                  )}
                </g>
              ))}
              {/* soft nodes, draggable in soft mode */}
              {mode === 'soft' && ov.soft.map((n, i) => (
                <circle
                  key={`sn-${i}`} cx={n.x} cy={n.y} r={(r * 1.4) / zoom}
                  fill="#f8fafc" fillOpacity={0.9} stroke="#0b0b0b" strokeWidth={stroke / 2}
                  style={{ cursor: 'move' }}
                  onPointerDown={(e) => {
                    if (panMode) return;
                    e.stopPropagation();
                    (e.target as Element).setPointerCapture?.(e.pointerId);
                    softDrag.current = { i, moved: false };
                  }}
                />
              ))}
              {/* predicted landmark ghosts */}
              {ov.showSim && ov.simPoints && Object.entries(ov.simPoints).map(([k, p]) => {
                const orig = points[k];
                if (!orig || (Math.abs(orig.x - p.x) < 0.4 && Math.abs(orig.y - p.y) < 0.4)) return null;
                return (
                  <g key={`sp-${k}`}>
                    <line x1={orig.x} y1={orig.y} x2={p.x} y2={p.y} stroke="#22d3ee" strokeWidth={stroke * 0.8} strokeOpacity={simOpacity * 0.7} />
                    <circle cx={p.x} cy={p.y} r={(r * 1.3) / zoom} fill="none" stroke="#22d3ee" strokeWidth={stroke} strokeOpacity={simOpacity} />
                  </g>
                );
              })}
            </g>
          )}

          {/* ---------- in-progress draft ---------- */}
          {mode !== 'landmark' && draft.length > 0 && (
            <g>
              <path
                d={mode === 'region' && draft.length > 2 ? `${nodePath(draft)} Z` : nodePath(draft)}
                fill={mode === 'region' ? '#f472b6' : 'none'} fillOpacity={0.12}
                stroke="#f472b6" strokeWidth={stroke * 1.8} strokeOpacity={0.95}
              />
              {draft.map((p, i) => (
                <circle key={`d-${i}`} cx={p.x} cy={p.y} r={(r * 1.2) / zoom} fill="#f472b6" stroke="#0b0b0b" strokeWidth={stroke / 2} />
              ))}
            </g>
          )}

          {LANDMARKS.map((lm) => {
            const p = points[lm.k];
            if (!p) return null;
            const color = GROUP_COLORS[lm.g];
            const sel = selectedKey === lm.k;
            const rr = (r * 2) / zoom;
            return (
              <g key={lm.k}>
                {sel && (
                  <circle cx={p.x} cy={p.y} r={rr * 2.2} fill="none" stroke={color} strokeWidth={stroke} strokeOpacity={0.9} />
                )}
                <circle
                  cx={p.x} cy={p.y} r={rr} fill={color} fillOpacity={0.9}
                  stroke="#0b0b0b" strokeWidth={stroke / 2}
                  style={{ cursor: mode === 'landmark' ? 'move' : 'default' }}
                  onPointerDown={(e) => {
                    if (panMode || mode !== 'landmark') return;
                    e.stopPropagation();
                    (e.target as Element).setPointerCapture?.(e.pointerId);
                    drag.current = { key: lm.k, moved: false };
                    onSelect?.(lm.k);
                  }}
                />
                {showLabels && (
                  <text
                    x={p.x + rr * 1.5} y={p.y - rr} fontSize={fontSize} fill={color}
                    stroke="#000" strokeWidth={fontSize / 14} paintOrder="stroke"
                  >
                    {lm.k}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}
