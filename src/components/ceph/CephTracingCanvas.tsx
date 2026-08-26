/**
 * CephTracingCanvas — landmark placement on the signed radiograph.
 *
 * Click places the active landmark; existing markers can be dragged. Zoom with
 * the wheel or the buttons, pan by dragging the background. All coordinates are
 * stored in natural image pixels, so a re-render at another size is identical.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { GROUP_COLORS, LANDMARKS, LANDMARK_BY_KEY, TRACE_LINES, type Points } from '@/lib/ceph/landmarks';
import { Button } from '@/components/ui/button';
import { Minus, Plus, Maximize2, Undo2 } from 'lucide-react';

interface Props {
  imageUrl: string;
  points: Points;
  activeKey: string | null;
  onPlace: (key: string, x: number, y: number) => void;
  onMove: (key: string, x: number, y: number) => void;
  onUndo?: () => void;
  showTracing?: boolean;
  showLabels?: boolean;
}

export default function CephTracingCanvas({
  imageUrl, points, activeKey, onPlace, onMove, onUndo,
  showTracing = true, showLabels = true,
}: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [nat, setNat] = useState<{ w: number; h: number } | null>(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const drag = useRef<{ key: string } | null>(null);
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
    if (!activeKey || drag.current || panning.current) return;
    const p = toImage(e.clientX, e.clientY);
    if (!p) return;
    onPlace(activeKey, p.x, p.y);
  };

  const handleMove = (e: React.MouseEvent) => {
    if (drag.current) {
      const p = toImage(e.clientX, e.clientY);
      if (p) onMove(drag.current.key, p.x, p.y);
      return;
    }
    if (panning.current && nat) {
      const svg = svgRef.current!;
      const r = svg.getBoundingClientRect();
      const vw = nat.w / zoom; const vh = nat.h / zoom;
      const dx = ((e.clientX - panning.current.x) / r.width) * vw;
      const dy = ((e.clientY - panning.current.y) / r.height) * vh;
      setPan({ x: panning.current.ox - dx, y: panning.current.oy - dy });
    }
  };

  const endDrag = () => { drag.current = null; panning.current = null; };

  const onWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const next = Math.max(1, Math.min(8, zoom * (e.deltaY < 0 ? 1.15 : 1 / 1.15)));
    setZoom(next);
  };

  const viewBox = useMemo(() => {
    if (!nat) return '0 0 100 100';
    const vw = nat.w / zoom; const vh = nat.h / zoom;
    const x = Math.max(0, Math.min(nat.w - vw, pan.x));
    const y = Math.max(0, Math.min(nat.h - vh, pan.y));
    return `${x} ${y} ${vw} ${vh}`;
  }, [nat, pan, zoom]);

  const r = nat ? Math.max(3, Math.min(nat.w, nat.h) / 220 / zoom * zoom) : 4;
  const stroke = nat ? Math.max(1, Math.min(nat.w, nat.h) / 500) / zoom : 1;
  const fontSize = nat ? Math.max(8, Math.min(nat.w, nat.h) / 60) / zoom : 10;

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-1">
        <Button type="button" variant="outline" size="icon" className="h-7 w-7" onClick={() => setZoom((z) => Math.min(8, z * 1.25))} aria-label="Zoom in">
          <Plus className="w-3.5 h-3.5" />
        </Button>
        <Button type="button" variant="outline" size="icon" className="h-7 w-7" onClick={() => setZoom((z) => Math.max(1, z / 1.25))} aria-label="Zoom out">
          <Minus className="w-3.5 h-3.5" />
        </Button>
        <Button type="button" variant="outline" size="icon" className="h-7 w-7" onClick={() => { setZoom(1); setPan({ x: 0, y: 0 }); }} aria-label="Fit image">
          <Maximize2 className="w-3.5 h-3.5" />
        </Button>
        {onUndo && (
          <Button type="button" variant="outline" size="sm" className="h-7" onClick={onUndo}>
            <Undo2 className="w-3.5 h-3.5 mr-1" /> Undo point
          </Button>
        )}
        <span className="text-xs text-muted-foreground ml-2">
          {activeKey
            ? `Click to place ${activeKey} — ${LANDMARK_BY_KEY[activeKey]?.n ?? ''}`
            : 'All landmarks placed — drag any marker to refine'}
        </span>
        <span className="text-xs text-muted-foreground ml-auto">{Math.round(zoom * 100)}%</span>
      </div>

      <div ref={wrapRef} className="rounded-md border bg-muted/40 overflow-hidden">
        <svg
          ref={svgRef}
          viewBox={viewBox}
          className="w-full max-h-[70vh] block touch-none select-none"
          style={{ cursor: activeKey ? 'crosshair' : 'grab' }}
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

          {showTracing && TRACE_LINES.map((l) => {
            const a = points[l.a]; const b = points[l.b];
            if (!a || !b) return null;
            return (
              <line
                key={`${l.a}-${l.b}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y}
                stroke="#7dd3fc" strokeWidth={stroke} strokeOpacity={0.85}
              />
            );
          })}

          {LANDMARKS.map((lm) => {
            const p = points[lm.k];
            if (!p) return null;
            const color = GROUP_COLORS[lm.g];
            return (
              <g key={lm.k}>
                <circle
                  cx={p.x} cy={p.y} r={r * 2} fill={color} fillOpacity={0.9}
                  stroke="#0b0b0b" strokeWidth={stroke / 2}
                  style={{ cursor: 'move' }}
                  onMouseDown={(e) => { e.stopPropagation(); drag.current = { key: lm.k }; }}
                />
                {showLabels && (
                  <text
                    x={p.x + r * 3} y={p.y - r * 2} fontSize={fontSize} fill={color}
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
