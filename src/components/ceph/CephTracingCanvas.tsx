/**
 * CephTracingCanvas — landmark placement on the signed radiograph.
 *
 * Click places the active landmark; existing markers can be dragged or selected
 * (selection is what keyboard nudging acts on). Zoom with the wheel or the
 * buttons (cursor-anchored), pan by dragging the background or in pan mode.
 * Mouse, pen and touch all drive the same pointer handlers. All coordinates
 * are stored in natural image pixels, so a re-render at another size is
 * identical.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ALL_LAYERS_ON, GROUP_COLORS, LANDMARKS, LANDMARK_BY_KEY, LAYER_COLORS,
  TRACE_LINES, type Points, type TraceLayer,
} from '@/lib/ceph/landmarks';
import { Button } from '@/components/ui/button';
import { Minus, Plus, Maximize2, Undo2, Redo2, Hand, MousePointer2 } from 'lucide-react';

/** Keep the visible window inside the film, whatever the zoom. */
function clampPan(v: number, natSize: number, windowSize: number) {
  return Math.max(0, Math.min(Math.max(0, natSize - windowSize), v));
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
}

export default function CephTracingCanvas({
  imageUrl, points, activeKey, selectedKey = null, onSelect,
  onPlace, onMove, onUndo, onRedo, canUndo = true, canRedo = false,
  layers = ALL_LAYERS_ON, showTracing = true, showLabels = true, className,
}: Props) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [nat, setNat] = useState<{ w: number; h: number } | null>(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [panMode, setPanMode] = useState(false);
  const drag = useRef<{ key: string; moved: boolean } | null>(null);
  const panning = useRef<{ x: number; y: number; ox: number; oy: number; moved: boolean } | null>(null);
  // The native wheel listener is registered once, so it reads live view state
  // through refs rather than a stale closure.
  const view = useRef({ nat: null as { w: number; h: number } | null, zoom: 1, pan: { x: 0, y: 0 } });
  view.current = { nat, zoom, pan };

  useEffect(() => {
    setNat(null); setZoom(1); setPan({ x: 0, y: 0 });
    const img = new Image();
    img.onload = () => setNat({ w: img.naturalWidth, h: img.naturalHeight });
    img.src = imageUrl;
  }, [imageUrl]);

  /** Screen point → natural image pixel, using the current viewBox window. */
  const toImage = useCallback((clientX: number, clientY: number) => {
    const svg = svgRef.current;
    if (!svg || !nat) return null;
    const r = svg.getBoundingClientRect();
    const vw = nat.w / zoom; const vh = nat.h / zoom;
    const x = clampPan(pan.x, nat.w, vw) + ((clientX - r.left) / r.width) * vw;
    const y = clampPan(pan.y, nat.h, vh) + ((clientY - r.top) / r.height) * vh;
    return { x, y };
  }, [nat, pan, zoom]);

  const handleClick = (e: React.MouseEvent) => {
    if (panMode || !activeKey || drag.current?.moved || panning.current?.moved) return;
    const p = toImage(e.clientX, e.clientY);
    if (!p) return;
    onPlace(activeKey, p.x, p.y);
  };

  const handleMove = (e: React.PointerEvent) => {
    if (drag.current) {
      const p = toImage(e.clientX, e.clientY);
      if (p) { drag.current.moved = true; onMove(drag.current.key, p.x, p.y); }
      return;
    }
    const st = panning.current;
    if (st && nat) {
      const r = svgRef.current!.getBoundingClientRect();
      // A few pixels of hand tremor must never move the film out from under a
      // click that is about to place a landmark.
      if (!st.moved && Math.hypot(e.clientX - st.x, e.clientY - st.y) < 4) return;
      st.moved = true;
      const vw = nat.w / zoom; const vh = nat.h / zoom;
      const dx = ((e.clientX - st.x) / r.width) * vw;
      const dy = ((e.clientY - st.y) / r.height) * vh;
      setPan({ x: st.ox - dx, y: st.oy - dy });
    }
  };

  const endDrag = () => {
    if (drag.current) window.setTimeout(() => { drag.current = null; }, 0);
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
    const r = svg.getBoundingClientRect();
    const fx = clientX === undefined ? 0.5 : (clientX - r.left) / r.width;
    const fy = clientY === undefined ? 0.5 : (clientY - r.top) / r.height;
    const vw = n.w / z; const vh = n.h / z;
    const nvw = n.w / next; const nvh = n.h / next;
    const ax = clampPan(p.x, n.w, vw) + fx * vw;
    const ay = clampPan(p.y, n.h, vh) + fy * vh;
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
        <span className="text-xs text-muted-foreground ml-2">
          {panMode
            ? 'Pan mode — drag to move the film'
            : activeKey
              ? `Click to place ${activeKey} — ${LANDMARK_BY_KEY[activeKey]?.n ?? ''}`
              : 'All landmarks placed — click a marker to select, arrows to nudge'}
        </span>
        <span className="text-xs text-muted-foreground ml-auto">{Math.round(zoom * 100)}%</span>
      </div>

      <div className={className ?? 'rounded-md border bg-muted/40 overflow-hidden'}>
        <svg
          ref={svgRef}
          viewBox={viewBox}
          className={`w-full block touch-none select-none ${className ? 'h-full' : 'max-h-[70vh]'}`}
          style={{ cursor: panMode ? 'grab' : activeKey ? 'crosshair' : 'default' }}
          onClick={handleClick}
          onPointerMove={handleMove}
          onPointerUp={endDrag}
          onPointerLeave={endDrag}
          onPointerCancel={endDrag}
          onPointerDown={(e) => {
            if (drag.current) return;
            panning.current = { x: e.clientX, y: e.clientY, ox: pan.x, oy: pan.y, moved: false };
          }}
        >
          <image href={imageUrl} x={0} y={0} width={nat?.w} height={nat?.h} />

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
                  style={{ cursor: 'move' }}
                  onPointerDown={(e) => {
                    if (panMode) return;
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
