import { useEffect, useRef, useState, useCallback, ReactNode } from 'react';
import { X, GripHorizontal } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * Non-modal bottom-docked panel for mobile.
 *
 * Unlike a Sheet/Dialog, this panel does NOT render a backdrop and does NOT
 * trap focus — content above the panel (e.g. the dental chart) remains
 * fully interactive. Designed for "pinned" workflows where the user needs
 * to keep selecting things in the page while editing in the panel.
 *
 * Snap points are vh-based; user can drag the handle to switch between them.
 */
export interface BottomDockPanelProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Snap heights in vh (sorted ascending). Default [40, 60, 88]. */
  snapPoints?: number[];
  /** Initial snap index. Default 0 (smallest). */
  defaultSnapIndex?: number;
  title?: ReactNode;
  headerExtra?: ReactNode;
  children: ReactNode;
  className?: string;
}

export function BottomDockPanel({
  open,
  onOpenChange,
  snapPoints = [40, 60, 88],
  defaultSnapIndex = 0,
  title,
  headerExtra,
  children,
  className,
}: BottomDockPanelProps) {
  const [snapIndex, setSnapIndex] = useState(defaultSnapIndex);
  const dragStateRef = useRef<{ startY: number; startVh: number } | null>(null);
  const [dragVh, setDragVh] = useState<number | null>(null);

  useEffect(() => { if (open) setSnapIndex(defaultSnapIndex); }, [open, defaultSnapIndex]);

  const currentVh = dragVh ?? snapPoints[snapIndex];

  const onPointerDown = useCallback((e: React.PointerEvent) => {
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    dragStateRef.current = { startY: e.clientY, startVh: snapPoints[snapIndex] };
  }, [snapIndex, snapPoints]);

  const onPointerMove = useCallback((e: React.PointerEvent) => {
    if (!dragStateRef.current) return;
    const dy = dragStateRef.current.startY - e.clientY;
    const vh = window.innerHeight;
    const delta = (dy / vh) * 100;
    const next = Math.max(20, Math.min(95, dragStateRef.current.startVh + delta));
    setDragVh(next);
  }, []);

  const onPointerUp = useCallback(() => {
    if (!dragStateRef.current || dragVh == null) { dragStateRef.current = null; return; }
    // Snap to closest
    let nearest = 0;
    let best = Infinity;
    snapPoints.forEach((sp, i) => {
      const d = Math.abs(sp - dragVh);
      if (d < best) { best = d; nearest = i; }
    });
    // If user dragged below the smallest snap by a lot, close
    if (dragVh < snapPoints[0] - 8) {
      onOpenChange(false);
    } else {
      setSnapIndex(nearest);
    }
    setDragVh(null);
    dragStateRef.current = null;
  }, [dragVh, snapPoints, onOpenChange]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="false"
      aria-label={typeof title === 'string' ? title : 'Panel'}
      className={cn(
        'fixed inset-x-0 bottom-0 z-40 bg-background border-t border-border rounded-t-xl shadow-2xl flex flex-col',
        'transition-[height] duration-150 ease-out',
        className,
      )}
      style={{ height: `${currentVh}vh` }}
    >
      {/* Drag handle */}
      <div
        className="flex items-center justify-center py-1.5 cursor-grab active:cursor-grabbing touch-none select-none"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        <GripHorizontal className="w-5 h-5 text-muted-foreground/60" />
      </div>

      <div className="flex items-center justify-between px-3 pb-2 border-b shrink-0 gap-2">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          {title && <div className="text-sm font-semibold truncate">{title}</div>}
          {headerExtra}
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {snapPoints.map((sp, i) => (
            <button
              key={sp}
              type="button"
              onClick={() => setSnapIndex(i)}
              aria-label={`Resize to ${sp}vh`}
              className={cn(
                'h-5 w-5 rounded text-[9px] font-mono',
                i === snapIndex ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground hover:bg-muted/80',
              )}
            >
              {i + 1}
            </button>
          ))}
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            aria-label="Close panel"
            className="h-6 w-6 inline-flex items-center justify-center rounded hover:bg-muted ml-1"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto p-3">
        {children}
      </div>
    </div>
  );
}

export default BottomDockPanel;
