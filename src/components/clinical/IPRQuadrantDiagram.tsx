import React, { useMemo } from 'react';
import { IPRData } from '@/lib/csv-parser';
import { useIsMobile } from '@/hooks/use-mobile';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';

import IPRContactEditor, { ContactEdit } from './IPRContactEditor';
import { blankManualIPR, contactSurfaces, markingList } from '@/lib/manual-ipr';

export type ToothAnnotationType = 'extraction' | 'complex' | 'button' | 'attachment';
export type ToothAnnotations = Partial<Record<string, ToothAnnotationType | ToothAnnotationType[]>>; // key = `${arch}:${tooth}`

export const TOOTH_ANNOTATION_META: Record<ToothAnnotationType, { label: string; cell: string; swatch: string }> = {
  extraction: { label: 'Missing / Extraction', cell: 'bg-black/60 text-white', swatch: 'bg-black' },
  complex:    { label: 'Complex Movement',     cell: 'bg-primary text-foreground', swatch: 'bg-primary' },
  button:     { label: 'Button',               cell: 'bg-info text-foreground',    swatch: 'bg-info' },
  attachment: { label: 'Attachment',           cell: 'bg-muted text-foreground',    swatch: 'bg-muted' },
};

interface IPRQuadrantDiagramProps {
  iprData: IPRData;
  editable?: boolean;
  onContactEdit?: ContactEdit;
  selectedContacts?: Set<string>;
  onContactToggle?: (contactKey: string, event: React.MouseEvent) => void;
  /** FDI tooth numbers detected as extracted — IPR adjacent to these is hidden. */
  extractions?: { maxilla: string[]; mandible: string[] };
  /** Per-tooth visual annotations keyed `${arch}:${tooth}`. */
  toothAnnotations?: ToothAnnotations;
  /** Called when user picks (or clears) an annotation in editable mode. */
  onToothAnnotate?: (arch: 'maxilla' | 'mandible', tooth: string, type: ToothAnnotationType | null) => void;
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

  return { combined: Math.round((valA + valB) * 10000) / 10000, valA, valB };
}

function formatValue(contact: ContactValue): string {
  if (contact.combined <= 0) return '';
  if (contact.valA > 0 && contact.valB > 0) return String(Number(contact.combined.toFixed(4)));
  if (contact.valA > 0) return `${Number(contact.valA.toFixed(4))}→`;
  if (contact.valB > 0) return `←${Number(contact.valB.toFixed(4))}`;
  return String(Number(contact.combined.toFixed(4)));
}

