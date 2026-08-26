/**
 * CephTracingCanvas — landmark placement on the signed radiograph.
 *
 * Click places the active landmark; existing markers can be dragged or selected
 * (selection is what keyboard nudging acts on). Zoom with the wheel or the
 * buttons, pan by dragging the background or holding pan mode. All coordinates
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
  const panning = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);

  useEffect(() => {
    setNat(null); setZoom(1); setPan({ x: 0, y: 0 });
    const img = new Image();
    img.onload = () => setNat({ w: img.naturalWidth, h: img.naturalHeight });
    img.src = imageUrl;
  }, [imageUrl]);

  const toImage = useCallback((clientX: number, clientY: number) => {
    const svg = svgRef.current;
    if (!svg || !nat) return null;
    const r = svg.getBoundingClientRect();
    const vw = nat.w / zoom; const vh = nat.h / zoom;
    const x = pan.x + ((clientX - r.left) / r.width) * vw;
    const y = pan.y + ((clientY - r.top) / r.height) * vh;
    return { x, y };
  }, [nat, pan, zoom]);

  const handleClick = (e: React.MouseEvent) => {
    if (panMode || !activeKey || drag.current?.moved || panning.current) return;
    const p = toImage(e.clientX, e.clientY);
    if (!p) return;
    onPlace(activeKey, p.x, p.y);
  };

  const handleMove = (e: React.MouseEvent) => {
    if (drag.current) {
      const p = toImage(e.clientX, e.clientY);
      if (p) { drag.current.moved = true; onMove(drag.current.key, p.x, p.y); }
      return;
    }
    if (panning.current && nat) {
      const r = svgRef.current!.getBoundingClientRect();
      const vw = nat.w / zoom; const vh = nat.h / zoom;
      const dx = ((e.clientX - panning.current.x) / r.width) * vw;
      const dy = ((e.clientY - panning.current.y) / r.height) * vh;
      setPan({ x: panning.current.ox - dx, y: panning.current.oy - dy });
    }
  };

  const endDrag = () => {
    if (drag.current) window.setTimeout(() => { drag.current = null; }, 0);
    panning.current = null;
  };

  const onWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    setZoom((z) => Math.max(1, Math.min(8, z * (e.deltaY < 0 ? 1.15 : 1 / 1.15))));
  };

  const viewBox = useMemo(() => {
    if (!nat) return '0 0 100 100';
    const vw = nat.w / zoom; const vh = nat.h / zoom;
    const x = Math.max(0, Math.min(nat.w - vw, pan.x));
    const y = Math.max(0, Math.min(nat.h - vh, pan.y));
    return `${x} ${y} ${vw} ${vh}`;
  }, [nat, pan, zoom]);

  const r = nat ? Math.max(3, Math.min(nat.w, nat.h) / 220) : 4;
  const stroke = nat ? Math.max(1, Math.min(nat.w, nat.h) / 500) / zoom : 1;
  const fontSize = nat ? Math.max(8, Math.min(nat.w, nat.h) / 60) / zoom : 10;

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-1 flex-wrap">
        <Button type="button" variant="outline" size="icon" className="h-7 w-7" onClick={() => setZoom((z) => Math.min(8, z * 1.25))} aria-label="Zoom in">
          <Plus className="w-3.5 h-3.5" />
        </Button>
        <Button type="button" variant="outline" size="icon" className="h-7 w-7" onClick={() => setZoom((z) => Math.max(1, z / 1.25))} aria-label="Zoom out">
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
          onMouseMove={handleMove}
          onMouseUp={endDrag}
          onMouseLeave={endDrag}
          onWheel={onWheel}
          onMouseDown={(e) => {
            if (drag.current) return;
            panning.current = { x: e.clientX, y: e.clientY, ox: pan.x, oy: pan.y };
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
                  onMouseDown={(e) => {
                    if (panMode) return;
                    e.stopPropagation();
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
