import React, { useMemo, useCallback, useRef, useState } from 'react';
import { IPRData, ToothMarker, ToothMarkers, extractionsFromMarkers, mergeMarkers } from '@/lib/csv-parser';
import { useIsMobile } from '@/hooks/use-mobile';

interface IPRQuadrantDiagramProps {
  iprData: IPRData;
  editable?: boolean;
  selectedContacts?: Set<string>;
  onContactToggle?: (contactKey: string, event: React.MouseEvent) => void;
  /** Legacy auto-detected extractions (from movement CSV). Seed only —
   *  merged into `toothMarkers` as the "missing" marker when not present. */
  extractions?: { maxilla: string[]; mandible: string[] };
  /** User-assigned per-tooth markers persisted on plan_sections.data_json. */
  toothMarkers?: ToothMarkers;
  /** Provide to enable in-place marker editing. Consumer persists the result. */
  onToothMarkersChange?: (next: ToothMarkers) => void;
}

const UPPER_TEETH = ['18','17','16','15','14','13','12','11','21','22','23','24','25','26','27','28'];
const LOWER_TEETH = ['48','47','46','45','44','43','42','41','31','32','33','34','35','36','37','38'];

// --- Marker palette ----------------------------------------------------------
// Backgrounds use /70 (70% opacity) so the chip sits softly behind the tooth
// number per the design brief. `missing` keeps a higher opacity so the black
// ✕ box stays unmistakable.
interface MarkerStyle { label: string; bgClass: string; fgClass: string; }
const MARKER_STYLES: Record<ToothMarker, MarkerStyle> = {
  missing:    { label: 'Missing / Extracted', bgClass: 'bg-tooth-missing/85',    fgClass: 'text-tooth-missing-foreground' },
  attachment: { label: 'Attachment',          bgClass: 'bg-tooth-attachment/70', fgClass: 'text-tooth-attachment-foreground' },
  button:     { label: 'Button',              bgClass: 'bg-tooth-button/70',     fgClass: 'text-tooth-button-foreground' },
  complex:    { label: 'Complex Movement',    bgClass: 'bg-tooth-complex/70',    fgClass: 'text-tooth-complex-foreground' },
};
const MARKER_ORDER: ToothMarker[] = ['missing', 'attachment', 'button', 'complex'];

function getIPRColorClass(value: number): string {
  if (value <= 0) return '';
  if (value <= 0.1) return 'bg-ipr-low text-white';
  if (value <= 0.3) return 'bg-ipr-medium text-white';
  return 'bg-ipr-high text-white';
}

function getIPRDotColor(value: number): string {
  if (value <= 0) return '';
  if (value <= 0.1) return 'bg-ipr-low';
  if (value <= 0.3) return 'bg-ipr-medium';
  return 'bg-ipr-high';
}

interface ContactValue {
  combined: number;
  valA: number;
  valB: number;
}

function getContact(
  iprData: IPRData, arch: 'maxilla' | 'mandible', stepIdx: number,
  toothLeft: string, toothRight: string, teeth: string[]
): ContactValue {
  const step = iprData[arch]?.steps?.[stepIdx];
  if (!step) return { combined: 0, valA: 0, valB: 0 };

  const leftIdx = teeth.indexOf(toothLeft);
  const midlineIdx = 7;
  let valA = 0, valB = 0;

  if (leftIdx === midlineIdx) {
    valA = step.values[`${toothLeft}m`] || 0;
    valB = step.values[`${toothRight}m`] || 0;
  } else if (leftIdx < midlineIdx) {
    valA = step.values[`${toothLeft}m`] || 0;
    valB = step.values[`${toothRight}d`] || 0;
  } else {
    valA = step.values[`${toothLeft}d`] || 0;
    valB = step.values[`${toothRight}m`] || 0;
  }

  return { combined: Math.round((valA + valB) * 100) / 100, valA, valB };
}

function formatValue(contact: ContactValue): string {
  if (contact.combined <= 0) return '';
  if (contact.valA > 0 && contact.valB > 0) return contact.combined.toFixed(1);
  if (contact.valA > 0) return `${contact.valA.toFixed(1)}→`;
  if (contact.valB > 0) return `←${contact.valB.toFixed(1)}`;
  return contact.combined.toFixed(1);
}

