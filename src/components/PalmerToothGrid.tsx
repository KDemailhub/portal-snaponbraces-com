/**
 * PalmerToothGrid — shared Palmer grid used by every module that needs an
 * interactive tooth picker (Clinical Workflow, Case Request ParameterChart, …).
 *
 * Desktop / ≥480px  → flat two-row Palmer layout (legacy, unchanged).
 * Mobile (<480px)   → 2×2 quadrant cards (Q1/Q2 upper, Q4/Q3 lower) with
 *                     collapsible headers so single-quadrant work has bigger
 *                     touch targets. Pass `forceFlat` to disable the switch.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { ChevronDown, ChevronRight } from 'lucide-react';

const UPPER_TEETH = ['18','17','16','15','14','13','12','11','21','22','23','24','25','26','27','28'];
const LOWER_TEETH = ['48','47','46','45','44','43','42','41','31','32','33','34','35','36','37','38'];
const UPPER_DECIDUOUS = ['55','54','53','52','51','61','62','63','64','65'];
const LOWER_DECIDUOUS = ['85','84','83','82','81','71','72','73','74','75'];
const ALL_ARCHES = [UPPER_TEETH, LOWER_TEETH, UPPER_DECIDUOUS, LOWER_DECIDUOUS];

// Quadrants for mobile view (FDI numbering):
//   Q1 = upper right (18→11), Q2 = upper left (21→28)
//   Q4 = lower right (48→41), Q3 = lower left (31→38)
const Q1 = ['18','17','16','15','14','13','12','11'];
const Q2 = ['21','22','23','24','25','26','27','28'];
const Q4 = ['48','47','46','45','44','43','42','41'];
const Q3 = ['31','32','33','34','35','36','37','38'];
const Q5 = ['55','54','53','52','51']; // upper right deciduous
const Q6 = ['61','62','63','64','65']; // upper left deciduous
const Q8 = ['85','84','83','82','81']; // lower right deciduous
const Q7 = ['71','72','73','74','75']; // lower left deciduous

export interface AssignedToothMeta {
  color: string;
  label?: string;
  faded?: boolean;
}

export interface PalmerToothGridProps {
  selected: Set<string>;
  onChange: (next: Set<string>) => void;
  assignedTeeth?: Map<string, AssignedToothMeta>;
  renderTooltip?: (tooth: string) => React.ReactNode | null;
  readOnly?: boolean;
  showDeciduous?: boolean;
  onShowDeciduousChange?: (v: boolean) => void;
  legend?: boolean;
  compact?: boolean;
  /** Force flat (legacy) layout regardless of viewport. */
  forceFlat?: boolean;
}

function findArch(tooth: string): string[] | null {
  for (const arch of ALL_ARCHES) if (arch.includes(tooth)) return arch;
  return null;
}

function useIsNarrow(threshold = 480) {
  const [narrow, setNarrow] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia(`(max-width:${threshold - 1}px)`).matches : false,
  );
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia(`(max-width:${threshold - 1}px)`);
    const handler = (e: MediaQueryListEvent) => setNarrow(e.matches);
    mq.addEventListener?.('change', handler);
    return () => mq.removeEventListener?.('change', handler);
  }, [threshold]);
  return narrow;
}