// Get all contacts with values > 0 from the "Total" step (index 0 for combined CSVs)
export function getAllContactKeys(iprData: IPRData): string[] {
  const keys: string[] = [];
  for (const arch of ['maxilla', 'mandible'] as const) {
    const teeth = arch === 'maxilla' ? UPPER_TEETH : LOWER_TEETH;
    const steps = iprData[arch]?.steps?.length ? iprData[arch].steps : blankManualIPR()[arch].steps;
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
  editable?: boolean;
  onContactEdit?: ContactEdit; selectedContacts?: Set<string>; onContactToggle?: (key: string, e: React.MouseEvent) => void;
  extractedSet?: Set<string>;
  toothAnnotations?: ToothAnnotations;
  onToothAnnotate?: (arch: 'maxilla' | 'mandible', tooth: string, type: ToothAnnotationType | null) => void;
}> = ({ arch, teeth, iprData, label, reverseStages, editable, selectedContacts, onContactToggle, extractedSet, toothAnnotations, onToothAnnotate, onContactEdit }) => {
  const steps = iprData[arch]?.steps?.length ? iprData[arch].steps : blankManualIPR()[arch].steps;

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
    const result: { label: string; stageIndex: number; values: ContactValue[] }[] = [];
    steps.forEach((step, stepIdx) => {
      const vals = contacts.map((c: any) => c.isGap ? { combined: 0, valA: 0, valB: 0 } : getContact(iprData, arch, stepIdx, c.left, c.right, teeth));
      result.push({ label: step.step, stageIndex: stepIdx, values: vals });
    });
    if (reverseStages) result.reverse();
    return result;
  }, [steps, contacts, iprData, arch, teeth, reverseStages]);

  const midlineContactIdx = 7;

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
                  <th className={`text-center px-0 font-semibold ${i === 8 ? 'border-l-2 border-primary/30' : ''}`}>
                    <ToothHeaderCell
                      arch={arch}
                      tooth={t}
                      isExtractedCsv={!!extractedSet?.has(t)}
                      annotation={toothAnnotations?.[`${arch}:${t}`]}
                      editable={editable}
                      onAnnotate={onToothAnnotate}
                    />
                  </th>
                  {i < teeth.length - 1 && <th className={`${i === midlineContactIdx ? 'border-l-2 border-r-2 border-primary/20' : ''}`} />}
                </React.Fragment>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr className="border-t border-border/20">
                <td className="sticky left-0 bg-card z-10 py-1 px-1.5 text-muted-foreground/60 italic text-[9px]">no IPR</td>
                {teeth.map((t, i) => (
                  <React.Fragment key={t}>
                    <td className={`${i === 8 ? 'border-l-2 border-primary/30' : ''}`} />
                    {i < teeth.length - 1 && <td className={`${i === midlineContactIdx ? 'border-l-2 border-r-2 border-primary/20' : ''}`} />}
                  </React.Fragment>
                ))}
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
                          <span className="text-destructive/60 text-[9px]" title="Extraction gap">×</span>
                        ) : onContactEdit ? (
                          <IPRContactEditor label={`${contacts[i].left}-${contacts[i].right} ${row.label}`} surfaceA={contactSurfaces(arch, contacts[i].left, contacts[i].right)[0]} surfaceB={contactSurfaces(arch, contacts[i].left, contacts[i].right)[1]} a={row.values[i].valA} b={row.values[i].valB} onSave={(a, b) => onContactEdit(arch, row.stageIndex, contacts[i].left, contacts[i].right, a, b)} />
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

// === Per-tooth header cell with annotation overlay + picker ===
const ToothHeaderCell: React.FC<{
  arch: 'maxilla' | 'mandible';
  tooth: string;
  isExtractedCsv: boolean;
  annotation?: ToothAnnotationType | ToothAnnotationType[];
  editable?: boolean;
  onAnnotate?: (arch: 'maxilla' | 'mandible', tooth: string, type: ToothAnnotationType | null) => void;
}> = ({ arch, tooth, isExtractedCsv, annotation, editable, onAnnotate }) => {
  const isMobile = useIsMobile();
  const markings = markingList(annotation);
  const meta = markings[0] ? TOOTH_ANNOTATION_META[markings[0]] : null;
  const baseTextClass = isExtractedCsv && markings.length === 0
    ? 'text-destructive line-through decoration-destructive/60'
    : 'text-foreground';
  const cellOverlay = meta ? meta.cell : '';

  const inner = (
    <button type="button" aria-label={`Tooth ${tooth}`}
      className={`inline-flex items-center justify-center min-w-[32px] min-h-[32px] sm:min-w-[20px] sm:min-h-[16px] px-1 rounded-sm transition-colors touch-manipulation ${baseTextClass} ${cellOverlay} ${editable ? 'cursor-pointer hover:ring-1 hover:ring-primary/40 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary' : ''}`}
      title={meta ? `${tooth} — ${markings.map(m => TOOTH_ANNOTATION_META[m].label).join(', ')}` : (isExtractedCsv ? `Tooth ${tooth} — extracted` : tooth)}
    >
      {tooth}
      <span className="inline-flex gap-0.5 ml-0.5">{markings.map(m => <span key={m} aria-label={TOOTH_ANNOTATION_META[m].label} className={`w-1.5 h-1.5 rounded-sm border border-border ${TOOTH_ANNOTATION_META[m].swatch}`} />)}</span>
    </button>
  );

  if (!editable || !onAnnotate) return inner;

  return (
    <Popover>
      <PopoverTrigger asChild>{inner}</PopoverTrigger>
      <PopoverContent
        className="w-56 max-w-[calc(100vw-2rem)] p-1.5"
        align="center"
        side="bottom"
        collisionPadding={8}
      >
        <div className="text-[10px] text-muted-foreground px-1 pb-1 font-medium">Tooth {tooth}</div>
        <div className="flex flex-col gap-0.5">
          {(Object.keys(TOOTH_ANNOTATION_META) as ToothAnnotationType[]).map(key => {
            const m = TOOTH_ANNOTATION_META[key];
            const active = markings.includes(key);
            return (
              <button
                key={key}
                aria-label={m.label}
                aria-pressed={active}
                onClick={() => onAnnotate(arch, tooth, key)}
                className={`flex items-center gap-2 px-2 rounded text-left hover:bg-accent touch-manipulation ${isMobile ? 'py-2.5 text-[13px]' : 'py-1 text-[11px]'} ${active ? 'bg-accent' : ''}`}
              >
                <span className={`w-3 h-3 rounded-sm ${m.swatch}`} />
                <span className="flex-1">{m.label}</span>
                {active && <span className="text-[9px] text-muted-foreground">✓</span>}
              </button>
            );
          })}
          {markings.length > 0 && (
            <button
              onClick={() => onAnnotate(arch, tooth, null)}
              className={`px-2 mt-1 border-t text-muted-foreground hover:text-destructive text-left touch-manipulation ${isMobile ? 'py-2 text-[12px]' : 'py-1 text-[10px]'}`}
            >
              Clear all markings
            </button>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
};

// === Mobile Vertical Card View ===
const ArchMobile: React.FC<{
  arch: 'maxilla' | 'mandible'; teeth: string[]; iprData: IPRData; label: string;
  editable?: boolean;
  onContactEdit?: ContactEdit; selectedContacts?: Set<string>; onContactToggle?: (key: string, e: React.MouseEvent) => void;
  extractedSet?: Set<string>;
  toothAnnotations?: ToothAnnotations;
  onToothAnnotate?: (arch: 'maxilla' | 'mandible', tooth: string, type: ToothAnnotationType | null) => void;
}> = ({ arch, teeth, iprData, label, editable, selectedContacts, onContactToggle, extractedSet, toothAnnotations, onToothAnnotate, onContactEdit }) => {
  const steps = iprData[arch]?.steps?.length ? iprData[arch].steps : blankManualIPR()[arch].steps;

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
    const result: { label: string; stageIndex: number; contacts: { pair: string; contactKey: string; left: string; right: string; value: ContactValue }[] }[] = [];
    steps.forEach((step, stepIdx) => {
      const activeContacts: { pair: string; contactKey: string; left: string; right: string; value: ContactValue }[] = [];
      contacts.forEach(c => {
        const val = getContact(iprData, arch, stepIdx, c.left, c.right, teeth);
        if (val.combined > 0 || onContactEdit) activeContacts.push({ left: c.left, right: c.right, pair: `${c.left}|${c.right}`, contactKey: `${arch}:${c.left}-${c.right}`, value: val });
      });
      result.push({ label: step.step, stageIndex: stepIdx, contacts: activeContacts });
    });
    return result;
  }, [steps, contacts, iprData, arch, teeth, onContactEdit]);

  return (
    <div className="space-y-2">
      <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">{label}</div>
      {/* Tooth-number strip — always shown so annotations (extraction / button / etc.) stay reachable on mobile, even when an arch has no IPR. */}
      <div className="rounded-lg border border-border/50 bg-card/40 px-2 py-1.5">
        <div className="grid grid-cols-8 gap-1">
          {teeth.map(t => (
            <div key={t} className="flex items-center justify-center">
              <ToothHeaderCell
                arch={arch}
                tooth={t}
                isExtractedCsv={!!extractedSet?.has(t)}
                annotation={toothAnnotations?.[`${arch}:${t}`]}
                editable={editable}
                onAnnotate={onToothAnnotate}
              />
            </div>
          ))}
        </div>
      </div>
      {rows.length === 0 && (
        <div className="text-[11px] text-muted-foreground/70 italic px-2">no IPR for this arch</div>
      )}
      {rows.map((row, rowIdx) => (
        <div key={rowIdx} className="rounded-lg border border-border/50 overflow-hidden">
          <div className="bg-muted/30 px-3 py-1.5 text-[11px] font-medium text-muted-foreground">{row.label}</div>
          <div className="divide-y divide-border/30">
            {row.contacts.length === 0 && (
              <div className="px-3 py-2 text-[11px] text-muted-foreground/70 italic">No IPR values</div>
            )}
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
                  <>{onContactEdit && <IPRContactEditor label={`${c.left}-${c.right} ${row.label}`} surfaceA={contactSurfaces(arch, c.left, c.right)[0]} surfaceB={contactSurfaces(arch, c.left, c.right)[1]} a={c.value.valA} b={c.value.valB} onSave={(a, b) => onContactEdit(arch, row.stageIndex, c.left, c.right, a, b)} />}</><span className="text-sm font-medium">{formatValue(c.value)}<span className="text-muted-foreground text-xs">mm</span></span>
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

const IPRQuadrantDiagramImpl: React.FC<IPRQuadrantDiagramProps> = ({
  iprData, editable, selectedContacts, onContactToggle, extractions, toothAnnotations, onToothAnnotate, onContactEdit,
}) => {
  const isMobile = useIsMobile();
  const upperExtracted = useMemo(() => new Set<string>(extractions?.maxilla ?? []), [extractions]);
  const lowerExtracted = useMemo(() => new Set<string>(extractions?.mandible ?? []), [extractions]);

  if (isMobile) {
    return (
      <div className="space-y-4">
        <ArchMobile arch="maxilla" teeth={UPPER_TEETH} iprData={iprData} label="Upper Arch" editable={editable} selectedContacts={selectedContacts} onContactToggle={onContactToggle} extractedSet={upperExtracted} toothAnnotations={toothAnnotations} onToothAnnotate={onToothAnnotate} onContactEdit={onContactEdit} />
        <ArchMobile arch="mandible" teeth={LOWER_TEETH} iprData={iprData} label="Lower Arch" editable={editable} selectedContacts={selectedContacts} onContactToggle={onContactToggle} extractedSet={lowerExtracted} toothAnnotations={toothAnnotations} onToothAnnotate={onToothAnnotate} onContactEdit={onContactEdit} />
        <div className="flex items-center gap-3 text-[10px] text-muted-foreground pt-1">
          <div className="flex items-center gap-1"><div className="w-2.5 h-2.5 rounded-full bg-ipr-low" /><span>≤0.1</span></div>
          <div className="flex items-center gap-1"><div className="w-2.5 h-2.5 rounded-full bg-ipr-medium" /><span>≤0.3</span></div>
          <div className="flex items-center gap-1"><div className="w-2.5 h-2.5 rounded-full bg-ipr-high" /><span>&gt;0.3</span></div>
          {editable && onContactToggle && <span className="text-primary font-medium ml-2">Click contacts to select • Ctrl+click for multi • Shift+click for range</span>}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <ArchTable arch="maxilla" teeth={UPPER_TEETH} iprData={iprData} label="Upper Arch (Maxilla)" reverseStages editable={editable} selectedContacts={selectedContacts} onContactToggle={onContactToggle} extractedSet={upperExtracted} toothAnnotations={toothAnnotations} onToothAnnotate={onToothAnnotate} onContactEdit={onContactEdit} />
      <ArchTable arch="mandible" teeth={LOWER_TEETH} iprData={iprData} label="Lower Arch (Mandible)" editable={editable} selectedContacts={selectedContacts} onContactToggle={onContactToggle} extractedSet={lowerExtracted} toothAnnotations={toothAnnotations} onToothAnnotate={onToothAnnotate} onContactEdit={onContactEdit} />
      <div className="flex flex-wrap items-center gap-3 text-[10px] text-muted-foreground pt-1">
        <div className="flex items-center gap-1"><div className="w-2.5 h-2.5 rounded-sm bg-ipr-low" /><span>≤0.1mm</span></div>
        <div className="flex items-center gap-1"><div className="w-2.5 h-2.5 rounded-sm bg-ipr-medium" /><span>≤0.3mm</span></div>
        <div className="flex items-center gap-1"><div className="w-2.5 h-2.5 rounded-sm bg-ipr-high" /><span>&gt;0.3mm</span></div>
        <span className="text-muted-foreground/60">0.1→ = one surface</span>
        <span className="mx-1 text-muted-foreground/40">|</span>
        {(Object.keys(TOOTH_ANNOTATION_META) as ToothAnnotationType[]).map(k => (
          <div key={k} className="flex items-center gap-1">
            <div className={`w-2.5 h-2.5 rounded-sm ${TOOTH_ANNOTATION_META[k].swatch}`} />
            <span>{TOOTH_ANNOTATION_META[k].label}</span>
          </div>
        ))}
        {editable && onContactToggle && <span className="text-primary font-medium ml-2">Click contacts to select • Ctrl+click for multi • Shift+click for range</span>}
      </div>
    </div>
  );
};

export default IPRQuadrantDiagramImpl;
