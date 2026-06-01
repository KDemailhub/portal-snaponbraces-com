/**
 * ToothMarkerEditor — compact editor for per-tooth markers shown above the
 * IPR strip in the Plan editor. Markers map to legend colours rendered by
 * IPRQuadrantDiagram (extraction = black, button = blue, complex = magenta,
 * attachment = grey). One tooth can carry multiple markers.
 *
 * UX: pick the marker chip first, then click any tooth number to toggle that
 * marker on/off. A "Clear" chip removes all markers on a clicked tooth.
 */
import React, { useState } from 'react';
import { ToothMarker, ToothMarkerMap, MARKER_COLOR, MARKER_LABEL } from '@/components/clinical/IPRQuadrantDiagram';

const UPPER = ['18','17','16','15','14','13','12','11','21','22','23','24','25','26','27','28'];
const LOWER = ['48','47','46','45','44','43','42','41','31','32','33','34','35','36','37','38'];

interface Props {
  value: ToothMarkerMap;
  onChange: (next: ToothMarkerMap) => void;
  /** Auto-derived extractions from the CSV — shown as locked black pills. */
  autoExtractions?: { maxilla: string[]; mandible: string[] };
}

const ToothMarkerEditor: React.FC<Props> = ({ value, onChange, autoExtractions }) => {
  const [activeMarker, setActiveMarker] = useState<ToothMarker | 'clear'>('button');

  const autoSet = new Set<string>([...(autoExtractions?.maxilla || []), ...(autoExtractions?.mandible || [])]);

  const toggle = (tooth: string) => {
    const current = new Set(value[tooth] || []);
    if (activeMarker === 'clear') {
      const { [tooth]: _, ...rest } = value;
      onChange(rest);
      return;
    }
    if (current.has(activeMarker)) current.delete(activeMarker);
    else current.add(activeMarker);
    const next = { ...value };
    if (current.size === 0) delete next[tooth];
    else next[tooth] = Array.from(current);
    onChange(next);
  };

  const renderTooth = (t: string) => {
    const markers = new Set<ToothMarker>(value[t] || []);
    if (autoSet.has(t)) markers.add('extraction');
    const list = Array.from(markers);
    const bg = list.length === 0
      ? 'transparent'
      : (list.length === 1
          ? MARKER_COLOR[list[0]]
          : `linear-gradient(180deg, ${list.map((m, i) => `${MARKER_COLOR[m]} ${i * 100 / list.length}%, ${MARKER_COLOR[m]} ${(i + 1) * 100 / list.length}%`).join(',')})`);
    return (
      <button
        key={t}
        type="button"
        onClick={() => toggle(t)}
        title={list.map(m => MARKER_LABEL[m]).join(' • ') || `Tooth ${t}`}
        className={`text-[10px] font-semibold rounded-sm px-1.5 py-1 min-w-[24px] border border-border/40 hover:border-primary transition ${list.length ? 'text-white' : 'text-foreground bg-card'}`}
        style={list.length ? { background: bg } : undefined}
      >
        {t}
      </button>
    );
  };

  return (
    <div className="space-y-2 p-3 rounded-md border border-border/40 bg-muted/20">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-[10px] font-medium text-muted-foreground mr-1">Marker:</span>
        {(['extraction','button','complex','attachment'] as ToothMarker[]).map(m => (
          <button
            key={m}
            type="button"
            onClick={() => setActiveMarker(m)}
            className={`text-[10px] rounded-sm px-2 py-1 border ${activeMarker === m ? 'border-primary ring-1 ring-primary' : 'border-border/40'}`}
            style={{ background: MARKER_COLOR[m], color: 'white' }}
          >
            {MARKER_LABEL[m]}
          </button>
        ))}
        <button
          type="button"
          onClick={() => setActiveMarker('clear')}
          className={`text-[10px] rounded-sm px-2 py-1 border ${activeMarker === 'clear' ? 'border-primary ring-1 ring-primary' : 'border-border/40'} bg-card text-foreground`}
        >
          Clear
        </button>
        <span className="text-[10px] text-muted-foreground ml-auto">Click a tooth to toggle</span>
      </div>
      <div className="space-y-1">
        <div className="flex flex-wrap gap-1 justify-center">{UPPER.map(renderTooth)}</div>
        <div className="flex flex-wrap gap-1 justify-center">{LOWER.map(renderTooth)}</div>
      </div>
    </div>
  );
};

export default ToothMarkerEditor;