const PalmerToothGrid: React.FC<PalmerToothGridProps> = ({
  selected,
  onChange,
  assignedTeeth,
  renderTooltip,
  readOnly,
  showDeciduous,
  onShowDeciduousChange,
  legend = true,
  compact = false,
  forceFlat = false,
}) => {
  const lastClickedRef = useRef<string | null>(null);
  const isNarrow = useIsNarrow(480);
  // Quadrant layout is now the default everywhere — flat rows only when forceFlat=true.
  const useQuadrants = !forceFlat;
  const [expanded, setExpanded] = useState<string | null>(null); // single quadrant focus

  const bulkSelect = useCallback((teeth: string[], mode: 'add' | 'replace' | 'toggle' = 'add') => {
    if (readOnly) return;
    let next: Set<string>;
    if (mode === 'replace') next = new Set(teeth);
    else if (mode === 'toggle') {
      const allOn = teeth.every((t) => selected.has(t));
      next = new Set(selected);
      if (allOn) teeth.forEach((t) => next.delete(t));
      else teeth.forEach((t) => next.add(t));
    } else {
      next = new Set(selected);
      teeth.forEach((t) => next.add(t));
    }
    onChange(next);
  }, [readOnly, selected, onChange]);

  const toggleTooth = useCallback((tooth: string, e?: React.MouseEvent) => {
    if (readOnly) return;
    if (e?.shiftKey && lastClickedRef.current) {
      const anchorArch = findArch(lastClickedRef.current);
      const toothArch = findArch(tooth);
      if (anchorArch && toothArch && anchorArch === toothArch) {
        const a = anchorArch.indexOf(lastClickedRef.current);
        const b = anchorArch.indexOf(tooth);
        const [from, to] = a < b ? [a, b] : [b, a];
        const range = anchorArch.slice(from, to + 1);
        const next = new Set(selected);
        range.forEach((t) => next.add(t));
        lastClickedRef.current = tooth;
        onChange(next);
        return;
      }
    }
    const next = new Set(selected);
    if (next.has(tooth)) next.delete(tooth); else next.add(tooth);
    lastClickedRef.current = tooth;
    onChange(next);
  }, [readOnly, selected, onChange]);

  const sizeClass = compact
    ? 'w-6 h-6 text-[8px]'
    : useQuadrants
      ? 'w-8 h-8 text-[10px]' // bigger touch target on mobile
      : 'w-7 h-7 sm:w-8 sm:h-8 text-[9px] sm:text-[10px]';

  const toothClasses = (tooth: string): { className: string; style?: React.CSSProperties } => {
    const isSelected = selected.has(tooth);
    const assigned = assignedTeeth?.get(tooth);

    if (isSelected) {
      return {
        className: `${sizeClass} rounded border transition-all font-mono flex-shrink-0 bg-primary text-primary-foreground border-primary ring-2 ring-primary/30 ${readOnly ? '' : 'cursor-pointer'}`,
      };
    }
    if (assigned) {
      return {
        className: `${sizeClass} rounded border transition-all font-mono flex-shrink-0 text-white ${readOnly ? '' : 'cursor-pointer hover:brightness-110'}`,
        style: {
          backgroundColor: assigned.color,
          borderColor: assigned.color,
          opacity: assigned.faded ? 0.35 : 0.95,
        },
      };
    }
    return {
      className: `${sizeClass} rounded border transition-all font-mono flex-shrink-0 bg-background hover:bg-muted border-border text-foreground ${readOnly ? '' : 'cursor-pointer'}`,
    };
  };

  const renderToothBtn = (t: string) => {
    const { className, style } = toothClasses(t);
    const tip = renderTooltip?.(t);
    const btn = (
      <button
        key={t}
        type="button"
        onClick={(e) => toggleTooth(t, e)}
        className={className}
        style={style}
        disabled={readOnly}
        title={assignedTeeth?.get(t)?.label}
      >
        {t}
      </button>
    );
    if (!tip) return btn;
    return (
      <Tooltip key={t}>
        <TooltipTrigger asChild>{btn}</TooltipTrigger>
        <TooltipContent side="top" className="max-w-xs text-[10px] space-y-1 max-h-40 overflow-y-auto">
          {tip}
        </TooltipContent>
      </Tooltip>
    );
  };

  // Flat row (desktop / forceFlat)
  const renderRow = (teeth: string[]) => (
    <div className="flex gap-0.5 justify-center flex-wrap">
      {teeth.map((t, idx) => {
        const isMidline = idx === teeth.length / 2;
        return (
          <span key={t} className="contents">
            {isMidline && <span className="w-px bg-primary/40 mx-0.5 self-stretch" />}
            {renderToothBtn(t)}
          </span>
        );
      })}
    </div>
  );

  const renderQuadrantCard = (id: string, label: string, teeth: string[]) => {
    const selectedInQ = teeth.filter((t) => selected.has(t)).length;
    const isExpanded = expanded === id;
    const allOn = selectedInQ === teeth.length;
    return (
      <div
        key={id}
        className={`rounded-lg border bg-card/40 ${isExpanded ? 'col-span-2' : ''}`}
      >
        <div className="flex items-center justify-between px-2 py-1.5 border-b">
          <button
            type="button"
            onClick={() => setExpanded(isExpanded ? null : id)}
            className="flex items-center gap-1 text-[10px] font-medium uppercase tracking-wider text-muted-foreground hover:text-foreground"
          >
            {isExpanded ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
            {label}
          </button>
          <div className="flex items-center gap-1.5">
            {selectedInQ > 0 && (
              <span className="text-[9px] font-mono text-primary">{selectedInQ}/{teeth.length}</span>
            )}
            {!readOnly && (
              <button
                type="button"
                onClick={() => {
                  const next = new Set(selected);
                  if (allOn) teeth.forEach((t) => next.delete(t));
                  else teeth.forEach((t) => next.add(t));
                  onChange(next);
                }}
                className="text-[9px] text-muted-foreground hover:text-primary px-1"
              >
                {allOn ? 'clear' : 'all'}
              </button>
            )}
          </div>
        </div>
        <div className="p-1.5 flex flex-wrap gap-1 justify-center">
          {teeth.map((t) => renderToothBtn(t))}
        </div>
      </div>
    );
  };

  return (
    <div className={compact ? 'space-y-0.5' : 'space-y-1.5'}>
      {(legend || onShowDeciduousChange) && (
        <div className="flex items-center justify-between flex-wrap gap-1">
          {legend && (
            <div className="flex gap-2 flex-wrap text-[9px]">
              <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded bg-primary/40 border border-primary" /> Selected</span>
              <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded bg-amber-500/40 border border-amber-400" /> Tagged</span>
            </div>
          )}
          {onShowDeciduousChange && (
            <label className="flex items-center gap-1 text-[9px] text-muted-foreground cursor-pointer ml-auto">
              <input
                type="checkbox"
                checked={!!showDeciduous}
                onChange={(e) => onShowDeciduousChange(e.target.checked)}
                className="h-3 w-3"
              />
              Deciduous
            </label>
          )}
          {!readOnly && selected.size > 0 && (
            <Button
              size="sm"
              variant="ghost"
              className="h-5 text-[8px] px-1.5"
              onClick={() => onChange(new Set())}
            >
              Clear ({selected.size})
            </Button>
          )}
        </div>
      )}
      {!readOnly && !useQuadrants && (
        <p className="text-[8px] text-muted-foreground text-center">Click to select · Shift+Click for range</p>
      )}

      {/* Arch / quadrant quick-pick chip strip */}
      {!readOnly && useQuadrants && (
        <div className="flex flex-wrap gap-1 justify-center text-[9px]">
          {[
            { l: 'Upper arch', t: [...UPPER_TEETH] },
            { l: 'Lower arch', t: [...LOWER_TEETH] },
            { l: 'Full permanent', t: [...UPPER_TEETH, ...LOWER_TEETH] },
            ...(showDeciduous
              ? [{ l: 'Full deciduous', t: [...UPPER_DECIDUOUS, ...LOWER_DECIDUOUS] }]
              : []),
          ].map((g) => (
            <button
              key={g.l}
              type="button"
              onClick={() => bulkSelect(g.t, 'toggle')}
              className="px-1.5 py-0.5 rounded border border-border bg-background hover:bg-muted text-muted-foreground hover:text-foreground transition-colors"
            >
              {g.l}
            </button>
          ))}
          {selected.size > 0 && (
            <button
              type="button"
              onClick={() => onChange(new Set())}
              className="px-1.5 py-0.5 rounded border border-destructive/40 bg-destructive/5 text-destructive hover:bg-destructive/10"
            >
              Clear ({selected.size})
            </button>
          )}
        </div>
      )}

      {useQuadrants ? (
        <>
          <div className="grid grid-cols-1 xs:grid-cols-2 sm:grid-cols-2 gap-1.5">
            {renderQuadrantCard('q1', 'Upper R · Q1', Q1)}
            {renderQuadrantCard('q2', 'Upper L · Q2', Q2)}
            {renderQuadrantCard('q4', 'Lower R · Q4', Q4)}
            {renderQuadrantCard('q3', 'Lower L · Q3', Q3)}
          </div>
          {showDeciduous && (
            <>
              <p className="text-[9px] text-muted-foreground text-center font-medium mt-2">DECIDUOUS</p>
              <div className="grid grid-cols-1 xs:grid-cols-2 sm:grid-cols-2 gap-1.5">
                {renderQuadrantCard('q5', 'Upper R · Q5', Q5)}
                {renderQuadrantCard('q6', 'Upper L · Q6', Q6)}
                {renderQuadrantCard('q8', 'Lower R · Q8', Q8)}
                {renderQuadrantCard('q7', 'Lower L · Q7', Q7)}
              </div>
            </>
          )}
        </>
      ) : (
        <>
          {renderRow(UPPER_TEETH)}
          <div className="border-t border-dashed border-border/40 my-0.5" />
          {renderRow(LOWER_TEETH)}
          {showDeciduous && (
            <>
              <p className="text-[8px] text-muted-foreground text-center font-medium mt-1">DECIDUOUS</p>
              {renderRow(UPPER_DECIDUOUS)}
              <div className="border-t border-dashed border-border/40 my-0.5" />
              {renderRow(LOWER_DECIDUOUS)}
            </>
          )}
        </>
      )}

      {selected.size > 0 && !readOnly && (
        <div className="flex gap-1 mt-1 flex-wrap">
          {Array.from(selected).sort().map(t => <Badge key={t} variant="secondary" className="text-[9px]">🦷 {t}</Badge>)}
        </div>
      )}
    </div>
  );
};

export default PalmerToothGrid;