export function getAllContactKeys(iprData: IPRData): string[] {
  const keys: string[] = [];
  for (const arch of ['maxilla', 'mandible'] as const) {
    const teeth = arch === 'maxilla' ? UPPER_TEETH : LOWER_TEETH;
    const steps = iprData[arch]?.steps || [];
    for (let si = 0; si < steps.length; si++) {
      for (let i = 0; i < teeth.length - 1; i++) {
        const contact = getContact(iprData, arch, si, teeth[i], teeth[i + 1], teeth);
        if (contact.combined > 0) {
          const key = `${arch}:${teeth[i]}-${teeth[i + 1]}`;
          if (!keys.includes(key)) keys.push(key);
        }
      }
    }
  }
  return keys;
}

// === Tooth-number cell — handles selection + marker rendering ================
interface ToothCellProps {
  tooth: string;
  marker?: ToothMarker;
  selected: boolean;
  editable: boolean;
  onClick?: (e: React.MouseEvent) => void;
}
const ToothCell: React.FC<ToothCellProps> = ({ tooth, marker, selected, editable, onClick }) => {
  const style = marker ? MARKER_STYLES[marker] : null;
  const title = marker
    ? `Tooth ${tooth} — ${style!.label}${editable ? ' (click to reselect)' : ''}`
    : editable
      ? `Tooth ${tooth} — click to select`
      : `Tooth ${tooth}`;
  return (
    <span
      role={editable ? 'button' : undefined}
      tabIndex={editable ? 0 : undefined}
      onClick={onClick}
      onKeyDown={editable && onClick ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClick(e as any); } } : undefined}
      title={title}
      className={`inline-flex items-center justify-center min-w-[20px] h-[16px] px-1 rounded-sm text-[10px] font-semibold leading-none transition-colors
        ${style ? `${style.bgClass} ${style.fgClass}` : 'text-foreground'}
        ${selected ? 'ring-2 ring-primary ring-offset-1 ring-offset-background' : ''}
        ${editable ? 'cursor-pointer hover:ring-2 hover:ring-primary/40' : ''}`}
    >
      {marker === 'missing' ? (
        <span className="inline-flex items-center gap-0.5"><span className="line-through opacity-80">{tooth}</span><span className="font-bold">✕</span></span>
      ) : (
        <span>{tooth}</span>
      )}
    </span>
  );
};

