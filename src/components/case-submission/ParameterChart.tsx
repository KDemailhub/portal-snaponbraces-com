/**
 * ParameterChart — single Palmer-style tooth chart shared across every
 * service in a case request. Each tooth can carry one or more parameters
 * tagged to a specific case-request item (e.g. tooth 14 = "extraction"
 * for the Aligners item AND "restoration" for the Crown item).
 *
 * Replaces the older `UnifiedToothChart` and the per-item Chart tabs.
 * The chart is mobile-friendly (Palmer SVG is responsive, toolbar wraps,
 * deciduous arch toggleable) and lives once at the top of the items area.
 *
 * Shape (controlled, kept on CaseSubmission state):
 *   { "11": [{ itemId, paramKey }], "12": [...] }
 *
 * Notes
 * ─────
 * • The available parameters are derived from the user's selected items:
 *   each item contributes a fixed set of parameters based on its spec
 *   (`group` + a sensible default list) plus a generic "Treat" tag for
 *   items whose spec doesn't define one.
 * • Per-item `toothSelection` arrays are derived from this map at save
 *   time so case-conversion + downstream consumers keep working.
 */
import React, { useMemo, useState } from 'react';
import PalmerToothGrid from '@/components/clinical/PalmerToothGrid';
import { TooltipProvider } from '@/components/ui/tooltip';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Eraser } from 'lucide-react';
import { getItemSpec } from '@/lib/item-spec';
import type { Preset } from '@/types';
import type { CaseItemDraft } from './CaseItemEditor';

export interface ToothParamTag {
  itemId: string;
  paramKey: string; // e.g. "extraction", "ipr", "restoration"
}

export type ToothParamMap = Record<string, ToothParamTag[]>;

interface Props {
  items: CaseItemDraft[];
  presets: Preset[];
  value: ToothParamMap;
  onChange: (next: ToothParamMap) => void;
  readOnly?: boolean;
}

/** Default parameters offered per spec.group. */
const GROUP_PARAMS: Record<string, { key: string; label: string; color: string }[]> = {
  orthodontic: [
    { key: 'extraction',  label: 'Extraction',  color: 'hsl(0 70% 55%)' },
    { key: 'restrict',    label: 'Restricted',  color: 'hsl(30 80% 55%)' },
    { key: 'no_attach',   label: 'No Attach.',  color: 'hsl(45 80% 50%)' },
    { key: 'ipr',         label: 'IPR',         color: 'hsl(200 70% 50%)' },
    { key: 'missing',     label: 'Missing',     color: 'hsl(var(--muted-foreground))' },
  ],
  dental_lab: [
    { key: 'restoration', label: 'Restoration', color: 'hsl(280 60% 60%)' },
    { key: 'crown',       label: 'Crown',       color: 'hsl(220 70% 55%)' },
    { key: 'bridge',      label: 'Bridge',      color: 'hsl(180 60% 45%)' },
    { key: 'missing',     label: 'Missing',     color: 'hsl(var(--muted-foreground))' },
  ],
  diagnostic: [
    { key: 'note',        label: 'Note',        color: 'hsl(var(--primary))' },
  ],
  other: [
    { key: 'treat',       label: 'Treat',       color: 'hsl(var(--primary))' },
  ],
};

