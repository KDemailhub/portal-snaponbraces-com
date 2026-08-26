/**
 * CephVtoPanel — the VTO control surface: segments, their movements, the soft
 * tissue silhouette, the response ratios and the guardrails.
 *
 * All arithmetic lives in @/lib/ceph/vto and @/lib/ceph/forward; this component
 * only edits state and shows results.
 */
import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';
import { Separator } from '@/components/ui/separator';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion';
import { AlertTriangle, Lock, LockOpen, Pencil, PlusCircle, RotateCcw, Trash2, Wand2 } from 'lucide-react';
import { toast } from 'sonner';
import {
  DEFAULT_RATIOS, REGION_TYPES, computeAutorotation, movementSummary, regionMoved,
  vtoGuardrails, type Region, type RegionRole, type VtoState,
} from '@/lib/ceph/vto';
import type { Points } from '@/lib/ceph/landmarks';
import type { SoftNode } from '@/lib/ceph/vto';

interface Props {
  points: Points;
  mmPerPx: number | null;
  vto: VtoState;
  onChange: (next: VtoState) => void;
  simOutline: SoftNode[];
  drawing: 'region' | 'soft' | null;
  onDraw: (what: 'region' | 'soft' | null, role?: RegionRole) => void;
  selectedUid: number | null;
  onSelectUid: (uid: number | null) => void;
  draftCount: number;
  onFinishDraft: () => void;
  onCancelDraft: () => void;
  /** ratios are read-only until an administrator unlocks them (Alt+Shift+I) */
  calibrationUnlocked: boolean;

}

const FIELDS: { f: 'dx' | 'dy' | 'rot'; label: string; unit: string; min: number; max: number; step: number; help: string }[] = [
  { f: 'dx', label: 'Anteroposterior', unit: 'mm', min: -15, max: 15, step: 0.1, help: 'positive = advance, negative = setback' },
  { f: 'dy', label: 'Vertical', unit: 'mm', min: -12, max: 12, step: 0.1, help: 'negative = impaction, positive = inferior' },
  { f: 'rot', label: 'Rotation', unit: '°', min: -20, max: 20, step: 0.1, help: 'positive = clockwise on screen' },
];

