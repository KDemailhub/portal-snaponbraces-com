/**
 * CephScenarios — named plans saved against the analysis, so alternatives are
 * comparable side by side and survive a device change. Scenarios live in
 * `ceph_vto_scenarios`; access follows the parent analysis through RLS.
 */
import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { ArrowDown, ArrowUp, GitCompare, Loader2, Save, Trash2, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { movementSummary, regionMoved, type VtoState } from '@/lib/ceph/vto';
import type { GrowthState } from '@/lib/ceph/growth';

export interface ScenarioRow {
  id: string;
  name: string;
  params: { vto?: VtoState; growth?: GrowthState } | null;
  outputs: Record<string, unknown> | null;
  sort_order: number;
}

interface Props {
  analysisId: string;
  vto: VtoState;
  growth: GrowthState;
  metrics: Record<string, number | null>;
  onLoad: (vto: VtoState, growth: GrowthState) => void;
  compareId: string | null;
  onCompare: (id: string | null, params?: { vto?: VtoState; growth?: GrowthState } | null) => void;
  presentation: boolean;
  onPresentation: (v: boolean) => void;
}

export function scenarioSummary(vto: VtoState | undefined): string {
  const moved = (vto?.regions || []).filter(regionMoved);
  if (!moved.length) return 'No movement';
  return moved.map((r) => `${r.name}: ${movementSummary(r)}`).join(' · ');
}

export default function CephScenarios({
  analysisId, vto, growth, metrics, onLoad, compareId, onCompare, presentation, onPresentation,
}: Props) {
  const [rows, setRows] = useState<ScenarioRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from('ceph_vto_scenarios')
      .select('id, name, params, outputs, sort_order')
      .eq('analysis_id', analysisId)
      .eq('is_deleted', false)
      .order('sort_order')
      .limit(50);
    if (error) toast.error(error.message);
    setRows((data as unknown as ScenarioRow[]) || []);
    setLoading(false);
  }, [analysisId]);

  useEffect(() => { void load(); }, [load]);

  const save = async () => {
    const label = name.trim() || `Scenario ${rows.length + 1}`;
    setBusy(true);
    const { data: { user } } = await supabase.auth.getUser();
    const { error } = await supabase.from('ceph_vto_scenarios').insert({
      analysis_id: analysisId,
      name: label,
      params: { vto, growth } as never,
      outputs: metrics as never,
      sort_order: (rows[rows.length - 1]?.sort_order ?? 0) + 1,
      created_by: user?.id ?? null,
    } as never);
    setBusy(false);
    if (error) { toast.error(error.message); return; }
    setName('');
    toast.success(`Saved “${label}”.`);
    await load();
  };

  const overwrite = async (row: ScenarioRow) => {
    const { error } = await supabase
      .from('ceph_vto_scenarios')
      .update({ params: { vto, growth } as never, outputs: metrics as never })
      .eq('id', row.id);
    if (error) { toast.error(error.message); return; }
    toast.success(`Updated “${row.name}” to the current plan.`);
    await load();
  };

  const rename = async (row: ScenarioRow, next: string) => {
    const label = next.trim();
    if (!label || label === row.name) return;
    const { error } = await supabase.from('ceph_vto_scenarios').update({ name: label } as never).eq('id', row.id);
    if (error) { toast.error(error.message); return; }
    await load();
  };

  const remove = async (row: ScenarioRow) => {
    const { error } = await supabase.from('ceph_vto_scenarios').update({ is_deleted: true } as never).eq('id', row.id);
    if (error) { toast.error(error.message); return; }
    if (compareId === row.id) onCompare(null);
    await load();
  };

  const reorder = async (row: ScenarioRow, dir: -1 | 1) => {
    const i = rows.findIndex((r) => r.id === row.id);
    const j = i + dir;
    if (j < 0 || j >= rows.length) return;
    const a = rows[i], b = rows[j];
    await supabase.from('ceph_vto_scenarios').update({ sort_order: b.sort_order } as never).eq('id', a.id);
    await supabase.from('ceph_vto_scenarios').update({ sort_order: a.sort_order } as never).eq('id', b.id);
    await load();
  };

  const apply = (row: ScenarioRow) => {
    const p = row.params;
    if (!p?.vto) { toast.error('This scenario has no stored plan.'); return; }
    onLoad(p.vto, p.growth || growth);
    toast.success(`Loaded “${row.name}”.`);
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between rounded-md border p-3">
        <div>
          <Label className="text-sm">Presentation mode</Label>
          <p className="text-xs text-muted-foreground">Hides the controls and shows the film, the prediction and the movement summary only.</p>
        </div>
        <Switch checked={presentation} onCheckedChange={onPresentation} />
      </div>

      <div className="flex gap-2">
        <Input placeholder="Scenario name — e.g. BSSO 6 mm advance" value={name} onChange={(e) => setName(e.target.value)} className="h-8" />
        <Button size="sm" onClick={() => void save()} disabled={busy}>
          {busy ? <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" /> : <Save className="w-3.5 h-3.5 mr-1" />} Save current
        </Button>
      </div>

      {loading ? (
        <p className="text-sm text-muted-foreground flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Loading scenarios…</p>
      ) : !rows.length ? (
        <p className="text-sm text-muted-foreground">No scenarios yet. Save the current movement set to compare alternatives later.</p>
      ) : (
        <div className="space-y-2">
          {rows.map((row, i) => (
            <div key={row.id} className={`rounded-md border p-2 space-y-1 ${compareId === row.id ? 'border-primary' : ''}`}>
              <div className="flex items-center gap-1">
                <Input
                  defaultValue={row.name} className="h-7 text-sm flex-1"
                  onBlur={(e) => void rename(row, e.target.value)}
                />
                <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => void reorder(row, -1)} disabled={i === 0} aria-label="Move up">
                  <ArrowUp className="w-3 h-3" />
                </Button>
                <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => void reorder(row, 1)} disabled={i === rows.length - 1} aria-label="Move down">
                  <ArrowDown className="w-3 h-3" />
                </Button>
                <Button size="icon" variant="ghost" className="h-7 w-7 text-destructive" onClick={() => void remove(row)} aria-label="Delete scenario">
                  <Trash2 className="w-3 h-3" />
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">{scenarioSummary(row.params?.vto)}</p>
              <div className="flex flex-wrap gap-2 pt-1">
                <Button size="sm" variant="outline" onClick={() => apply(row)}>
                  <Upload className="w-3.5 h-3.5 mr-1" /> Load
                </Button>
                <Button size="sm" variant="outline" onClick={() => void overwrite(row)}>
                  <Save className="w-3.5 h-3.5 mr-1" /> Overwrite
                </Button>
                <Button
                  size="sm" variant={compareId === row.id ? 'default' : 'ghost'}
                  onClick={() => onCompare(compareId === row.id ? null : row.id, row.params)}
                >
                  <GitCompare className="w-3.5 h-3.5 mr-1" /> {compareId === row.id ? 'Comparing' : 'Compare on film'}
                </Button>
                {row.params?.growth?.on && <Badge variant="secondary">growth {row.params.growth.years}y</Badge>}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