const ParameterChart: React.FC<Props> = ({ items, presets, value, onChange, readOnly }) => {
  const [activeItemId, setActiveItemId] = useState<string | null>(items[0]?.id || null);
  const [activeParam, setActiveParam] = useState<string>('');
  const [showDeciduous, setShowDeciduous] = useState(false);
  const [showAllServices, setShowAllServices] = useState(false);

  // Sync active item when items change
  React.useEffect(() => {
    if (!items.find((it) => it.id === activeItemId)) {
      setActiveItemId(items[0]?.id || null);
      setActiveParam('');
    }
  }, [items, activeItemId]);

  const activeItem = useMemo(
    () => items.find((it) => it.id === activeItemId) || null,
    [items, activeItemId],
  );

  const availableParams = useMemo(() => {
    if (!activeItem) return [];
    const preset = presets.find((p) => p.id === activeItem.presetId);
    const spec = getItemSpec(preset);
    return GROUP_PARAMS[spec.group] || GROUP_PARAMS.other;
  }, [activeItem, presets]);

  // Default-select first available parameter when active item changes
  React.useEffect(() => {
    if (availableParams.length > 0 && !availableParams.find((p) => p.key === activeParam)) {
      setActiveParam(availableParams[0].key);
    }
  }, [availableParams, activeParam]);

  const paramColor = (itemId: string, key: string): string => {
    const it = items.find((i) => i.id === itemId);
    const preset = presets.find((p) => p.id === it?.presetId);
    const group = getItemSpec(preset).group;
    const list = GROUP_PARAMS[group] || GROUP_PARAMS.other;
    return list.find((p) => p.key === key)?.color || 'hsl(var(--primary))';
  };

  /** For PalmerToothPicker — only the active item's tags drive primary colour
   * by default; others are surfaced as faded indicators when showAllServices. */
  const assignedMap = useMemo(() => {
    const map = new Map<string, { color: string; label?: string; faded?: boolean }>();
    Object.entries(value || {}).forEach(([tooth, tags]) => {
      const tagList = Array.isArray(tags) ? tags : [];
      const own = tagList.find((t) => t.itemId === activeItemId);
      if (own) {
        map.set(tooth, { color: paramColor(own.itemId, own.paramKey), label: own.paramKey });
      } else if (showAllServices && tagList[0]) {
        map.set(tooth, { color: paramColor(tagList[0].itemId, tagList[0].paramKey), label: tagList[0].paramKey, faded: true });
      }
    });
    return map;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, items, presets, activeItemId, showAllServices]);

  const [picked, setPicked] = useState<Set<string>>(new Set());

  const applyToPicked = () => {
    if (!picked.size || !activeItem || !activeParam) return;
    const next: ToothParamMap = { ...value };
    picked.forEach((tooth) => {
      const existing = Array.isArray(next[tooth]) ? next[tooth] : [];
      const has = existing.some((t) => t.itemId === activeItem.id && t.paramKey === activeParam);
      next[tooth] = has ? existing : [...existing, { itemId: activeItem.id, paramKey: activeParam }];
    });
    onChange(next);
    setPicked(new Set());
  };

  const removeFromPicked = () => {
    if (!picked.size || !activeItem || !activeParam) return;
    const next: ToothParamMap = { ...value };
    picked.forEach((tooth) => {
      const existing = Array.isArray(next[tooth]) ? next[tooth] : [];
      const remaining = existing.filter(
        (t) => !(t.itemId === activeItem.id && t.paramKey === activeParam),
      );
      if (remaining.length === 0) delete next[tooth];
      else next[tooth] = remaining;
    });
    onChange(next);
    setPicked(new Set());
  };

  const clearAll = () => {
    onChange({});
    setPicked(new Set());
  };

  // Counts per (itemId, paramKey)
  const counts = useMemo(() => {
    const c = new Map<string, number>();
    Object.values(value || {}).forEach((tags) => {
      const tagList = Array.isArray(tags) ? tags : [];
      tagList.forEach((t) => {
        const k = `${t.itemId}::${t.paramKey}`;
        c.set(k, (c.get(k) || 0) + 1);
      });
    });
    return c;
  }, [value]);

  if (items.length === 0) {
    return (
      <div className="text-xs text-muted-foreground italic p-4 rounded-md border border-dashed border-border/50">
        Select one or more services above to enable the tooth chart.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {/* Service selector — chips show which item the next clicks belong to */}
      <div className="flex flex-wrap items-center gap-1.5 p-2 rounded-md border border-border/50 bg-muted/20">
        <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider mr-1">
          For service
        </span>
        {items.map((it, idx) => {
          const isActive = it.id === activeItemId;
          return (
            <Button
              key={it.id}
              type="button"
              size="sm"
              variant={isActive ? 'default' : 'outline'}
              className="h-7 text-[11px] px-2 gap-1"
              onClick={() => setActiveItemId(it.id)}
              disabled={readOnly}
            >
              <Badge variant="secondary" className="h-4 px-1 text-[9px] -ml-1">{idx + 1}</Badge>
              <span className="truncate max-w-[140px]">{it.name}</span>
            </Button>
          );
        })}
      </div>

      {/* Parameter toolbar — what the next clicks tag selected teeth as */}
      {activeItem && (
        <div className="flex flex-wrap items-center gap-1.5 p-2 rounded-md border border-border/50 bg-muted/30">
          <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider mr-1">
            Mark as
          </span>
          {availableParams.map((p) => {
            const isActive = activeParam === p.key;
            const cnt = counts.get(`${activeItem.id}::${p.key}`) || 0;
            return (
              <Button
                key={p.key}
                type="button"
                size="sm"
                variant={isActive ? 'default' : 'outline'}
                className="h-7 text-[11px] px-2 gap-1"
                onClick={() => setActiveParam(p.key)}
                style={isActive ? { backgroundColor: p.color, color: 'white', borderColor: p.color } : undefined}
                disabled={readOnly}
              >
                <span
                  className="w-2 h-2 rounded-sm"
                  style={{ backgroundColor: p.color, opacity: isActive ? 1 : 0.7 }}
                />
                {p.label}
                {cnt > 0 && <Badge variant="secondary" className="h-4 px-1 text-[9px]">{cnt}</Badge>}
              </Button>
            );
          })}
          <div className="ml-auto flex items-center gap-1">
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-7 text-[11px] px-2"
              disabled={readOnly || !picked.size}
              onClick={applyToPicked}
            >
              Apply ({picked.size})
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-7 text-[11px] px-2 text-muted-foreground"
              disabled={readOnly || !picked.size}
              onClick={removeFromPicked}
            >
              Unset
            </Button>
            {Object.keys(value || {}).length > 0 && !readOnly && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="h-7 text-[11px] px-2 text-destructive"
                onClick={clearAll}
              >
                <Eraser className="w-3 h-3 mr-1" /> Clear
              </Button>
            )}
          </div>
        </div>
      )}

      <div className="flex items-center justify-end gap-3 text-[10px]">
        <label className="flex items-center gap-1 cursor-pointer">
          <input type="checkbox" checked={showAllServices} onChange={(e) => setShowAllServices(e.target.checked)} />
          <span>Show other services (faded)</span>
        </label>
      </div>

      <TooltipProvider delayDuration={200}>
        <PalmerToothGrid
          selected={picked}
          onChange={setPicked}
          assignedTeeth={assignedMap}
          readOnly={readOnly}
          showDeciduous={showDeciduous}
          onShowDeciduousChange={setShowDeciduous}
          legend={false}
        />
      </TooltipProvider>

      {/* Per-tooth summary — small chips showing every parameter on that tooth */}
      {Object.keys(value || {}).length > 0 && (
        <div className="flex flex-wrap gap-1 pt-2 border-t border-border/50">
          {Object.entries(value)
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([tooth, tags]) => {
              const tagList = Array.isArray(tags) ? tags : [];
              if (tagList.length === 0) return null;
              return (
                <Badge
                  key={tooth}
                  variant="outline"
                  className="text-[10px] gap-1"
                  style={{ borderColor: paramColor(tagList[0]?.itemId || '', tagList[0]?.paramKey || '') }}
                >
                  <span className="font-mono">{tooth}</span>
                  {tagList.map((t, i) => {
                    const item = items.find((it) => it.id === t.itemId);
                    return (
                      <span
                        key={`${t.itemId}-${t.paramKey}-${i}`}
                        className="px-1 rounded text-white text-[9px] leading-none py-0.5"
                        style={{ backgroundColor: paramColor(t.itemId, t.paramKey) }}
                        title={`${item?.name || 'item'} • ${t.paramKey}`}
                      >
                        {t.paramKey}
                      </span>
                    );
                  })}
                </Badge>
              );
            })}
        </div>
      )}
    </div>
  );
};

export default ParameterChart;
