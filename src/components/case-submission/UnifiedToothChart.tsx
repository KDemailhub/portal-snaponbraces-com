/**
 * UnifiedToothChart — single Palmer-style chart with a clinical flag toolbar.
 * Replaces multiple per-work-order tooth pickers in CaseSubmission with one
 * canonical chart whose state is a flag map per tooth.
 *
 * Shape:
 *   { "11": { flags: ["extraction"], services: ["aligners"] }, ... }
 *
 * Flags mirror the uploaded HTML reference and align with severity mapping
 * used by clinical_findings on case conversion (see lib/case-conversion.ts).
 */
import React, { useMemo, useState } from 'react';
import PalmerToothPicker from '@/components/PalmerToothPicker';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Eraser } from 'lucide-react';

export type ToothFlag =
  | 'missing'
  | 'extraction'
  | 'restrict'
  | 'no_attach'
  | 'ipr'
  | 'restoration';

export interface ToothChartEntry {
  flags: ToothFlag[];
  services?: string[];
  notes?: string;
}

export type ToothChartMap = Record<string, ToothChartEntry>;

interface UnifiedToothChartProps {
  value: ToothChartMap;
  onChange: (next: ToothChartMap) => void;
  readOnly?: boolean;
}

const FLAG_META: { key: ToothFlag; label: string; color: string; short: string }[] = [
  { key: 'missing',    label: 'Missing',     color: 'hsl(var(--muted-foreground))', short: 'M' },
  { key: 'extraction', label: 'Extraction',  color: 'hsl(0 70% 55%)',               short: 'X' },
  { key: 'restrict',   label: 'Restricted',  color: 'hsl(30 80% 55%)',              short: 'R' },
  { key: 'no_attach',  label: 'No Attach.',  color: 'hsl(45 80% 50%)',              short: 'N' },
  { key: 'ipr',        label: 'IPR',         color: 'hsl(200 70% 50%)',             short: 'I' },
  { key: 'restoration',label: 'Restoration', color: 'hsl(280 60% 60%)',             short: 'P' },
];

const FLAG_COLOR: Record<ToothFlag, string> = Object.fromEntries(
  FLAG_META.map((f) => [f.key, f.color]),
) as Record<ToothFlag, string>;

const UnifiedToothChart: React.FC<UnifiedToothChartProps> = ({ value, onChange, readOnly }) => {
  const [activeFlag, setActiveFlag] = useState<ToothFlag>('extraction');
  const [picked, setPicked] = useState<Set<string>>(new Set());

  /** Derived: for the picker's `assignedTeeth` map — first flag drives colour. */
  const assignedMap = useMemo(() => {
    const map = new Map<string, { color: string; label?: string }>();
    Object.entries(value || {}).forEach(([tooth, entry]) => {
      const first = entry.flags?.[0];
      if (first) {
        map.set(tooth, { color: FLAG_COLOR[first], label: first });
      }
    });
    return map;
  }, [value]);

  const applyFlagToPicked = () => {
    if (!picked.size) return;
    const next: ToothChartMap = { ...value };
    picked.forEach((t) => {
      const existing = next[t]?.flags || [];
      next[t] = {
        ...(next[t] || {}),
        flags: existing.includes(activeFlag) ? existing : [...existing, activeFlag],
      };
    });
    onChange(next);
    setPicked(new Set());
  };

  const removeFlagFromPicked = () => {
    if (!picked.size) return;
    const next: ToothChartMap = { ...value };
    picked.forEach((t) => {
      const entry = next[t];
      if (!entry) return;
      const remaining = (entry.flags || []).filter((f) => f !== activeFlag);
      if (remaining.length === 0) delete next[t];
      else next[t] = { ...entry, flags: remaining };
    });
    onChange(next);
    setPicked(new Set());
  };

  const clearAll = () => {
    onChange({});
    setPicked(new Set());
  };

  const counts = useMemo(() => {
    const c: Record<ToothFlag, number> = {
      missing: 0, extraction: 0, restrict: 0, no_attach: 0, ipr: 0, restoration: 0,
    };
    Object.values(value || {}).forEach((entry) => {
      (entry.flags || []).forEach((f) => { if (f in c) c[f]++; });
    });
    return c;
  }, [value]);

  return (
    <div className="space-y-3">
      {/* Flag toolbar */}
      {!readOnly && (
        <div className="flex flex-wrap items-center gap-1.5 p-2 rounded-md border border-border/50 bg-muted/30">
          <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider mr-1">
            Mark as
          </span>
          {FLAG_META.map((f) => {
            const isActive = activeFlag === f.key;
            return (
              <Button
                key={f.key}
                type="button"
                size="sm"
                variant={isActive ? 'default' : 'outline'}
                className="h-7 text-[11px] px-2 gap-1"
                onClick={() => setActiveFlag(f.key)}
                style={isActive ? { backgroundColor: f.color, color: 'white', borderColor: f.color } : undefined}
              >
                <span
                  className="w-2 h-2 rounded-sm"
                  style={{ backgroundColor: f.color, opacity: isActive ? 1 : 0.7 }}
                />
                {f.label}
                {counts[f.key] > 0 && (
                  <Badge variant="secondary" className="h-4 px-1 text-[9px]">{counts[f.key]}</Badge>
                )}
              </Button>
            );
          })}
          <div className="ml-auto flex items-center gap-1">
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-7 text-[11px] px-2"
              disabled={!picked.size}
              onClick={applyFlagToPicked}
            >
              Apply ({picked.size})
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-7 text-[11px] px-2 text-muted-foreground"
              disabled={!picked.size}
              onClick={removeFlagFromPicked}
            >
              Unset
            </Button>
            {Object.keys(value || {}).length > 0 && (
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

      <PalmerToothPicker
        selected={picked}
        onChange={setPicked}
        assignedTeeth={assignedMap}
        readOnly={readOnly}
      />

      {/* Per-tooth summary (compact) */}
      {Object.keys(value || {}).length > 0 && (
        <div className="flex flex-wrap gap-1 pt-1 border-t border-border/50">
          {Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([tooth, entry]) => (
            <Badge
              key={tooth}
              variant="outline"
              className="text-[10px] gap-1"
              style={{ borderColor: FLAG_COLOR[entry.flags?.[0] || 'missing'] }}
            >
              <span className="font-mono">{tooth}</span>
              {(entry.flags || []).map((f) => (
                <span
                  key={f}
                  className="px-1 rounded text-white text-[9px] leading-none py-0.5"
                  style={{ backgroundColor: FLAG_COLOR[f] }}
                  title={f}
                >
                  {FLAG_META.find((m) => m.key === f)?.short}
                </span>
              ))}
            </Badge>
          ))}
        </div>
      )}
    </div>
  );
};

export default UnifiedToothChart;
