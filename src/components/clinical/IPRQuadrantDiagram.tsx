import React, { useMemo, useCallback, useRef } from 'react';
import { IPRData } from '@/lib/csv-parser';
import { useIsMobile } from '@/hooks/use-mobile';

interface IPRQuadrantDiagramProps {
  iprData: IPRData;
  editable?: boolean;
  selectedContacts?: Set<string>;
  onContactToggle?: (contactKey: string, event: React.MouseEvent) => void;
  /** FDI tooth numbers detected as extracted — IPR adjacent to these is hidden. */
  extractions?: { maxilla: string[]; mandible: string[] };
}

const UPPER_TEETH = ['18','17','16','15','14','13','12','11','21','22','23','24','25','26','27','28'];
const LOWER_TEETH = ['48','47','46','45','44','43','42','41','31','32','33','34','35','36','37','38'];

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

// Get all contacts with values > 0 from the "Total" step (index 0 for combined CSVs)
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

// === Desktop Table View ===
const ArchTable: React.FC<{
  arch: 'maxilla' | 'mandible'; teeth: string[]; iprData: IPRData; label: string; reverseStages?: boolean;
  editable?: boolean; selectedContacts?: Set<string>; onContactToggle?: (key: string, e: React.MouseEvent) => void;
  extractedSet?: Set<string>;
}> = ({ arch, teeth, iprData, label, reverseStages, editable, selectedContacts, onContactToggle, extractedSet }) => {
  const steps = iprData[arch]?.steps || [];

  const contacts = useMemo(() => {
    const pairs: { left: string; right: string }[] = [];
    for (let i = 0; i < teeth.length - 1; i++) {
      const left = teeth[i];
      const right = teeth[i + 1];
      // Mark pairs touching an extracted tooth so they render as a gap, not a value.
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
                  <th className={`text-center px-0 font-semibold ${i === 8 ? 'border-l-2 border-primary/30' : ''}`} title={extractedSet?.has(t) ? `Tooth ${t} — missing / extracted` : undefined}>
                    {extractedSet?.has(t) ? (
                      <span className="inline-flex flex-col items-center leading-none">
                        <span className="text-[9px] text-muted-foreground/60 line-through">{t}</span>
                        <span className="inline-flex items-center justify-center min-w-[16px] h-[14px] mt-0.5 rounded-sm bg-foreground text-background text-[10px] font-bold">✕</span>
                      </span>
                    ) : (
                      <span className="text-foreground">{t}</span>
                    )}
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
                          <span className="inline-flex items-center justify-center min-w-[16px] h-[12px] rounded-sm bg-foreground text-background text-[8px] font-bold" title="Missing / extracted tooth — no IPR">✕</span>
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
}> = ({ arch, teeth, iprData, label, editable, selectedContacts, onContactToggle, extractedSet }) => {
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

  const extractedList = useMemo(
    () => teeth.filter(t => extractedSet?.has(t)),
    [teeth, extractedSet],
  );

  return (
    <div className="space-y-2">
      <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">{label}</div>
      {extractedList.length > 0 && (
        <div className="flex flex-wrap items-center gap-1 text-[10px] text-muted-foreground">
          <span>Missing:</span>
          {extractedList.map(t => (
            <span key={t} className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-foreground text-background font-mono text-[10px]">
              {t}<span className="font-bold">✕</span>
            </span>
          ))}
        </div>
      )}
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

const IPRQuadrantDiagram: React.FC<IPRQuadrantDiagramProps> = ({ iprData, editable, selectedContacts, onContactToggle, extractions }) => {
  const isMobile = useIsMobile();
  // Fall back to extractions embedded in iprData (PlanEditor stores them on data_json
  // via withExtractions) so every caller — ReportView, JourneyView, PatientDetail —
  // gets the black-box treatment without having to thread the prop explicitly.
  const effectiveExtractions = extractions ?? (iprData as any)?.extractions;
  const upperExtracted = useMemo(() => new Set<string>(effectiveExtractions?.maxilla ?? []), [effectiveExtractions]);
  const lowerExtracted = useMemo(() => new Set<string>(effectiveExtractions?.mandible ?? []), [effectiveExtractions]);

  const hasAnyData = useMemo(() => {
    for (const arch of ['maxilla', 'mandible'] as const) {
      const steps = iprData[arch]?.steps || [];
      for (const step of steps) {
        if (Object.values(step.values).some(v => v && v > 0)) return true;
      }
    }
    return false;
  }, [iprData]);

  const hasExtractions = (extractions?.maxilla?.length ?? 0) + (extractions?.mandible?.length ?? 0) > 0;
  if (!hasAnyData && !hasExtractions) {
    return <p className="text-sm text-muted-foreground">No IPR data available</p>;
  }

  if (isMobile) {
    return (
      <div className="space-y-4">
        <ArchMobile arch="maxilla" teeth={UPPER_TEETH} iprData={iprData} label="Upper Arch" editable={editable} selectedContacts={selectedContacts} onContactToggle={onContactToggle} extractedSet={upperExtracted} />
        <ArchMobile arch="mandible" teeth={LOWER_TEETH} iprData={iprData} label="Lower Arch" editable={editable} selectedContacts={selectedContacts} onContactToggle={onContactToggle} extractedSet={lowerExtracted} />
        <div className="flex items-center gap-3 text-[10px] text-muted-foreground pt-1">
          <div className="flex items-center gap-1"><div className="w-2.5 h-2.5 rounded-full bg-ipr-low" /><span>≤0.1</span></div>
          <div className="flex items-center gap-1"><div className="w-2.5 h-2.5 rounded-full bg-ipr-medium" /><span>≤0.3</span></div>
          <div className="flex items-center gap-1"><div className="w-2.5 h-2.5 rounded-full bg-ipr-high" /><span>&gt;0.3</span></div>
          <div className="flex items-center gap-1"><span className="inline-flex items-center justify-center w-3 h-3 rounded-sm bg-foreground text-background text-[8px] font-bold">✕</span><span>missing/extracted</span></div>
          {editable && <span className="text-primary font-medium ml-2">Click contacts to select • Ctrl+click for multi • Shift+click for range</span>}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <ArchTable arch="maxilla" teeth={UPPER_TEETH} iprData={iprData} label="Upper Arch (Maxilla)" reverseStages editable={editable} selectedContacts={selectedContacts} onContactToggle={onContactToggle} extractedSet={upperExtracted} />
      <ArchTable arch="mandible" teeth={LOWER_TEETH} iprData={iprData} label="Lower Arch (Mandible)" editable={editable} selectedContacts={selectedContacts} onContactToggle={onContactToggle} extractedSet={lowerExtracted} />
      <div className="flex flex-wrap items-center gap-3 text-[10px] text-muted-foreground pt-1">
        <div className="flex items-center gap-1"><div className="w-2.5 h-2.5 rounded-sm bg-ipr-low" /><span>≤0.1mm</span></div>
        <div className="flex items-center gap-1"><div className="w-2.5 h-2.5 rounded-sm bg-ipr-medium" /><span>≤0.3mm</span></div>
        <div className="flex items-center gap-1"><div className="w-2.5 h-2.5 rounded-sm bg-ipr-high" /><span>&gt;0.3mm</span></div>
        <div className="flex items-center gap-1"><span className="inline-flex items-center justify-center w-3.5 h-3.5 rounded-sm bg-foreground text-background text-[9px] font-bold">✕</span><span>missing/extracted</span></div>
        <span className="text-muted-foreground/60">0.1→ = one surface</span>
        {editable && <span className="text-primary font-medium ml-2">Click contacts to select • Ctrl+click for multi • Shift+click for range</span>}
      </div>
    </div>
  );
};

export default IPRQuadrantDiagram;
