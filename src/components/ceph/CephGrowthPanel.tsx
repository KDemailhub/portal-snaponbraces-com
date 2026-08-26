/**
 * CephGrowthPanel — the growth increment. Every default is editable because the
 * standard deviation on each published mean is roughly half the mean.
 */
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Slider } from '@/components/ui/slider';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { RotateCcw } from 'lucide-react';
import {
  GROWTH_DEFAULT, GROWTH_GROUPS, GROWTH_STAGES, growthMultiplier, growthSummary,
  type GrowthStage, type GrowthState,
} from '@/lib/ceph/growth';

interface Props {
  growth: GrowthState;
  onChange: (g: GrowthState) => void;
  fma: number | null;
  calibrated: boolean;
  /** increment tables are read-only until an administrator unlocks them (Alt+Shift+I) */
  calibrationUnlocked: boolean;
}

export default function CephGrowthPanel({ growth, onChange, fma, calibrated, calibrationUnlocked }: Props) {
  const set = (p: Partial<GrowthState>) => onChange({ ...growth, ...p });
  const inc = (id: string, axis: 'x' | 'y', v: number) =>
    onChange({ ...growth, inc: { ...growth.inc, [id]: { ...(growth.inc[id] || { x: 0, y: 0 }), [axis]: v } } });

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <Label className="text-sm">Include growth</Label>
          <p className="text-xs text-muted-foreground">Applied before the treatment movements, so the plan is measured from the grown skeleton.</p>
        </div>
        <Switch checked={growth.on} onCheckedChange={(v) => set({ on: v })} />
      </div>

      {!calibrated && (
        <p className="text-xs text-amber-600 dark:text-amber-400">
          Growth is expressed in millimetres per year — calibrate the film first.
        </p>
      )}

      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1">
          <Label className="text-xs">Years</Label>
          <Input type="number" min={0} max={12} step={0.5} value={growth.years}
            onChange={(e) => set({ years: Number(e.target.value) || 0 })} className="h-8" />
        </div>
        <div className="space-y-1">
          <Label className="text-xs">Sex</Label>
          <Select value={growth.sex} onValueChange={(v) => set({ sex: v as 'M' | 'F' })}>
            <SelectTrigger className="h-8"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="M">Male (1.00)</SelectItem>
              <SelectItem value="F">Female (0.82)</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="space-y-1">
        <Label className="text-xs">Maturation stage</Label>
        <Select value={growth.stage} onValueChange={(v) => set({ stage: v as GrowthStage })}>
          <SelectTrigger className="h-8"><SelectValue /></SelectTrigger>
          <SelectContent>
            {(Object.keys(GROWTH_STAGES) as GrowthStage[]).map((k) => (
              <SelectItem key={k} value={k}>{GROWTH_STAGES[k].label} — ×{GROWTH_STAGES[k].m.toFixed(2)}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="flex items-center justify-between">
        <div>
          <Label className="text-sm">Modulate by the patient's pattern</Label>
          <p className="text-xs text-muted-foreground">
            FMA {fma === null ? '—' : fma.toFixed(1)}°: a vertical grower puts more of the increment into descent, a horizontal one into projection.
          </p>
        </div>
        <Switch checked={growth.vert} onCheckedChange={(v) => set({ vert: v })} />
      </div>

      <p className="text-xs text-muted-foreground">{growthSummary(growth, fma)}</p>

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <Label className="text-xs uppercase tracking-wide text-muted-foreground">Annual increments (mm/year)</Label>
          <Button size="sm" variant="ghost" disabled={!calibrationUnlocked} onClick={() => onChange({ ...growth, inc: JSON.parse(JSON.stringify(GROWTH_DEFAULT)) })}>
            <RotateCcw className="w-3.5 h-3.5 mr-1" /> Defaults
          </Button>
        </div>
        <div className="grid grid-cols-[1fr_auto_auto] gap-2 items-center text-xs text-muted-foreground">
          <span>{calibrationUnlocked ? 'Structure' : 'Structure (locked)'}</span><span className="w-16 text-center">anterior</span><span className="w-16 text-center">inferior</span>
        </div>
        {GROWTH_GROUPS.map((g) => (
          <div key={g.id} className="grid grid-cols-[1fr_auto_auto] gap-2 items-center">
            <span className="text-xs">{g.label}</span>
            <Input type="number" step={0.05} value={growth.inc[g.id]?.x ?? 0} disabled={!calibrationUnlocked}
              onChange={(e) => inc(g.id, 'x', Number(e.target.value) || 0)} className="h-7 w-16 text-xs px-1" />
            <Input type="number" step={0.05} value={growth.inc[g.id]?.y ?? 0} disabled={!calibrationUnlocked}
              onChange={(e) => inc(g.id, 'y', Number(e.target.value) || 0)} className="h-7 w-16 text-xs px-1" />
          </div>
        ))}
      </div>

      <div className="space-y-1">
        <span className="text-xs text-muted-foreground">
          Total increment-years: {growthMultiplier(growth).toFixed(2)}
        </span>
        <Slider min={0} max={8} step={0.5} value={[growth.years]} onValueChange={([v]) => set({ years: v })} />
      </div>

      <p className="text-[11px] text-muted-foreground leading-snug">
        Known limits: each structure translates rigidly, so mandibular plane angle does not change, Co–Gn grows only by
        translation away from a fixed condyle, and nasion's own displacement rotates S–N so SNA and SNB drift slightly
        high. ANB, face height and the maxillo-mandibular difference are the values this model is entitled to produce.
      </p>
    </div>
  );
}
