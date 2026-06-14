/**
 * ClinicalToothChart — the unified, tab-aware tooth chart used inside the
 * Clinical Workflow panel.
 *
 * Visual language (per-tooth):
 *   - Border colour  = severity of worst active finding (red / amber / slate)
 *   - Fill (solid)   = colour of dominant COMPLETED procedure
 *   - Fill (dotted)  = colour of dominant PLANNED / IN-PROGRESS procedure
 *   - Hatch overlay  = reconciliation conflict (finding ↔ plan ↔ execution)
 *   - Selection ring = currently in the working selection set
 *
 * Interactions:
 *   - Tap tooth body          → toggles tooth in `selectedTeeth`.
 *   - Shift+click             → range select within the same arch.
 *   - Tap the small "⋯" chip  → opens a tab-aware Popover for that tooth
 *                                (Findings / Plan / Execution shortcuts).
 *   - Hover                   → existing per-tooth ledger tooltip
 *                                (rendered by the parent panel via children).
 *
 * The chart is presentation-only. It receives `findings` and `procedures`
 * already loaded by the parent (`ClinicalWorkflowPanel`) and emits intent
 * callbacks; it does not write to the DB directly.
 */
import React, { useMemo, useCallback, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Input } from '@/components/ui/input';
import { Search, Stethoscope, ClipboardList, Syringe, ChevronDown, ChevronRight } from 'lucide-react';
import { useIsMobile } from '@/hooks/use-mobile';
import { useClinicalCodes } from '@/hooks/useClinicalData';
import { useClinicalColorMap } from '@/hooks/useClinicalColorMap';
import { tint } from '@/lib/clinical-color-map';

export type ClinicalChartTab = 'findings' | 'plans' | 'execution';

export interface ChartFinding {
  id: string;
  tooth_numbers: string[];
  finding_description: string | null;
  icd10_codes: any;
  severity: string;
  status: string;
  /** Optional — used to pick the "latest" finding per tooth for visual layering. */
  created_at?: string | null;
}

export interface ChartProcedure {
  id: string;
  tooth_numbers: string[] | null;
  procedure_name: string;
  procedure_code: string | null;
  status: string | null;
  /** Optional — used to pick the "latest" procedure per tooth for visual layering. */
  created_at?: string | null;
}

const UPPER_TEETH = ['18','17','16','15','14','13','12','11','21','22','23','24','25','26','27','28'];
const LOWER_TEETH = ['48','47','46','45','44','43','42','41','31','32','33','34','35','36','37','38'];
const UPPER_DECIDUOUS = ['55','54','53','52','51','61','62','63','64','65'];
const LOWER_DECIDUOUS = ['85','84','83','82','81','71','72','73','74','75'];
const ALL_ARCHES = [UPPER_TEETH, LOWER_TEETH, UPPER_DECIDUOUS, LOWER_DECIDUOUS];

const QUADRANTS = {
  UR: UPPER_TEETH.slice(0, 8),
  UL: UPPER_TEETH.slice(8),
  LR: LOWER_TEETH.slice(0, 8),
  LL: LOWER_TEETH.slice(8),
};

interface ClinicalToothChartProps {
  findings: ChartFinding[];
  procedures: ChartProcedure[];
  selectedTeeth: string[];
  onSelectedTeethChange: (next: string[]) => void;
  activeTab: ClinicalChartTab;
  /** Optional: teeth in conflict (finding/plan/execution disagree) — render hatch overlay. */
  conflictTeeth?: Set<string>;
  /** Open the full form for the active tab with the current selection pre-filled. */
  onOpenFullForm?: (tab: ClinicalChartTab, teeth: string[]) => void;
  /** Quick-create from popover; parent decides what to do (insert finding / plan / advance status). */
  onQuickAction?: (
    tab: ClinicalChartTab,
    payload:
      | { kind: 'add_finding'; teeth: string[]; codeId: string; code: string; description: string; severity: 'mild' | 'moderate' | 'severe' }
      | { kind: 'add_procedure'; teeth: string[]; presetId: string; name: string; code: string | null }
      | { kind: 'advance_procedure'; procedureId: string; nextStatus: 'in_progress' | 'completed' },
  ) => void | Promise<void>;
  /** When true, the chart is read-only (no popovers, no selection writes). */
  readOnly?: boolean;
  showDeciduous?: boolean;
  onShowDeciduousChange?: (v: boolean) => void;
}

interface ToothState {
  findings: ChartFinding[];
  planned: ChartProcedure[];
  inProgress: ChartProcedure[];
  completed: ChartProcedure[];
}

const SEVERITY_RANK: Record<string, number> = { severe: 3, moderate: 2, mild: 1 };
const SEVERITY_BORDER: Record<string, string> = {
  severe: 'hsl(0, 75%, 50%)',
  moderate: 'hsl(35, 90%, 50%)',
  mild: 'hsl(210, 15%, 55%)',
};

