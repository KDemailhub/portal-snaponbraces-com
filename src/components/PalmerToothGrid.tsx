/**
 * PalmerToothGrid — shared flat Palmer grid used by every module that needs
 * an interactive tooth picker (Clinical Workflow, Case Request ParameterChart,
 * etc.). Geometry mirrors the Clinical module exactly: two flat rows split
 * by a vertical midline divider, optional deciduous arch toggle.
 *
 * Mobile: tooth buttons stay ≥ 24×24 px hit target, rows wrap so they never
 * overflow at 360 px viewports.
 */
import React, { useCallback, useRef } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';

const UPPER_TEETH = ['18','17','16','15','14','13','12','11','21','22','23','24','25','26','27','28'];
const LOWER_TEETH = ['48','47','46','45','44','43','42','41','31','32','33','34','35','36','37','38'];
const UPPER_DECIDUOUS = ['55','54','53','52','51','61','62','63','64','65'];
const LOWER_DECIDUOUS = ['85','84','83','82','81','71','72','73','74','75'];
const ALL_ARCHES = [UPPER_TEETH, LOWER_TEETH, UPPER_DECIDUOUS, LOWER_DECIDUOUS];

export interface AssignedToothMeta {
  color: string;
  label?: string;
  /** When true, render with reduced opacity (used for "other services" view). */
  faded?: boolean;
}

export interface PalmerToothGridProps {
  /** Currently-selected (in-progress) teeth — controlled. */
  selected: Set<string>;
  onChange: (next: Set<string>) => void;
  /** Teeth already assigned (e.g. param-tagged in case submission). */
  assignedTeeth?: Map<string, AssignedToothMeta>;
  /** Optional per-tooth tooltip slot (renders inside Radix Tooltip). */
  renderTooltip?: (tooth: string) => React.ReactNode | null;
  readOnly?: boolean;
  showDeciduous?: boolean;
  onShowDeciduousChange?: (v: boolean) => void;
  /** Show the colour legend strip above the grid. */
  legend?: boolean;
  /** Compact size — useful inside cards / view-mode previews. */
  compact?: boolean;
}

function findArch(tooth: string): string[] | null {
  for (const arch of ALL_ARCHES) if (arch.includes(tooth)) return arch;
  return null;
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
}) => {
  const lastClickedRef = useRef<string | null>(null);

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

  const sizeClass = compact ? 'w-6 h-6 text-[8px]' : 'w-7 h-7 sm:w-8 sm:h-8 text-[9px] sm:text-[10px]';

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

  const renderRow = (teeth: string[]) => (
    <div className="flex gap-0.5 justify-center flex-wrap">
      {teeth.map((t, idx) => {
        const isMidline = idx === teeth.length / 2;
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
        return (
          <span key={t} className="contents">
            {isMidline && <span className="w-px bg-primary/40 mx-0.5 self-stretch" />}
            {tip ? (
              <Tooltip>
                <TooltipTrigger asChild>{btn}</TooltipTrigger>
                <TooltipContent side="top" className="max-w-xs text-[10px] space-y-1 max-h-40 overflow-y-auto">
                  {tip}
                </TooltipContent>
              </Tooltip>
            ) : btn}
          </span>
        );
      })}
    </div>
  );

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
      {!readOnly && (
        <p className="text-[8px] text-muted-foreground text-center">Click to select · Shift+Click for range</p>
      )}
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
      {selected.size > 0 && !readOnly && (
        <div className="flex gap-1 mt-1 flex-wrap">
          {Array.from(selected).sort().map(t => <Badge key={t} variant="secondary" className="text-[9px]">🦷 {t}</Badge>)}
        </div>
      )}
    </div>
  );
};

export default PalmerToothGrid;
