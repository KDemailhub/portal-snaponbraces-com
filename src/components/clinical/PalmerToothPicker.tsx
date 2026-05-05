/**
 * PalmerToothPicker — canonical interactive Palmer-style tooth picker.
 * Used by ToothChartSelector and any module asking for tooth selection
 * (Case Submission work orders, Quick Capture, Clinical IPR, Plan Editor).
 *
 * Geometry mirrors PalmerArchDiagram so the visual language is identical
 * across clinical and case-request flows. Mobile-friendly: viewBox scales,
 * tooth hit-targets stay tappable, optional deciduous toggle.
 */
import React, { useCallback, useMemo, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';

const UPPER_TEETH = ['18','17','16','15','14','13','12','11','21','22','23','24','25','26','27','28'];
const LOWER_TEETH = ['48','47','46','45','44','43','42','41','31','32','33','34','35','36','37','38'];
const UPPER_DECIDUOUS = ['55','54','53','52','51','61','62','63','64','65'];
const LOWER_DECIDUOUS = ['85','84','83','82','81','71','72','73','74','75'];
const ALL_ARCHES = [UPPER_TEETH, LOWER_TEETH, UPPER_DECIDUOUS, LOWER_DECIDUOUS];

const ANTERIOR_PERMANENT = new Set(['11','12','13','21','22','23','31','32','33','41','42','43']);
const ANTERIOR_DECIDUOUS = new Set(['51','52','53','61','62','63','71','72','73','81','82','83']);

interface PalmerToothPickerProps {
  /** Currently-selected (in-progress) teeth — controlled. */
  selected: Set<string>;
  onChange: (next: Set<string>) => void;
  /** Teeth already assigned to a saved selection; rendered with assignedColor map. */
  assignedTeeth?: Map<string, { color: string; label?: string }>;
  /** Read-only highlight (e.g. AI-suggested teeth). */
  highlightedTeeth?: Set<string>;
  readOnly?: boolean;
  /** When true, deciduous arch shows below permanent. */
  showDeciduous?: boolean;
  onShowDeciduousChange?: (v: boolean) => void;
  /** Show "Full Upper / Lower" buttons. */
  showArchActions?: boolean;
}

interface ToothPos { tooth: string; x: number; y: number; }

function getArchPositions(arch: 'upper' | 'lower', deciduous = false): ToothPos[] {
  const teeth = deciduous
    ? (arch === 'upper' ? UPPER_DECIDUOUS : LOWER_DECIDUOUS)
    : (arch === 'upper' ? UPPER_TEETH : LOWER_TEETH);
  const centerX = 300;
  const archWidth = deciduous ? 200 : 240;
  const archDepth = deciduous ? (arch === 'upper' ? 110 : 95) : (arch === 'upper' ? 160 : 140);
  const baseY = arch === 'upper' ? (deciduous ? 170 : 220) : (deciduous ? 50 : 60);

  const positions: ToothPos[] = [];
  for (let i = 0; i < teeth.length; i++) {
    const t = i / (teeth.length - 1);
    const angle = Math.PI * t;
    const widthFactor = 1 - 0.15 * Math.sin(angle);
    const x = centerX - archWidth * Math.cos(angle) * widthFactor;
    const yOffset = archDepth * Math.sin(angle);
    const y = arch === 'upper' ? baseY - yOffset : baseY + yOffset;
    positions.push({ tooth: teeth[i], x, y });
  }
  return positions;
}

function findArch(tooth: string): string[] | null {
  for (const arch of ALL_ARCHES) if (arch.includes(tooth)) return arch;
  return null;
}

function archPath(positions: ToothPos[]): string {
  if (positions.length < 2) return '';
  let d = `M ${positions[0].x} ${positions[0].y}`;
  for (let i = 1; i < positions.length; i++) {
    const prev = positions[i - 1];
    const curr = positions[i];
    const cpx = (prev.x + curr.x) / 2;
    const cpy = (prev.y + curr.y) / 2;
    d += ` Q ${prev.x} ${prev.y} ${cpx} ${cpy}`;
  }
  const last = positions[positions.length - 1];
  d += ` L ${last.x} ${last.y}`;
  return d;
}

const PalmerToothPicker: React.FC<PalmerToothPickerProps> = ({
  selected,
  onChange,
  assignedTeeth,
  highlightedTeeth,
  readOnly,
  showDeciduous,
  onShowDeciduousChange,
  showArchActions = true,
}) => {
  const anchorRef = useRef<string | null>(null);

  const upper = useMemo(() => getArchPositions('upper'), []);
  const lower = useMemo(() => getArchPositions('lower'), []);
  const upperDec = useMemo(() => getArchPositions('upper', true), []);
  const lowerDec = useMemo(() => getArchPositions('lower', true), []);

  const toggleTooth = useCallback((tooth: string, e: React.MouseEvent | React.TouchEvent) => {
    if (readOnly) return;
    e.preventDefault();
    const shift = 'shiftKey' in e && e.shiftKey;
    const next = new Set(selected);
    if (shift && anchorRef.current) {
      const anchorArch = findArch(anchorRef.current);
      const toothArch = findArch(tooth);
      if (anchorArch && toothArch && anchorArch === toothArch) {
        const a = anchorArch.indexOf(anchorRef.current);
        const b = anchorArch.indexOf(tooth);
        const [from, to] = a < b ? [a, b] : [b, a];
        for (let i = from; i <= to; i++) next.add(anchorArch[i]);
        anchorRef.current = tooth;
        onChange(next);
        return;
      }
    }
    if (next.has(tooth)) next.delete(tooth); else next.add(tooth);
    anchorRef.current = tooth;
    onChange(next);
  }, [readOnly, selected, onChange]);

  const selectArch = (arch: string[]) => {
    if (readOnly) return;
    const next = new Set(selected);
    arch.forEach((t) => next.add(t));
    onChange(next);
  };

  const renderTooth = (pos: ToothPos, deciduous = false) => {
    const isAnterior = deciduous ? ANTERIOR_DECIDUOUS.has(pos.tooth) : ANTERIOR_PERMANENT.has(pos.tooth);
    const w = deciduous ? (isAnterior ? 13 : 15) : (isAnterior ? 16 : 18);
    const h = deciduous ? (isAnterior ? 16 : 18) : (isAnterior ? 20 : 22);
    const isSelected = selected.has(pos.tooth);
    const assigned = assignedTeeth?.get(pos.tooth);
    const isHighlighted = highlightedTeeth?.has(pos.tooth);

    let fill = 'hsl(var(--card))';
    let stroke = 'hsl(var(--border))';
    let strokeWidth = 1.5;
    let textColor = 'hsl(var(--foreground))';

    if (isSelected) {
      fill = 'hsl(var(--primary) / 0.3)';
      stroke = 'hsl(var(--primary))';
      strokeWidth = 2.5;
    } else if (assigned) {
      fill = assigned.color;
      stroke = assigned.color;
      strokeWidth = 2;
      textColor = 'white';
    } else if (isHighlighted) {
      fill = 'hsl(var(--warning, 35 92% 50%))';
      stroke = 'hsl(var(--warning, 35 92% 40%))';
      strokeWidth = 2;
      textColor = 'white';
    }

    return (
      <g
        key={pos.tooth}
        className={readOnly ? '' : 'cursor-pointer'}
        onMouseDown={(e) => toggleTooth(pos.tooth, e)}
        onTouchStart={(e) => toggleTooth(pos.tooth, e)}
        style={{ userSelect: 'none' }}
      >
        {/* Invisible expanded hit-area for touch (~44px target). */}
        {!readOnly && (
          <rect
            x={pos.x - 14}
            y={pos.y - 16}
            width={28}
            height={32}
            fill="transparent"
            pointerEvents="all"
          />
        )}
        <rect
          x={pos.x - w / 2}
          y={pos.y - h / 2}
          width={w}
          height={h}
          rx={4}
          fill={fill}
          stroke={stroke}
          strokeWidth={strokeWidth}
          opacity={(assigned || isHighlighted) && !isSelected ? 0.9 : 1}
          pointerEvents="none"
        />
        <text
          x={pos.x}
          y={pos.y + 1}
          textAnchor="middle"
          dominantBaseline="middle"
          fill={textColor}
          fontSize={deciduous ? '7' : '8'}
          fontWeight="600"
          style={{ pointerEvents: 'none', userSelect: 'none' }}
        >
          {pos.tooth}
        </text>
      </g>
    );
  };

  const renderArch = (positions: ToothPos[], deciduous = false) => (
    <>
      <path d={archPath(positions)} fill="none" stroke="hsl(var(--border))" strokeWidth={1.5} strokeDasharray="4 4" />
      {positions.map((p) => renderTooth(p, deciduous))}
    </>
  );

  return (
    <div className="space-y-3">
      {!readOnly && (showArchActions || onShowDeciduousChange) && (
        <div className="flex items-center gap-2 flex-wrap">
          {onShowDeciduousChange && (
            <>
              <Switch
                checked={!!showDeciduous}
                onCheckedChange={onShowDeciduousChange}
                className="h-4 w-7"
              />
              <Label className="text-xs text-muted-foreground">Deciduous</Label>
            </>
          )}
          {showArchActions && (
            <div className="ml-auto flex flex-wrap gap-1">
              <Button size="sm" variant="outline" className="h-6 text-[9px] px-2" onClick={() => selectArch(UPPER_TEETH)}>Full Upper</Button>
              <Button size="sm" variant="outline" className="h-6 text-[9px] px-2" onClick={() => selectArch(LOWER_TEETH)}>Full Lower</Button>
              {showDeciduous && (
                <>
                  <Button size="sm" variant="outline" className="h-6 text-[9px] px-2" onClick={() => selectArch(UPPER_DECIDUOUS)}>Upper Dec.</Button>
                  <Button size="sm" variant="outline" className="h-6 text-[9px] px-2" onClick={() => selectArch(LOWER_DECIDUOUS)}>Lower Dec.</Button>
                </>
              )}
            </div>
          )}
          <span className="text-[10px] text-muted-foreground hidden sm:inline">Shift+Click for range</span>
        </div>
      )}

      <div className="flex flex-col items-center">
        <span className="text-[10px] font-medium text-muted-foreground uppercase tracking-wider mb-1">Maxilla (Upper)</span>
        <svg viewBox="0 0 600 240" className="w-full max-w-lg" style={{ minHeight: 110, touchAction: 'manipulation' }}>
          {renderArch(upper)}
        </svg>
        <svg viewBox="0 0 600 200" className="w-full max-w-lg -mt-2" style={{ minHeight: 95, touchAction: 'manipulation' }}>
          {renderArch(lower)}
        </svg>
        <span className="text-[10px] font-medium text-muted-foreground uppercase tracking-wider mt-1">Mandible (Lower)</span>
      </div>

      {showDeciduous && (
        <div className="flex flex-col items-center border-t border-border/50 pt-3">
          <span className="text-[10px] font-medium text-muted-foreground uppercase tracking-wider mb-1">Deciduous — Maxilla</span>
          <svg viewBox="0 0 600 200" className="w-full max-w-md" style={{ minHeight: 90, touchAction: 'manipulation' }}>
            {renderArch(upperDec, true)}
          </svg>
          <svg viewBox="0 0 600 170" className="w-full max-w-md -mt-2" style={{ minHeight: 80, touchAction: 'manipulation' }}>
            {renderArch(lowerDec, true)}
          </svg>
          <span className="text-[10px] font-medium text-muted-foreground uppercase tracking-wider mt-1">Deciduous — Mandible</span>
        </div>
      )}
    </div>
  );
};

export default PalmerToothPicker;