/** Border weight in px per severity — clearly stepped (1 / 2 / 3) so the
 *  difference is appreciable on the small tooth tiles. */
const SEVERITY_WEIGHT: Record<string, number> = {
  severe: 3,
  moderate: 2,
  mild: 1,
};

/** Neutral colour used in legend swatches that illustrate "specialty colour"
 *  without anchoring to a particular specialty. */
const SPECIALTY_HINT_COLOR = 'hsl(var(--primary))';

function findArch(tooth: string): string[] | null {
  for (const arch of ALL_ARCHES) if (arch.includes(tooth)) return arch;
  return null;
}

const ClinicalToothChart: React.FC<ClinicalToothChartProps> = ({
  findings,
  procedures,
  selectedTeeth,
  onSelectedTeethChange,
  activeTab,
  conflictTeeth,
  onOpenFullForm,
  onQuickAction,
  readOnly,
  showDeciduous,
  onShowDeciduousChange,
}) => {
  const isMobile = useIsMobile();
  const [lastClicked, setLastClicked] = useState<string | null>(null);
  const [actionMenuOpen, setActionMenuOpen] = useState(false);
  const [legendOpen, setLegendOpen] = useState<boolean>(() => {
    try { return localStorage.getItem('clinical.chartLegend.open') === '1'; } catch { return false; }
  });
  const toggleLegend = () => {
    setLegendOpen((v) => {
      const next = !v;
      try { localStorage.setItem('clinical.chartLegend.open', next ? '1' : '0'); } catch { /* ignore */ }
      return next;
    });
  };

  const { map: colorMap, presets } = useClinicalColorMap();
  const { data: clinicalCodes = [] } = useClinicalCodes(!readOnly);

  // Build per-tooth state aggregate from already-loaded findings/procedures.
  const stateByTooth = useMemo(() => {
    const m = new Map<string, ToothState>();
    const ensure = (t: string) => {
      let s = m.get(t);
      if (!s) { s = { findings: [], planned: [], inProgress: [], completed: [] }; m.set(t, s); }
      return s;
    };
    findings.forEach((f) => {
      if (f.status !== 'active') return;
      (f.tooth_numbers || []).forEach((t) => ensure(t).findings.push(f));
    });
    procedures.forEach((p) => {
      (p.tooth_numbers || []).forEach((t) => {
        const s = ensure(t);
        if (p.status === 'completed') s.completed.push(p);
        else if (p.status === 'in_progress') s.inProgress.push(p);
        else s.planned.push(p);
      });
    });
    // Sort each bucket newest → oldest so [0] is the "latest instance".
    const byCreatedDesc = (a: { created_at?: string | null }, b: { created_at?: string | null }) =>
      (b.created_at || '').localeCompare(a.created_at || '');
    m.forEach((s) => {
      s.findings.sort(byCreatedDesc);
      s.planned.sort(byCreatedDesc);
      s.inProgress.sort(byCreatedDesc);
      s.completed.sort(byCreatedDesc);
    });
    return m;
  }, [findings, procedures]);

  const toggleTooth = useCallback((tooth: string, e: React.MouseEvent) => {
    if (readOnly) return;
    if (e.shiftKey && lastClicked) {
      const a = findArch(lastClicked); const b = findArch(tooth);
      if (a && b && a === b) {
        const si = a.indexOf(lastClicked); const ei = a.indexOf(tooth);
        const [from, to] = si < ei ? [si, ei] : [ei, si];
        const range = a.slice(from, to + 1);
        onSelectedTeethChange(Array.from(new Set([...selectedTeeth, ...range])));
        setLastClicked(tooth);
        return;
      }
    }
    onSelectedTeethChange(
      selectedTeeth.includes(tooth) ? selectedTeeth.filter((t) => t !== tooth) : [...selectedTeeth, tooth],
    );
    setLastClicked(tooth);
  }, [readOnly, lastClicked, selectedTeeth, onSelectedTeethChange]);

  const addTeeth = (teeth: string[]) => {
    onSelectedTeethChange(Array.from(new Set([...selectedTeeth, ...teeth])));
  };

  // Service / procedure presets list (catalogue for Plan tab popover)
  const servicePresets = useMemo(
    () => presets.filter((p) => p.type === 'service' || p.type === 'procedure'),
    [presets],
  );

  const renderTooth = (tooth: string, size: 'sm' | 'md' = 'md') => {
    const st = stateByTooth.get(tooth);
    const isSelected = selectedTeeth.includes(tooth);
    const conflict = conflictTeeth?.has(tooth);

    // ─── Layered visual model — latest instance wins inside each layer ────
    // Layer 1 (solid fill)  = latest COMPLETED procedure's colour
    // Layer 2 (dotted ring) = latest PLANNED / IN-PROGRESS procedure's colour
    // Layer 3 (outer border)= latest active FINDING's colour, weight = severity
    // All three layers paint independently so prior care stays visible.
    const latestCompleted = st?.completed[0];
    const latestPlanned = st?.inProgress[0] || st?.planned[0];
    const latestFinding = st?.findings[0];

    const completedColor = latestCompleted
      ? (latestCompleted.procedure_code
          ? colorMap.forCode(latestCompleted.procedure_code)
          : colorMap.forName(latestCompleted.procedure_name))
      : null;
    const plannedColor = latestPlanned
      ? (latestPlanned.procedure_code
          ? colorMap.forCode(latestPlanned.procedure_code)
          : colorMap.forName(latestPlanned.procedure_name))
      : null;
    const findingColor = latestFinding
      ? (() => {
          const codeArr = Array.isArray(latestFinding.icd10_codes) ? latestFinding.icd10_codes : [];
          const firstCode = codeArr
            .map((c: any) => (typeof c === 'string' ? c : c?.code))
            .find(Boolean) as string | undefined;
          return firstCode
            ? colorMap.forCode(firstCode)
            : colorMap.forName(latestFinding.finding_description || '');
        })()
      : null;

    const severityWeight = latestFinding
      ? (SEVERITY_WEIGHT[latestFinding.severity] ?? 1)
      : 1;
    const isSevere = latestFinding?.severity === 'severe';

    // Outer border: latest finding colour (preferred), else neutral.
    const borderColor = findingColor || 'hsl(var(--border))';

    // Count of extra entries for the overflow dot row.
    const totalEntries = (st?.findings.length || 0) + (st?.planned.length || 0) + (st?.inProgress.length || 0) + (st?.completed.length || 0);
    const extras: { color: string; key: string }[] = [];
    if (st) {
      [...st.completed, ...st.inProgress, ...st.planned].slice(1, 4).forEach((p, i) => {
        extras.push({ key: `p${p.id}-${i}`, color: p.procedure_code ? colorMap.forCode(p.procedure_code) : colorMap.forName(p.procedure_name) });
      });
      st.findings.slice(latestFinding ? 1 : 0, 3).forEach((f, i) => {
        const codeArr = Array.isArray(f.icd10_codes) ? f.icd10_codes : [];
        const firstCode = codeArr.map((c: any) => (typeof c === 'string' ? c : c?.code)).find(Boolean) as string | undefined;
        extras.push({ key: `f${f.id}-${i}`, color: firstCode ? colorMap.forCode(firstCode) : colorMap.forName(f.finding_description || '') });
      });
    }
    const extraDots = extras.slice(0, 3);
    const overflow = Math.max(0, totalEntries - 1 - extraDots.length); // -1 for dominant already shown via fill

    const dimensions = size === 'sm'
      ? 'w-6 h-7'
      : (isMobile ? 'w-10 h-11' : 'w-9 h-10');
    const fontSize = size === 'sm' ? 'text-[8px]' : (isMobile ? 'text-[11px]' : 'text-[10px]');

    // Outer button uses the FINDING layer (border colour + severity weight).
    // Inner absolutely-positioned rings paint the planned (dotted) and
    // completed (solid fill) layers — so all three coexist without fighting.
    const style: React.CSSProperties = {
      borderColor: isSelected ? 'hsl(var(--primary))' : borderColor,
      borderWidth: isSelected ? 2.5 : severityWeight,
      borderStyle: 'solid',
      backgroundColor: completedColor ? tint(completedColor, 0.55) : undefined,
      color: completedColor ? 'white' : undefined,
    };

    const toothBody = (
      <button
        type="button"
        onClick={(e) => toggleTooth(tooth, e)}
        className={`relative ${dimensions} ${fontSize} rounded border font-mono transition-all touch-manipulation flex flex-col items-center justify-center ${isSelected ? 'ring-2 ring-primary/40' : ''} ${readOnly ? 'cursor-default' : 'cursor-pointer hover:scale-105'}`}
        style={style}
        aria-label={`Tooth ${tooth}`}
      >
        {/* Conflict hatch overlay */}
        {conflict && (
          <span
            aria-hidden
            className="absolute inset-0 rounded pointer-events-none opacity-50"
            style={{
              backgroundImage:
                'repeating-linear-gradient(45deg, hsl(var(--warning, 35 92% 50%)) 0 2px, transparent 2px 5px)',
            }}
          />
        )}
        {/* Severe-finding soft glow — secondary cue so severity reads at a glance. */}
        {isSevere && findingColor && !isSelected && (
          <span
            aria-hidden
            className="absolute -inset-[2px] rounded pointer-events-none"
            style={{ boxShadow: `0 0 0 2px ${tint(findingColor, 0.35)}` }}
          />
        )}
        {/* Layer 2 — latest PLANNED / IN-PROGRESS procedure as an inner dotted ring */}
        {plannedColor && (
          <span
            aria-hidden
            className="absolute inset-[3px] rounded-sm pointer-events-none"
            style={{
              border: `1.5px dashed ${plannedColor}`,
            }}
          />
        )}
        <span className="relative">{tooth}</span>
        {extraDots.length > 0 && (
          <span className="relative flex items-center gap-[2px] mt-[1px]" aria-hidden>
            {extraDots.map((d) => (
              <span key={d.key} className="w-[4px] h-[4px] rounded-full" style={{ backgroundColor: d.color }} />
            ))}
            {overflow > 0 && <span className="text-[7px] leading-none opacity-70">+{overflow}</span>}
          </span>
        )}
      </button>
    );

    const hasLedger = !!st && (st.findings.length || st.planned.length || st.inProgress.length || st.completed.length);
    const triggerWithTooltip = hasLedger ? (
      <Tooltip>
        <TooltipTrigger asChild>{toothBody}</TooltipTrigger>
        <TooltipContent side="top" className="max-w-xs text-[10px] space-y-1 max-h-48 overflow-y-auto">
          {st!.findings.map((f) => {
            const codeArr = Array.isArray(f.icd10_codes) ? f.icd10_codes : [];
            const firstCode = codeArr.map((c: any) => (typeof c === 'string' ? c : c?.code)).find(Boolean) as string | undefined;
            const swatchColor = firstCode ? colorMap.forCode(firstCode) : colorMap.forName(f.finding_description || '');
            return (
              <div key={`f-${f.id}`} className="flex items-center gap-1.5">
                <span aria-hidden className="w-2 h-2 rounded-sm shrink-0" style={{ backgroundColor: swatchColor }} />
                <span className="font-medium text-amber-600">Finding:</span>
                <span className="flex-1">
                  {f.finding_description || codeArr.map((c: any) => typeof c === 'string' ? c : c?.code).filter(Boolean).join(', ')}
                </span>
                <Badge variant="outline" className="text-[8px]">{f.severity}</Badge>
              </div>
            );
          })}
          {[...st!.completed, ...st!.inProgress, ...st!.planned].map((p) => {
            const swatchColor = p.procedure_code ? colorMap.forCode(p.procedure_code) : colorMap.forName(p.procedure_name);
            return (
              <div key={`p-${p.id}`} className="flex items-center gap-1.5">
                <span aria-hidden className="w-2 h-2 rounded-sm shrink-0" style={{ backgroundColor: swatchColor }} />
                <span className="font-medium text-blue-600">{p.status === 'completed' ? 'Done' : p.status === 'in_progress' ? 'In progress' : 'Planned'}:</span>
                <span className="flex-1">{p.procedure_name}</span>
              </div>
            );
          })}
        </TooltipContent>
      </Tooltip>
    ) : toothBody;

    // No per-tooth menu chip anymore — actions live in the sticky action bar
    // above the chart. Hover/long-press still shows ledger via the tooltip.
    return <div key={tooth} className="inline-flex">{triggerWithTooltip}</div>;
  };

  const renderQuadrant = (teeth: string[], align: 'right' | 'left', size: 'sm' | 'md') => (
    <div className={`flex gap-1 flex-1 min-w-0 flex-wrap ${align === 'right' ? 'justify-end sm:justify-end' : 'justify-start sm:justify-start'}`}>
      {teeth.map((t) => renderTooth(t, size))}
    </div>
  );

  const tabLabel = activeTab === 'findings' ? 'Findings' : activeTab === 'plans' ? 'Plan' : 'Execution';
  const tabIcon =
    activeTab === 'findings' ? <Stethoscope className="w-3 h-3" /> :
    activeTab === 'plans' ? <ClipboardList className="w-3 h-3" /> :
    <Syringe className="w-3 h-3" />;
  const actionLabel =
    activeTab === 'findings' ? 'Add finding' :
    activeTab === 'plans' ? 'Add to plan' :
    'Mark progress';

  return (
    <div className="space-y-2">
      {/* Sticky action bar — appears when teeth are selected */}
      {!readOnly && selectedTeeth.length > 0 && (
        <div className="sticky top-0 z-10 -mx-3 px-3 py-1.5 bg-card/95 backdrop-blur border-b border-border/60 flex items-center flex-wrap gap-1.5">
          <Badge variant="secondary" className="text-[10px] gap-1">
            🦷 {selectedTeeth.length} tooth{selectedTeeth.length === 1 ? '' : 'h'}
          </Badge>
          <span className="text-[10px] text-muted-foreground hidden sm:inline truncate max-w-[140px]">
            {selectedTeeth.slice(0, 6).join(', ')}{selectedTeeth.length > 6 ? '…' : ''}
          </span>
          <Popover open={actionMenuOpen} onOpenChange={setActionMenuOpen}>
            <PopoverTrigger asChild>
              <Button size="sm" className="h-7 gap-1 text-[11px] ml-auto">
                {tabIcon}
                {actionLabel}
              </Button>
            </PopoverTrigger>
            <PopoverContent
              side="bottom"
              align="end"
              collisionPadding={12}
              className={`p-2 ${isMobile ? 'w-[calc(100vw-1.5rem)]' : 'w-80'}`}
            >
              <ToothPopoverBody
                tooth={selectedTeeth[0]}
                activeTab={activeTab}
                state={stateByTooth.get(selectedTeeth[0])}
                selectedTeeth={selectedTeeth}
                clinicalCodes={clinicalCodes}
                servicePresets={servicePresets}
                colorMap={colorMap}
                isMobile={isMobile}
                addTeeth={addTeeth}
                setLastClicked={setLastClicked}
                onAction={(payload) => {
                  onQuickAction?.(activeTab, payload as any);
                  setActionMenuOpen(false);
                }}
                onOpenFullForm={() => {
                  onOpenFullForm?.(activeTab, selectedTeeth);
                  setActionMenuOpen(false);
                }}
              />
            </PopoverContent>
          </Popover>
          <Button size="sm" variant="ghost" className="h-7 text-[10px] px-2" onClick={() => onSelectedTeethChange([])}>
            Clear
          </Button>
        </div>
      )}

      {/* Arch / quadrant chips */}
      {!readOnly && (
        <div className="flex items-center flex-wrap gap-1">
          <Badge variant="outline" className="text-[10px] font-normal">
            Active: <span className="ml-1 font-semibold">{tabLabel}</span>
          </Badge>
          {(['UR', 'UL', 'LR', 'LL'] as const).map((q) => (
            <Button key={q} size="sm" variant="outline" className="h-6 px-2 text-[10px]" onClick={() => addTeeth(QUADRANTS[q])}>
              {q}
            </Button>
          ))}
          <Button size="sm" variant="outline" className="h-6 px-2 text-[10px]" onClick={() => addTeeth(UPPER_TEETH)}>Upper</Button>
          <Button size="sm" variant="outline" className="h-6 px-2 text-[10px]" onClick={() => addTeeth(LOWER_TEETH)}>Lower</Button>
          <Button size="sm" variant="outline" className="h-6 px-2 text-[10px]" onClick={() => addTeeth([...UPPER_TEETH, ...LOWER_TEETH])}>Full mouth</Button>
          {onShowDeciduousChange && (
            <label className="ml-auto flex items-center gap-1 text-[10px] text-muted-foreground cursor-pointer">
              <input
                type="checkbox"
                checked={!!showDeciduous}
                onChange={(e) => onShowDeciduousChange(e.target.checked)}
                className="h-3 w-3"
              />
              Deciduous
            </label>
          )}
        </div>
      )}

      {/* Permanent dentition */}
      <div className="space-y-1">
        <div className="flex justify-between text-[8px] uppercase tracking-wider text-muted-foreground px-1">
          <span>Upper Right (Q1)</span><span>Upper Left (Q2)</span>
        </div>
        <div className="flex flex-col sm:flex-row items-stretch gap-1">
          {renderQuadrant(UPPER_TEETH.slice(0, 8), 'right', 'md')}
          <span className="hidden sm:block w-px bg-primary/40 mx-1 self-stretch" aria-hidden />
          <span className="sm:hidden h-px bg-primary/40 my-0.5 self-stretch" aria-hidden />
          {renderQuadrant(UPPER_TEETH.slice(8), 'left', 'md')}
        </div>
        <div className="border-t border-dashed border-border/40 my-1" />
        <div className="flex flex-col sm:flex-row items-stretch gap-1">
          {renderQuadrant(LOWER_TEETH.slice(0, 8), 'right', 'md')}
          <span className="hidden sm:block w-px bg-primary/40 mx-1 self-stretch" aria-hidden />
          <span className="sm:hidden h-px bg-primary/40 my-0.5 self-stretch" aria-hidden />
          {renderQuadrant(LOWER_TEETH.slice(8), 'left', 'md')}
        </div>
        <div className="flex justify-between text-[8px] uppercase tracking-wider text-muted-foreground px-1">
          <span>Lower Right (Q4)</span><span>Lower Left (Q3)</span>
        </div>
      </div>

      {showDeciduous && (
        <div className="space-y-1 mt-2 pt-2 border-t border-border/30">
          <p className="text-[8px] text-muted-foreground text-center font-medium">DECIDUOUS</p>
          <div className="flex flex-col sm:flex-row items-stretch gap-1">
            {renderQuadrant(UPPER_DECIDUOUS.slice(0, 5), 'right', 'sm')}
            <span className="hidden sm:block w-px bg-primary/40 mx-1 self-stretch" aria-hidden />
            <span className="sm:hidden h-px bg-primary/40 my-0.5 self-stretch" aria-hidden />
            {renderQuadrant(UPPER_DECIDUOUS.slice(5), 'left', 'sm')}
          </div>
          <div className="border-t border-dashed border-border/40 my-1" />
          <div className="flex flex-col sm:flex-row items-stretch gap-1">
            {renderQuadrant(LOWER_DECIDUOUS.slice(0, 5), 'right', 'sm')}
            <span className="hidden sm:block w-px bg-primary/40 mx-1 self-stretch" aria-hidden />
            <span className="sm:hidden h-px bg-primary/40 my-0.5 self-stretch" aria-hidden />
            {renderQuadrant(LOWER_DECIDUOUS.slice(5), 'left', 'sm')}
          </div>
        </div>
      )}

      {/* Collapsible legend — severity scale + in-use findings/procedures grouped by category */}
      {(() => {
        const findingsInUse = new Map<string, { color: string; category: string }>();
        const procsInUse = new Map<string, { color: string; category: string }>();
        const presetByName = new Map(presets.map((p) => [p.name.toLowerCase(), p]));
        const presetByCode = new Map(presets.filter((p) => p.code).map((p) => [p.code!.toLowerCase(), p]));
        stateByTooth.forEach((s) => {
          s.findings.forEach((f) => {
            const codeArr = Array.isArray(f.icd10_codes) ? f.icd10_codes : [];
            const code = codeArr.map((c: any) => (typeof c === 'string' ? c : c?.code)).find(Boolean) as string | undefined;
            const label = code || f.finding_description || 'Finding';
            const col = code ? colorMap.forCode(code) : colorMap.forName(f.finding_description || '');
            const cat = (code && presetByCode.get(code.toLowerCase())?.category)
              || presetByName.get((f.finding_description || '').toLowerCase())?.category
              || 'Uncategorized';
            findingsInUse.set(label, { color: col, category: cat || 'Uncategorized' });
          });
          [...s.completed, ...s.inProgress, ...s.planned].forEach((p) => {
            const label = p.procedure_name;
            const col = p.procedure_code ? colorMap.forCode(p.procedure_code) : colorMap.forName(p.procedure_name);
            const cat = (p.procedure_code && presetByCode.get(p.procedure_code.toLowerCase())?.category)
              || presetByName.get(p.procedure_name.toLowerCase())?.category
              || 'Uncategorized';
            procsInUse.set(label, { color: col, category: cat || 'Uncategorized' });
          });
        });
        const groupBy = (m: Map<string, { color: string; category: string }>) => {
          const g = new Map<string, Array<{ label: string; color: string }>>();
          m.forEach((v, label) => {
            if (!g.has(v.category)) g.set(v.category, []);
            g.get(v.category)!.push({ label, color: v.color });
          });
          return Array.from(g.entries()).sort((a, b) => a[0].localeCompare(b[0]));
        };
        const findingsGrouped = groupBy(findingsInUse);
        const procsGrouped = groupBy(procsInUse);
        const summary = `${findingsInUse.size} finding${findingsInUse.size === 1 ? '' : 's'} · ${procsInUse.size} procedure${procsInUse.size === 1 ? '' : 's'}`;
        return (
          <div className="border-t border-border/30 pt-1">
            <button
              type="button"
              onClick={toggleLegend}
              className="flex items-center gap-1 text-[10px] text-muted-foreground hover:text-foreground w-full"
              aria-expanded={legendOpen}
            >
              {legendOpen ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
              <span className="font-medium">Legend</span>
              <span className="opacity-70">· {summary} · severity scale</span>
            </button>
            {legendOpen && (
              <div className="mt-2 space-y-2 text-[10px]">
                {/* Severity & state */}
                <div className="space-y-1.5">
                  <p className="font-medium text-foreground/70">What the chart means</p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-3 gap-y-1 text-muted-foreground">
                    <span className="flex items-center gap-1.5">
                      <span className="w-3 h-3 rounded" style={{ border: `${SEVERITY_WEIGHT.severe}px solid ${SEVERITY_BORDER.severe}` }} />
                      Border thickness = severity
                    </span>
                    <span className="flex items-center gap-1.5 opacity-90">
                      <span className="inline-flex items-center gap-0.5">
                        <span className="w-2.5 h-2.5 rounded" style={{ border: `${SEVERITY_WEIGHT.mild}px solid ${SEVERITY_BORDER.mild}` }} />
                        <span className="w-2.5 h-2.5 rounded" style={{ border: `${SEVERITY_WEIGHT.moderate}px solid ${SEVERITY_BORDER.moderate}` }} />
                        <span className="w-2.5 h-2.5 rounded" style={{ border: `${SEVERITY_WEIGHT.severe}px solid ${SEVERITY_BORDER.severe}` }} />
                      </span>
                      Mild · Moderate · Severe
                    </span>
                    <span className="flex items-center gap-1.5">
                      <span className="w-3 h-3 rounded" style={{ border: `2px solid ${SPECIALTY_HINT_COLOR}` }} />
                      Border colour = finding's specialty
                    </span>
                    <span className="flex items-center gap-1.5">
                      <span className="w-3 h-3 rounded relative">
                        <span className="absolute inset-[2px] rounded-sm" style={{ border: `1.5px dashed ${SPECIALTY_HINT_COLOR}` }} />
                      </span>
                      Dotted ring = planned / in-progress procedure
                    </span>
                    <span className="flex items-center gap-1.5">
                      <span className="w-3 h-3 rounded" style={{ backgroundColor: tint(SPECIALTY_HINT_COLOR, 0.55) }} />
                      Solid fill = completed procedure
                    </span>
                    <span className="flex items-center gap-1.5">
                      <span
                        className="w-3 h-3 rounded"
                        style={{ backgroundImage: 'repeating-linear-gradient(45deg, hsl(var(--warning, 35 92% 50%)) 0 2px, transparent 2px 5px)' }}
                      />
                      Hatched = conflict
                    </span>
                  </div>
                  <p className="text-[10px] text-muted-foreground/80 pl-0.5">
                    Conflict appears when a finding, plan and execution disagree on the same tooth — open the tooth to reconcile.
                  </p>
                </div>

                {/* Findings on chart */}
                {findingsGrouped.length > 0 && (
                  <div>
                    <p className="font-medium text-foreground/70 mb-0.5">Findings on this chart</p>
                    <p className="text-[9px] text-muted-foreground/80 mb-1">Findings here become candidates for new plans.</p>
                    <div className="max-h-32 overflow-y-auto space-y-1">
                      {findingsGrouped.map(([cat, items]) => (
                        <div key={`fg-${cat}`} className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <span className="text-[9px] uppercase tracking-wider text-muted-foreground/80 mr-1">{cat}</span>
                          {items.map((it) => (
                            <span key={`fi-${it.label}`} className="inline-flex items-center gap-1 text-muted-foreground">
                              <span className="w-2.5 h-2.5 rounded" style={{ backgroundColor: it.color }} />
                              <span className="truncate max-w-[140px]">{it.label}</span>
                            </span>
                          ))}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Procedures on chart */}
                {procsGrouped.length > 0 && (
                  <div>
                    <p className="font-medium text-foreground/70 mb-1">Procedures on this chart</p>
                    <div className="max-h-32 overflow-y-auto space-y-1">
                      {procsGrouped.map(([cat, items]) => (
                        <div key={`pg-${cat}`} className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <span className="text-[9px] uppercase tracking-wider text-muted-foreground/80 mr-1">{cat}</span>
                          {items.map((it) => (
                            <span key={`pi-${it.label}`} className="inline-flex items-center gap-1 text-muted-foreground">
                              <span className="w-2.5 h-2.5 rounded" style={{ backgroundColor: it.color }} />
                              <span className="truncate max-w-[140px]">{it.label}</span>
                            </span>
                          ))}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })()}

      {selectedTeeth.length > 0 && (
        <div className="flex gap-1 flex-wrap">
          {selectedTeeth.map((t) => <Badge key={t} variant="secondary" className="text-[9px]">🦷 {t}</Badge>)}
        </div>
      )}
    </div>
  );
};

// ---------- Popover body (tab-aware) ----------

const ToothPopoverBody: React.FC<{
  tooth: string;
  activeTab: ClinicalChartTab;
  state?: ToothState;
  selectedTeeth: string[];
  clinicalCodes: Array<{ id: string; code: string; description: string; is_common: boolean }>;
  servicePresets: Array<{ id: string; name: string; code: string | null; fee_usd: number | null; unit_price: number | null }>;
  colorMap: ReturnType<typeof useClinicalColorMap>['map'];
  isMobile: boolean;
  addTeeth: (teeth: string[]) => void;
  setLastClicked: (t: string) => void;
  onAction: (payload: any) => void;
  onOpenFullForm: () => void;
}> = ({ tooth, activeTab, state, selectedTeeth, clinicalCodes, servicePresets, colorMap, isMobile, onAction, onOpenFullForm }) => {
  const [query, setQuery] = useState('');
  const rowCls = `flex items-center gap-2 px-2 rounded text-left hover:bg-accent w-full touch-manipulation ${isMobile ? 'py-2.5 text-[12px]' : 'py-1.5 text-[11px]'}`;

  const teethLabel = selectedTeeth.length > 1
    ? `${selectedTeeth.length} teeth (${selectedTeeth.slice(0, 3).join(', ')}${selectedTeeth.length > 3 ? '…' : ''})`
    : `Tooth ${tooth}`;

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between pb-1 border-b">
        <div className="text-[11px] font-semibold">{teethLabel}</div>
        <Badge variant="outline" className="text-[9px]">{activeTab === 'plans' ? 'Plan' : activeTab === 'execution' ? 'Execution' : 'Findings'}</Badge>
      </div>

      {activeTab === 'findings' && (
        <>
          <div className="relative">
            <Search className="w-3 h-3 absolute left-2 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search ICD-10…"
              className="h-7 pl-7 text-[11px]"
            />
          </div>
          <div className="max-h-56 overflow-y-auto -mx-1">
            {(query.length >= 2
              ? clinicalCodes.filter((c) => c.code.toLowerCase().includes(query.toLowerCase()) || c.description.toLowerCase().includes(query.toLowerCase())).slice(0, 12)
              : clinicalCodes.filter((c) => c.is_common).slice(0, 10)
            ).map((c) => (
              <button
                key={c.id}
                className={rowCls}
                onClick={() => onAction({ kind: 'add_finding', teeth: selectedTeeth, codeId: c.id, code: c.code, description: c.description, severity: 'moderate' })}
              >
                <span className="w-3 h-3 rounded-sm shrink-0" style={{ backgroundColor: colorMap.forCode(c.code) }} />
                <span className="font-mono text-[10px] text-muted-foreground shrink-0">{c.code}</span>
                <span className="flex-1 truncate">{c.description}</span>
              </button>
            ))}
            {clinicalCodes.length === 0 && (
              <div className="text-[10px] text-muted-foreground px-2 py-2 italic">No codes catalogued yet.</div>
            )}
          </div>
          <button className={`${rowCls} border-t mt-1 text-primary`} onClick={onOpenFullForm}>
            Open full Findings form…
          </button>
        </>
      )}

      {activeTab === 'plans' && (
        <>
          <div className="relative">
            <Search className="w-3 h-3 absolute left-2 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search services / procedures…"
              className="h-7 pl-7 text-[11px]"
            />
          </div>
          <div className="max-h-56 overflow-y-auto -mx-1">
            {(query.length >= 1
              ? servicePresets.filter((p) => p.name.toLowerCase().includes(query.toLowerCase()) || (p.code || '').toLowerCase().includes(query.toLowerCase())).slice(0, 20)
              : servicePresets.slice(0, 20)
            ).map((p) => (
              <button
                key={p.id}
                className={rowCls}
                onClick={() => onAction({ kind: 'add_procedure', teeth: selectedTeeth, presetId: p.id, name: p.name, code: p.code })}
              >
                <span className="w-3 h-3 rounded-sm shrink-0" style={{ backgroundColor: colorMap.forPresetId(p.id) }} />
                <span className="flex-1 truncate">{p.name}</span>
                {(p.fee_usd ?? p.unit_price) != null && (
                  <span className="text-[9px] text-muted-foreground shrink-0">${Number(p.fee_usd ?? p.unit_price).toFixed(0)}</span>
                )}
              </button>
            ))}
            {servicePresets.length === 0 && (
              <div className="text-[10px] text-muted-foreground px-2 py-2 italic">No services configured. Add them in Preset Management.</div>
            )}
          </div>
          <button className={`${rowCls} border-t mt-1 text-primary`} onClick={onOpenFullForm}>
            Open full Plan form…
          </button>
        </>
      )}

      {activeTab === 'execution' && (
        <>
          <div className="text-[10px] text-muted-foreground px-1">Procedures on this tooth</div>
          <div className="max-h-56 overflow-y-auto -mx-1">
            {[...(state?.planned || []), ...(state?.inProgress || [])].map((p) => (
              <div key={p.id} className="flex items-center gap-1 px-1.5 py-1">
                <span className="w-3 h-3 rounded-sm shrink-0" style={{ backgroundColor: colorMap.forName(p.procedure_name) }} />
                <span className="flex-1 truncate text-[11px]">{p.procedure_name}</span>
                {p.status !== 'in_progress' && (
                  <Button size="sm" variant="outline" className="h-6 text-[9px] px-1.5" onClick={() => onAction({ kind: 'advance_procedure', procedureId: p.id, nextStatus: 'in_progress' })}>
                    Start
                  </Button>
                )}
                <Button size="sm" className="h-6 text-[9px] px-1.5" onClick={() => onAction({ kind: 'advance_procedure', procedureId: p.id, nextStatus: 'completed' })}>
                  Done
                </Button>
              </div>
            ))}
            {(!state?.planned?.length && !state?.inProgress?.length) && (
              <div className="text-[10px] text-muted-foreground px-2 py-2 italic">No planned procedures on this tooth.</div>
            )}
            {state?.completed?.length ? (
              <div className="text-[10px] text-muted-foreground px-2 pt-2 border-t mt-1">
                Completed: {state.completed.map((p) => p.procedure_name).join(', ')}
              </div>
            ) : null}
          </div>
          <button className={`${rowCls} border-t mt-1 text-primary`} onClick={onOpenFullForm}>
            Open full Execution view…
          </button>
        </>
      )}
    </div>
  );
};

export default ClinicalToothChart;