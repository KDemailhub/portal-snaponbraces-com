/**
 * CephLandmarkPanel — landmark checklist, calibration input and norm pack
 * selection. Presentation only; the parent owns state and autosave.
 */
import { GROUP_COLORS, GROUP_NAMES, LANDMARKS, type LandmarkGroup, type Points } from '@/lib/ceph/landmarks';
import { NORM_PACKS, packMeta } from '@/lib/ceph/norms';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Check, ChevronLeft, ChevronRight, Ruler, Trash2, X } from 'lucide-react';

const GROUPS: LandmarkGroup[] = ['calib', 'skeletal', 'dental', 'soft'];

interface Props {
  points: Points;
  activeKey: string | null;
  selectedKey?: string | null;
  onActivate: (key: string) => void;
  onClear: (key: string) => void;
  onPrev?: () => void;
  onNext?: () => void;
  onClearAll?: () => void;
  knownMm: number | null;
  onKnownMm: (mm: number | null) => void;
  mmPerPx: number | null;
  normPack: string;
  onNormPack: (key: string) => void;
}

export default function CephLandmarkPanel({
  points, activeKey, selectedKey = null, onActivate, onClear, onPrev, onNext, onClearAll,
  knownMm, onKnownMm, mmPerPx, normPack, onNormPack,
}: Props) {
  const placed = LANDMARKS.filter((l) => points[l.k]).length;
  const required = LANDMARKS.filter((l) => !l.opt);
  const requiredPlaced = required.filter((l) => points[l.k]).length;

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <p className="text-sm font-medium">Landmarks</p>
        <p className="text-xs text-muted-foreground">
          {placed} placed · {requiredPlaced}/{required.length} required
        </p>
        <div className="flex items-center gap-1">
          <Button type="button" variant="outline" size="icon" className="h-7 w-7" onClick={onPrev} disabled={!onPrev} aria-label="Previous landmark">
            <ChevronLeft className="w-3.5 h-3.5" />
          </Button>
          <Button type="button" variant="outline" size="icon" className="h-7 w-7" onClick={onNext} disabled={!onNext} aria-label="Next landmark">
            <ChevronRight className="w-3.5 h-3.5" />
          </Button>
          <Button
            type="button" variant="outline" size="sm" className="h-7 text-xs"
            onClick={() => selectedKey && onClear(selectedKey)}
            disabled={!selectedKey || !points[selectedKey]}
          >
            <X className="w-3.5 h-3.5 mr-1" /> Delete point
          </Button>
          <Button
            type="button" variant="ghost" size="sm" className="h-7 text-xs text-destructive ml-auto"
            onClick={onClearAll} disabled={!onClearAll || placed === 0}
          >
            <Trash2 className="w-3.5 h-3.5 mr-1" /> Clear all
          </Button>
        </div>
      </div>


      <div className="space-y-3 max-h-[46vh] overflow-y-auto pr-1">
        {GROUPS.map((g) => (
          <div key={g} className="space-y-1">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              {GROUP_NAMES[g]}
            </p>
            {LANDMARKS.filter((l) => l.g === g).map((lm) => {
              const on = !!points[lm.k];
              const active = activeKey === lm.k;
              return (
                <div
                  key={lm.k}
                  className={`flex items-center gap-2 rounded px-2 py-1 text-sm cursor-pointer ${active ? 'bg-primary/10 ring-1 ring-primary/40' : 'hover:bg-muted/60'}`}
                  onClick={() => onActivate(lm.k)}
                  title={lm.d}
                >
                  <span className="w-2 h-2 rounded-full shrink-0" style={{ background: GROUP_COLORS[g], opacity: on ? 1 : 0.3 }} />
                  <span className="font-mono text-xs w-12 shrink-0">{lm.k}</span>
                  <span className="truncate text-xs text-muted-foreground flex-1">{lm.n}{lm.opt ? ' · optional' : ''}</span>
                  {on ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                      <button
                        type="button"
                        aria-label={`Clear ${lm.k}`}
                        className="text-muted-foreground hover:text-destructive shrink-0"
                        onClick={(e) => { e.stopPropagation(); onClear(lm.k); }}
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </>
                  ) : null}
                </div>
              );
            })}
          </div>
        ))}
      </div>

      <div className="space-y-2 border-t pt-3">
        <Label className="text-xs flex items-center gap-1"><Ruler className="w-3.5 h-3.5" /> Calibration</Label>
        <div className="flex items-center gap-2">
          <Input
            type="number" min={1} step="0.1" placeholder="Known distance (mm)"
            value={knownMm ?? ''} className="h-8"
            onChange={(e) => onKnownMm(e.target.value === '' ? null : Number(e.target.value))}
          />
          <Button type="button" variant="outline" size="sm" className="h-8 shrink-0" onClick={() => onActivate('Cal1')}>
            Place
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">
          {mmPerPx
            ? `Calibrated: ${mmPerPx.toFixed(4)} mm per pixel.`
            : 'Place Cal1 and Cal2 across a known distance and type its length to unlock millimetre parameters.'}
        </p>
      </div>

      <div className="space-y-2 border-t pt-3">
        <Label className="text-xs">Norm pack</Label>
        <Select value={normPack} onValueChange={onNormPack}>
          <SelectTrigger className="h-8"><SelectValue /></SelectTrigger>
          <SelectContent>
            {Object.entries(NORM_PACKS).map(([k, p]) => (
              <SelectItem key={k} value={k}>{p.label}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <p className="text-xs text-muted-foreground">{packMeta(normPack).note}</p>
      </div>
    </div>
  );
}