export default function CephVtoPanel({
  points, mmPerPx, vto, onChange, simOutline, drawing, onDraw,
  selectedUid, onSelectUid, draftCount, onFinishDraft, onCancelDraft, calibrationUnlocked,
}: Props) {
  const [newRole, setNewRole] = useState<RegionRole>('maxilla');
  const [renaming, setRenaming] = useState<number | null>(null);

  const warnings = useMemo(() => vtoGuardrails(points, vto, simOutline), [points, vto, simOutline]);
  const selected = vto.regions.find((r) => r.uid === selectedUid) || null;

  const patch = (uid: number, p: Partial<Region>) =>
    onChange({ ...vto, regions: vto.regions.map((r) => (r.uid === uid ? { ...r, ...p } : r)) });

  const remove = (uid: number) => {
    onChange({ ...vto, regions: vto.regions.filter((r) => r.uid !== uid) });
    if (selectedUid === uid) onSelectUid(null);
  };

  const resetAll = () =>
    onChange({ ...vto, regions: vto.regions.map((r) => ({ ...r, dx: 0, dy: 0, rot: 0 })) });

  const autorotate = () => {
    const res = computeAutorotation(points, mmPerPx, vto);
    if (!res.ok || !res.regions) { toast.error(res.message); return; }
    onChange({ ...vto, regions: res.regions });
    toast.success(res.message);
  };

  return (
    <div className="space-y-4">
      {/* ---------- drawing ---------- */}
      <div className="space-y-2">
        <Label className="text-xs uppercase tracking-wide text-muted-foreground">Segments</Label>
        {drawing ? (
          <div className="rounded-md border border-primary/40 bg-primary/5 p-3 space-y-2">
            <p className="text-sm">
              {drawing === 'region'
                ? 'Click around the outline of the bone segment on the film.'
                : 'Click along the soft-tissue profile, forehead down to throat.'}
              {' '}<span className="font-medium">{draftCount} point(s)</span>
            </p>
            <div className="flex gap-2">
              <Button size="sm" onClick={onFinishDraft} disabled={draftCount < (drawing === 'region' ? 3 : 2)}>
                Finish
              </Button>
              <Button size="sm" variant="outline" onClick={onCancelDraft}>Cancel</Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <Select value={newRole} onValueChange={(v) => setNewRole(v as RegionRole)}>
              <SelectTrigger className="h-8 w-[210px]"><SelectValue /></SelectTrigger>
              <SelectContent>
                {REGION_TYPES.map((t) => <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>)}
              </SelectContent>
            </Select>
            <Button size="sm" variant="outline" onClick={() => onDraw('region', newRole)}>
              <PlusCircle className="w-3.5 h-3.5 mr-1" /> Draw segment
            </Button>
            <Button size="sm" variant="outline" onClick={() => onDraw('soft')}>
              <Pencil className="w-3.5 h-3.5 mr-1" /> {vto.soft.length ? 'Retrace profile' : 'Trace soft profile'}
            </Button>
            {vto.soft.length > 0 && (
              <Badge variant="secondary">{vto.soft.length} profile nodes</Badge>
            )}
          </div>
        )}
      </div>

      {!vto.regions.length && !drawing && (
        <p className="text-sm text-muted-foreground">
          No segments yet. Draw the maxilla, mandible, chin or a dental segment, then move it in millimetres — the
          soft tissue follows by the published response ratios.
        </p>
      )}

      {/* ---------- region list ---------- */}
      <div className="space-y-2">
        {vto.regions.map((r) => (
          <div
            key={r.uid}
            className={`rounded-md border p-2 space-y-2 ${selectedUid === r.uid ? 'border-primary' : 'border-border'}`}
          >
            <div className="flex items-center gap-2">
              {renaming === r.uid ? (
                <Input
                  autoFocus defaultValue={r.name} className="h-7 text-sm"
                  onBlur={(e) => { patch(r.uid, { name: e.target.value.trim() || r.name }); setRenaming(null); }}
                  onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
                />
              ) : (
                <button type="button" className="text-sm font-medium text-left flex-1 truncate" onClick={() => onSelectUid(r.uid)}>
                  {r.name}
                </button>
              )}
              <Button size="icon" variant="ghost" className="h-6 w-6" onClick={() => setRenaming(r.uid)} aria-label="Rename segment">
                <Pencil className="w-3 h-3" />
              </Button>
              <Button
                size="icon" variant="ghost" className="h-6 w-6"
                onClick={() => patch(r.uid, { locked: !r.locked })}
                aria-label={r.locked ? 'Unlock segment' : 'Lock segment'}
                title={r.locked ? 'Locked — the solver will not move it' : 'Unlocked'}
              >
                {r.locked ? <Lock className="w-3 h-3" /> : <LockOpen className="w-3 h-3" />}
              </Button>
              <Button size="icon" variant="ghost" className="h-6 w-6 text-destructive" onClick={() => remove(r.uid)} aria-label="Delete segment">
                <Trash2 className="w-3 h-3" />
              </Button>
            </div>

            {regionMoved(r) && <p className="text-xs text-primary">{movementSummary(r)}</p>}

            {selectedUid === r.uid && (
              <div className="space-y-3 pt-1">
                {FIELDS.map((fd) => (
                  <div key={fd.f} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-muted-foreground">{fd.label} <span className="opacity-70">({fd.help})</span></span>
                      <div className="flex items-center gap-1">
                        <Input
                          type="number" step={fd.step} value={r[fd.f]}
                          onChange={(e) => patch(r.uid, { [fd.f]: Number(e.target.value) || 0 } as Partial<Region>)}
                          className="h-6 w-16 text-xs px-1"
                          disabled={r.locked}
                        />
                        <span className="text-muted-foreground w-4">{fd.unit}</span>
                      </div>
                    </div>
                    <Slider
                      min={fd.min} max={fd.max} step={fd.step} value={[r[fd.f]]}
                      disabled={r.locked}
                      onValueChange={([v]) => patch(r.uid, { [fd.f]: v } as Partial<Region>)}
                    />
                  </div>
                ))}
                <div className="space-y-1">
                  <span className="text-xs text-muted-foreground">Outline smoothing</span>
                  <Slider min={0} max={1} step={0.05} value={[r.smooth]} onValueChange={([v]) => patch(r.uid, { smooth: v })} />
                </div>
              </div>
            )}
          </div>
        ))}
      </div>

      {vto.regions.length > 0 && (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={autorotate}>
            <Wand2 className="w-3.5 h-3.5 mr-1" /> Autorotate mandible
          </Button>
          <Button size="sm" variant="ghost" onClick={resetAll}>
            <RotateCcw className="w-3.5 h-3.5 mr-1" /> Zero all movements
          </Button>
        </div>
      )}

      <Separator />

      {/* ---------- display ---------- */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <Label className="text-sm">Show prediction</Label>
          <Switch checked={vto.showSim} onCheckedChange={(v) => onChange({ ...vto, showSim: v })} />
        </div>
        <div className="space-y-1">
          <span className="text-xs text-muted-foreground">Prediction opacity — {vto.opacity}%</span>
          <Slider min={15} max={100} step={5} value={[vto.opacity]} onValueChange={([v]) => onChange({ ...vto, opacity: v })} />
        </div>
        <div className="space-y-1">
          <span className="text-xs text-muted-foreground">
            Transition band — {vto.bandMm} mm (how far a displacement blends into neighbouring tissue)
          </span>
          <Slider min={2} max={20} step={1} value={[vto.bandMm]} onValueChange={([v]) => onChange({ ...vto, bandMm: v })} />
        </div>
      </div>

      {warnings.length > 0 && (
        <div className="rounded-md border border-amber-500/40 bg-amber-500/5 p-3 space-y-1">
          <p className="text-xs font-medium flex items-center gap-1 text-amber-600 dark:text-amber-400">
            <AlertTriangle className="w-3.5 h-3.5" /> Outside the derived range
          </p>
          {warnings.map((w, i) => <p key={i} className="text-xs text-muted-foreground">{w}</p>)}
        </div>
      )}

      {/* ---------- ratios ---------- */}
      <Accordion type="single" collapsible>
        <AccordionItem value="ratios">
          <AccordionTrigger className="text-sm">Soft-tissue response ratios</AccordionTrigger>
          <AccordionContent>
            <p className="text-xs text-muted-foreground mb-2">
              Horizontal response on retraction / on advancement, and vertical response.
              {calibrationUnlocked
                ? ' Editable because published means differ between series and between populations.'
                : ' These are clinically calibrated defaults and are read-only.'}
            </p>
            <div className="space-y-2">
              {vto.ratios.map((rt, i) => (
                <div key={rt.k} className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-medium w-12">{rt.k}</span>
                    {(['h', 'hAdv', 'v'] as const).map((f) => (
                      <Input
                        key={f} type="number" step={0.05} min={0} max={1.5} value={rt[f]}
                        disabled={!calibrationUnlocked}
                        className="h-6 w-16 text-xs px-1"
                        onChange={(e) => {
                          const next = vto.ratios.map((x, j) => (j === i ? { ...x, [f]: Number(e.target.value) || 0 } : x));
                          onChange({ ...vto, ratios: next });
                        }}
                      />
                    ))}
                  </div>
                  <p className="text-[11px] text-muted-foreground leading-snug">{rt.src}</p>
                </div>
              ))}
              <Button
                size="sm"
                variant="ghost"
                disabled={!calibrationUnlocked}
                onClick={() => onChange({ ...vto, ratios: JSON.parse(JSON.stringify(DEFAULT_RATIOS)) })}
              >
                <RotateCcw className="w-3.5 h-3.5 mr-1" /> Restore published defaults
              </Button>
            </div>
          </AccordionContent>

        </AccordionItem>
      </Accordion>

      {selected && mmPerPx === null && (
        <p className="text-xs text-amber-600 dark:text-amber-400">
          The film is not calibrated, so millimetre movements cannot be applied. Set the calibration on the Tracing tab.
        </p>
      )}
    </div>
  );
}