// === Desktop Table View ===
const ArchTable: React.FC<{
  arch: 'maxilla' | 'mandible'; teeth: string[]; iprData: IPRData; label: string; reverseStages?: boolean;
  editable?: boolean; selectedContacts?: Set<string>; onContactToggle?: (key: string, e: React.MouseEvent) => void;
  extractedSet?: Set<string>;
  markers?: Record<string, ToothMarker>;
  toothSelectMode?: boolean;
  selectedTeeth?: Set<string>;
  onToothClick?: (tooth: string, e: React.MouseEvent) => void;
}> = ({ arch, teeth, iprData, label, reverseStages, editable, selectedContacts, onContactToggle, extractedSet, markers, toothSelectMode, selectedTeeth, onToothClick }) => {
  const steps = iprData[arch]?.steps || [];

  const contacts = useMemo(() => {
    const pairs: { left: string; right: string }[] = [];
    for (let i = 0; i < teeth.length - 1; i++) {
      const left = teeth[i];
      const right = teeth[i + 1];
      const isGap = !!extractedSet && (extractedSet.has(left) || extractedSet.has(right));
      pairs.push({ left, right, ...(isGap ? { isGap: true } : {}) } as any);
    }
    return pairs;
  }, [teeth, extractedSet]);

  const rows = useMemo(() => {
    const result: { label: string; values: ContactValue[] }[] = [];
    steps.forEach((step, stepIdx) => {
      const vals = contacts.map((c: any) => c.isGap ? { combined: 0, valA: 0, valB: 0 } : getContact(iprData, arch, stepIdx, c.left, c.right, teeth));
      if (vals.some(v => v.combined > 0)) result.push({ label: step.step, values: vals });
    });
    if (reverseStages) result.reverse();
    return result;
  }, [steps, contacts, iprData, arch, teeth, reverseStages]);

  const midlineContactIdx = 7;
  const isEmptyArch = rows.length === 0;

  return (
    <div className="space-y-1">
      <div className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider px-1">{label}</div>
      <div className="overflow-x-auto print:overflow-visible">
        <table className="text-[10px] border-collapse w-full table-fixed">
          <thead>
            <tr>
              <th className="sticky left-0 bg-card z-10 w-[60px] print:static" />
              {teeth.map((t, i) => (
                <React.Fragment key={t}>
                  <th className={`text-center px-0 py-0.5 font-semibold ${i === 8 ? 'border-l-2 border-primary/30' : ''}`}>
                    <ToothCell
                      tooth={t}
                      marker={markers?.[t]}
                      selected={!!(toothSelectMode && selectedTeeth?.has(`${arch}:${t}`))}
                      editable={!!toothSelectMode}
                      onClick={toothSelectMode && onToothClick ? (e) => onToothClick(t, e) : undefined}
                    />
                  </th>
                  {i < teeth.length - 1 && <th className={`${i === midlineContactIdx ? 'border-l-2 border-r-2 border-primary/20' : ''}`} />}
                </React.Fragment>
              ))}
            </tr>
          </thead>
          <tbody>
            {isEmptyArch && (
              <tr>
                <td colSpan={teeth.length * 2} className="py-2 px-3 text-[10px] text-muted-foreground italic text-center">
                  No IPR planned for this arch
                </td>
              </tr>
            )}
            {rows.map((row, rowIdx) => (
              <tr key={rowIdx} className="border-t border-border/20 hover:bg-muted/20 transition-colors">
                <td className="sticky left-0 bg-card z-10 py-0.5 px-1.5 text-muted-foreground font-medium whitespace-nowrap text-[9px]">{row.label}</td>
                {teeth.map((t, i) => (
                  <React.Fragment key={t}>
                    <td className={`${i === 8 ? 'border-l-2 border-primary/30' : ''}`} />
                    {i < teeth.length - 1 && (
                      <td className={`text-center py-0.5 px-0 ${i === midlineContactIdx ? 'border-l-2 border-r-2 border-primary/20' : ''}`}>
                        {(contacts[i] as any).isGap ? (
                          <span className="inline-flex items-center justify-center min-w-[16px] h-[12px] rounded-sm bg-tooth-missing/85 text-tooth-missing-foreground text-[8px] font-bold" title="Missing / extracted tooth — no IPR">✕</span>
                        ) : row.values[i].combined > 0 ? (
                          <div
                            className={`inline-flex items-center justify-center min-w-[26px] h-[16px] rounded-sm text-[8px] font-bold ${getIPRColorClass(row.values[i].combined)} ${editable ? 'cursor-pointer ring-offset-1' : ''} ${selectedContacts?.has(`${arch}:${contacts[i].left}-${contacts[i].right}`) ? 'ring-2 ring-primary ring-offset-background' : ''}`}
                            title={`${contacts[i].left}-${contacts[i].right}: ${row.values[i].combined.toFixed(2)}mm${editable ? ' (click to select)' : ''}`}
                            onClick={editable && onContactToggle ? (e) => onContactToggle(`${arch}:${contacts[i].left}-${contacts[i].right}`, e) : undefined}
                          >
                            {formatValue(row.values[i])}
                          </div>
                        ) : null}
                      </td>
                    )}
                  </React.Fragment>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};

// === Mobile Vertical Card View ===
const ArchMobile: React.FC<{
  arch: 'maxilla' | 'mandible'; teeth: string[]; iprData: IPRData; label: string;
  editable?: boolean; selectedContacts?: Set<string>; onContactToggle?: (key: string, e: React.MouseEvent) => void;
  extractedSet?: Set<string>;
  markers?: Record<string, ToothMarker>;
  toothSelectMode?: boolean;
  selectedTeeth?: Set<string>;
  onToothClick?: (tooth: string, e: React.MouseEvent) => void;
}> = ({ arch, teeth, iprData, label, editable, selectedContacts, onContactToggle, extractedSet, markers, toothSelectMode, selectedTeeth, onToothClick }) => {
  const steps = iprData[arch]?.steps || [];

  const contacts = useMemo(() => {
    const pairs: { left: string; right: string }[] = [];
    for (let i = 0; i < teeth.length - 1; i++) {
      const left = teeth[i]; const right = teeth[i + 1];
      if (extractedSet?.has(left) || extractedSet?.has(right)) continue;
      pairs.push({ left, right });
    }
    return pairs;
  }, [teeth, extractedSet]);

  const rows = useMemo(() => {
    const result: { label: string; contacts: { pair: string; contactKey: string; value: ContactValue }[] }[] = [];
    steps.forEach((step, stepIdx) => {
      const activeContacts: { pair: string; contactKey: string; value: ContactValue }[] = [];
      contacts.forEach(c => {
        const val = getContact(iprData, arch, stepIdx, c.left, c.right, teeth);
        if (val.combined > 0) activeContacts.push({ pair: `${c.left}|${c.right}`, contactKey: `${arch}:${c.left}-${c.right}`, value: val });
      });
      if (activeContacts.length > 0) result.push({ label: step.step, contacts: activeContacts });
    });
    return result;
  }, [steps, contacts, iprData, arch, teeth]);

  return (
    <div className="space-y-2">
      <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">{label}</div>
      {/* Tooth chips — always visible so users can target them in tooth-select mode
          and see any active markers in read-only mode. */}
      <div className="flex flex-wrap items-center gap-1">
        {teeth.map((t) => (
          <ToothCell
            key={t}
            tooth={t}
            marker={markers?.[t]}
            selected={!!(toothSelectMode && selectedTeeth?.has(`${arch}:${t}`))}
            editable={!!toothSelectMode}
            onClick={toothSelectMode && onToothClick ? (e) => onToothClick(t, e) : undefined}
          />
        ))}
      </div>
      {rows.length === 0 && (
        <div className="rounded-lg border border-dashed border-border/60 px-3 py-2 text-[11px] text-muted-foreground italic">
          No IPR planned for this arch
        </div>
      )}
      {rows.map((row, rowIdx) => (
        <div key={rowIdx} className="rounded-lg border border-border/50 overflow-hidden">
          <div className="bg-muted/30 px-3 py-1.5 text-[11px] font-medium text-muted-foreground">{row.label}</div>
          <div className="divide-y divide-border/30">
            {row.contacts.map((c, cIdx) => (
              <div
                key={cIdx}
                className={`flex items-center justify-between px-3 py-2 ${editable ? 'cursor-pointer hover:bg-accent/30' : ''} ${selectedContacts?.has(c.contactKey) ? 'bg-primary/10 ring-1 ring-primary/30' : ''}`}
                onClick={editable && onContactToggle ? (e) => onContactToggle(c.contactKey, e) : undefined}
              >
                <div className="flex items-center gap-2">
                  <span className="font-mono text-sm font-semibold text-foreground">{c.pair}</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-sm font-medium">{formatValue(c.value)}<span className="text-muted-foreground text-xs">mm</span></span>
                  <div className={`w-3 h-3 rounded-full ${getIPRDotColor(c.value.combined)}`} />
                </div>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
};

const IPRQuadrantDiagram: React.FC<IPRQuadrantDiagramProps> = ({ iprData, editable, selectedContacts, onContactToggle, extractions, toothMarkers, onToothMarkersChange }) => {
  const isMobile = useIsMobile();

  // Merge auto-detected extractions into the user-edited markers without
  // clobbering manual selections. The merged map drives all rendering so
  // the diagram works for both legacy data and new manual annotations.
  const effectiveMarkers = useMemo(
    () => mergeMarkers(toothMarkers, extractions),
    [toothMarkers, extractions],
  );
  const effectiveExtractions = useMemo(
    () => extractionsFromMarkers(effectiveMarkers),
    [effectiveMarkers],
  );
  const upperExtracted = useMemo(() => new Set<string>(effectiveExtractions.maxilla), [effectiveExtractions]);
  const lowerExtracted = useMemo(() => new Set<string>(effectiveExtractions.mandible), [effectiveExtractions]);

  // Tooth-select mode — only available when the parent wires a marker setter.
  const canEditMarkers = !!onToothMarkersChange;
  const [toothSelectMode, setToothSelectMode] = useState(false);
  const [selectedTeeth, setSelectedTeeth] = useState<Set<string>>(new Set());
  const lastSelectedTooth = useRef<string | null>(null);

  const handleToothClick = useCallback((arch: 'maxilla' | 'mandible', tooth: string, e: React.MouseEvent) => {
    const key = `${arch}:${tooth}`;
    const teeth = arch === 'maxilla' ? UPPER_TEETH : LOWER_TEETH;
    setSelectedTeeth(prev => {
      const next = new Set(prev);
      if (e.shiftKey && lastSelectedTooth.current) {
        const [lastArch, lastTooth] = lastSelectedTooth.current.split(':');
        if (lastArch === arch) {
          const a = teeth.indexOf(lastTooth);
          const b = teeth.indexOf(tooth);
          if (a >= 0 && b >= 0) {
            const [from, to] = [Math.min(a, b), Math.max(a, b)];
            for (let i = from; i <= to; i++) next.add(`${arch}:${teeth[i]}`);
          }
        }
      } else if (e.ctrlKey || e.metaKey) {
        if (next.has(key)) next.delete(key); else next.add(key);
      } else {
        if (next.has(key) && next.size === 1) next.clear();
        else { next.clear(); next.add(key); }
      }
      lastSelectedTooth.current = key;
      return next;
    });
  }, []);

  const assignMarker = useCallback((marker: ToothMarker | null) => {
    if (!onToothMarkersChange || selectedTeeth.size === 0) return;
    const next: ToothMarkers = {
      maxilla: { ...(toothMarkers?.maxilla ?? {}) },
      mandible: { ...(toothMarkers?.mandible ?? {}) },
    };
    selectedTeeth.forEach(key => {
      const [arch, tooth] = key.split(':') as ['maxilla' | 'mandible', string];
      if (marker === null) delete next[arch][tooth];
      else next[arch][tooth] = marker;
    });
    onToothMarkersChange(next);
    setSelectedTeeth(new Set());
  }, [onToothMarkersChange, selectedTeeth, toothMarkers]);

  const hasAnyData = useMemo(() => {
    for (const arch of ['maxilla', 'mandible'] as const) {
      const steps = iprData[arch]?.steps || [];
      for (const step of steps) {
        if (Object.values(step.values).some(v => v && v > 0)) return true;
      }
    }
    return false;
  }, [iprData]);

  const hasMarkers = effectiveExtractions.maxilla.length + effectiveExtractions.mandible.length
    + Object.keys(toothMarkers?.maxilla ?? {}).length + Object.keys(toothMarkers?.mandible ?? {}).length > 0;
  if (!hasAnyData && !hasMarkers && !canEditMarkers) {
    return <p className="text-sm text-muted-foreground">No IPR data available</p>;
  }

  const renderMarkerToolbar = () => {
    if (!canEditMarkers) return null;
    return (
      <div className="flex flex-wrap items-center gap-2 rounded-md border border-border/60 bg-muted/30 px-2 py-1.5">
        <button
          type="button"
          onClick={() => { setToothSelectMode(m => { if (m) setSelectedTeeth(new Set()); return !m; }); }}
          className={`text-[11px] font-medium px-2 py-1 rounded transition-colors ${toothSelectMode ? 'bg-primary text-primary-foreground' : 'bg-card border border-border hover:bg-accent'}`}
        >
          {toothSelectMode ? `Cancel (${selectedTeeth.size})` : 'Mark Teeth'}
        </button>
        {toothSelectMode && (
          <>
            <span className="text-[10px] text-muted-foreground hidden sm:inline">
              Click teeth (Ctrl = multi, Shift = range), then pick a marker:
            </span>
            {MARKER_ORDER.map(m => {
              const s = MARKER_STYLES[m];
              return (
                <button
                  key={m}
                  type="button"
                  disabled={selectedTeeth.size === 0}
                  onClick={() => assignMarker(m)}
                  className={`inline-flex items-center gap-1 text-[10px] font-medium px-2 py-1 rounded transition-opacity ${s.bgClass} ${s.fgClass} disabled:opacity-40`}
                  title={`Assign ${s.label}`}
                >
                  <span className="w-2 h-2 rounded-sm bg-current opacity-90" />
                  {s.label}
                </button>
              );
            })}
            <button
              type="button"
              disabled={selectedTeeth.size === 0}
              onClick={() => assignMarker(null)}
              className="text-[10px] font-medium px-2 py-1 rounded border border-border hover:bg-accent disabled:opacity-40"
              title="Remove markers from selected teeth"
            >
              Clear
            </button>
          </>
        )}
      </div>
    );
  };

  const renderLegend = (size: 'sm' | 'md' = 'md') => {
    const dot = size === 'sm' ? 'w-2.5 h-2.5' : 'w-3 h-3';
    return (
      <div className="flex flex-wrap items-center gap-3 text-[10px] text-muted-foreground pt-1">
        <div className="flex items-center gap-1"><div className={`${dot} rounded-sm bg-ipr-low`} /><span>≤0.1mm</span></div>
        <div className="flex items-center gap-1"><div className={`${dot} rounded-sm bg-ipr-medium`} /><span>≤0.3mm</span></div>
        <div className="flex items-center gap-1"><div className={`${dot} rounded-sm bg-ipr-high`} /><span>&gt;0.3mm</span></div>
        {MARKER_ORDER.map(m => {
          const s = MARKER_STYLES[m];
          return (
            <div key={m} className="flex items-center gap-1">
              <span className={`inline-block ${dot} rounded-sm ${s.bgClass}`} />
              <span>{s.label.toLowerCase()}</span>
            </div>
          );
        })}
        <span className="text-muted-foreground/60">0.1→ = one surface</span>
        {editable && <span className="text-primary font-medium ml-2">Click contacts to select • Ctrl+click for multi • Shift+click for range</span>}
      </div>
    );
  };

  if (isMobile) {
    return (
      <div className="space-y-4">
        {renderMarkerToolbar()}
        <ArchMobile arch="maxilla" teeth={UPPER_TEETH} iprData={iprData} label="Upper Arch" editable={editable} selectedContacts={selectedContacts} onContactToggle={onContactToggle} extractedSet={upperExtracted} markers={effectiveMarkers.maxilla} toothSelectMode={toothSelectMode} selectedTeeth={selectedTeeth} onToothClick={(t, e) => handleToothClick('maxilla', t, e)} />
        <ArchMobile arch="mandible" teeth={LOWER_TEETH} iprData={iprData} label="Lower Arch" editable={editable} selectedContacts={selectedContacts} onContactToggle={onContactToggle} extractedSet={lowerExtracted} markers={effectiveMarkers.mandible} toothSelectMode={toothSelectMode} selectedTeeth={selectedTeeth} onToothClick={(t, e) => handleToothClick('mandible', t, e)} />
        {renderLegend('sm')}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {renderMarkerToolbar()}
      <ArchTable arch="maxilla" teeth={UPPER_TEETH} iprData={iprData} label="Upper Arch (Maxilla)" reverseStages editable={editable} selectedContacts={selectedContacts} onContactToggle={onContactToggle} extractedSet={upperExtracted} markers={effectiveMarkers.maxilla} toothSelectMode={toothSelectMode} selectedTeeth={selectedTeeth} onToothClick={(t, e) => handleToothClick('maxilla', t, e)} />
      <ArchTable arch="mandible" teeth={LOWER_TEETH} iprData={iprData} label="Lower Arch (Mandible)" editable={editable} selectedContacts={selectedContacts} onContactToggle={onContactToggle} extractedSet={lowerExtracted} markers={effectiveMarkers.mandible} toothSelectMode={toothSelectMode} selectedTeeth={selectedTeeth} onToothClick={(t, e) => handleToothClick('mandible', t, e)} />
      {renderLegend('md')}
    </div>
  );
};

export default IPRQuadrantDiagram;
