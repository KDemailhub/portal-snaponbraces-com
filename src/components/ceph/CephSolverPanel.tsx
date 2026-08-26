/**
 * CephSolverPanel — target-driven VTO. You name the numbers you want and the
 * movements the solver may use; it returns the movement set that lands on them,
 * bounded per role so a solution cannot be surgically absurd.
 */
import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Loader2, Play, Trash2, Undo2 } from 'lucide-react';
import { toast } from 'sonner';
import { NORM_SECTIONS, type CustomNorms } from '@/lib/ceph/norms';
import { solveBound, solveTargets, type MoveField, type SolveResult, type SolveTarget } from '@/lib/ceph/solve';
import type { ForwardInput } from '@/lib/ceph/forward';

interface Props {
  input: ForwardInput;
  packKey: string | null;
  customNorms: CustomNorms;
  onApply: (moves: { uid: number; f: MoveField; val: number }[]) => void;
}

const FIELD_LABEL: Record<MoveField, string> = { dx: 'anteroposterior', dy: 'vertical', rot: 'rotation' };

export default function CephSolverPanel({ input, packKey, customNorms, onApply }: Props) {
  const regions = input.vto.regions;
  const [vars, setVars] = useState<Record<string, boolean>>({});
  const [targets, setTargets] = useState<SolveTarget[]>([{ key: 'ANB', value: 2, weight: 1 }]);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<SolveResult | null>(null);
  const [previous, setPrevious] = useState<{ uid: number; f: MoveField; val: number }[] | null>(null);

  const allRows = useMemo(() => NORM_SECTIONS.flatMap((s) => s.rows.map((r) => ({ ...r, section: s.title }))), []);

  const toggle = (uid: number, f: MoveField) =>
    setVars((v) => ({ ...v, [`${uid}:${f}`]: !v[`${uid}:${f}`] }));

  const run = () => {
    const chosen = Object.entries(vars).filter(([, on]) => on).map(([k]) => {
      const [uid, f] = k.split(':');
      return { uid: Number(uid), f: f as MoveField };
    });
    if (!chosen.length) { toast.error('Tick at least one movement the solver may use.'); return; }
    setBusy(true);
    // Synchronous but heavy — yield a frame so the button can show its state.
    window.setTimeout(() => {
      const before = chosen.map((c) => ({
        uid: c.uid, f: c.f, val: (regions.find((r) => r.uid === c.uid)?.[c.f] as number) ?? 0,
      }));
      const res = solveTargets(input, { vars: chosen, targets, packKey, custom: customNorms });
      setBusy(false);
      setResult(res);
      if (!res.ok) { toast.error(res.why || 'The solver could not run.'); return; }
      setPrevious(before);
      onApply(res.moves!.map((m) => ({ uid: m.uid, f: m.f, val: m.val })));
      toast.success(`Solved in ${res.iterations} iteration(s).`);
    }, 30);
  };

  const undo = () => {
    if (!previous) return;
    onApply(previous);
    setPrevious(null);
    setResult(null);
  };

  if (!regions.length) {
    return <p className="text-sm text-muted-foreground">Draw at least one segment on the VTO tab before setting objectives.</p>;
  }

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <Label className="text-xs uppercase tracking-wide text-muted-foreground">Movements the solver may use</Label>
        {regions.map((r) => (
          <div key={r.uid} className="flex flex-wrap items-center gap-3">
            <span className="text-sm w-44 truncate">{r.name}{r.locked && <Badge variant="secondary" className="ml-1">locked</Badge>}</span>
            {(['dx', 'dy', 'rot'] as MoveField[]).map((f) => {
              const b = solveBound(r.type, f);
              return (
                <label key={f} className="flex items-center gap-1 text-xs text-muted-foreground">
                  <Checkbox
                    checked={!!vars[`${r.uid}:${f}`]}
                    disabled={r.locked}
                    onCheckedChange={() => toggle(r.uid, f)}
                  />
                  {FIELD_LABEL[f]} <span className="opacity-60">[{b[0]} … {b[1]}]</span>
                </label>
              );
            })}
          </div>
        ))}
      </div>

      <div className="space-y-2">
        <Label className="text-xs uppercase tracking-wide text-muted-foreground">Objectives</Label>
        {targets.map((t, i) => (
          <div key={i} className="flex items-center gap-2">
            <Select
              value={t.key}
              onValueChange={(v) => setTargets((ts) => ts.map((x, j) => (j === i ? { ...x, key: v } : x)))}
            >
              <SelectTrigger className="h-8 flex-1"><SelectValue /></SelectTrigger>
              <SelectContent className="max-h-72">
                {allRows.map((r) => <SelectItem key={r.key} value={r.key}>{r.name} ({r.unit})</SelectItem>)}
              </SelectContent>
            </Select>
            <Input
              type="number" step={0.1} value={t.value} className="h-8 w-20"
              onChange={(e) => setTargets((ts) => ts.map((x, j) => (j === i ? { ...x, value: Number(e.target.value) } : x)))}
            />
            <Input
              type="number" step={0.5} min={0} max={10} value={t.weight ?? 1} className="h-8 w-16"
              title="Weight"
              onChange={(e) => setTargets((ts) => ts.map((x, j) => (j === i ? { ...x, weight: Number(e.target.value) } : x)))}
            />
            <Button size="icon" variant="ghost" className="h-8 w-8 text-destructive"
              onClick={() => setTargets((ts) => ts.filter((_, j) => j !== i))} aria-label="Remove objective">
              <Trash2 className="w-3.5 h-3.5" />
            </Button>
          </div>
        ))}
        <Button size="sm" variant="outline" onClick={() => setTargets((ts) => [...ts, { key: 'SNB', value: 80, weight: 1 }])}>
          Add objective
        </Button>
      </div>

      <div className="flex gap-2">
        <Button size="sm" onClick={run} disabled={busy}>
          {busy ? <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" /> : <Play className="w-3.5 h-3.5 mr-1" />}
          Solve
        </Button>
        {previous && (
          <Button size="sm" variant="outline" onClick={undo}>
            <Undo2 className="w-3.5 h-3.5 mr-1" /> Undo solve
          </Button>
        )}
      </div>

      {result?.ok && (
        <div className="space-y-2">
          <table className="w-full text-xs">
            <thead><tr className="text-muted-foreground">
              <th className="text-left font-medium">Objective</th><th className="text-right font-medium">Target</th>
              <th className="text-right font-medium">Achieved</th><th className="text-right font-medium">Miss</th>
            </tr></thead>
            <tbody>
              {result.rows!.map((r) => (
                <tr key={r.key} className="border-t border-border/50">
                  <td className="py-1">{r.name}</td>
                  <td className="text-right">{r.want.toFixed(r.digits)}{r.unit}</td>
                  <td className="text-right font-medium">{Number.isNaN(r.got) ? '—' : r.got.toFixed(r.digits)}{r.unit}</td>
                  <td className={`text-right ${Math.abs(r.miss) > 0.5 ? 'text-amber-600 dark:text-amber-400' : 'text-muted-foreground'}`}>
                    {Number.isNaN(r.miss) ? '—' : `${r.miss > 0 ? '+' : ''}${r.miss.toFixed(r.digits)}`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="text-xs text-muted-foreground space-y-1">
            {result.moves!.map((m) => (
              <p key={`${m.uid}-${m.f}`}>{m.name}: {FIELD_LABEL[m.f]} {m.val > 0 ? '+' : ''}{m.val}{m.f === 'rot' ? '°' : ' mm'}</p>
            ))}
            {result.atLimit!.map((a, i) => (
              <p key={i} className="text-amber-600 dark:text-amber-400">
                {a.name} {FIELD_LABEL[a.f]} stopped at its clinical limit ({a.b[0]} … {a.b[1]}) — the objective may not be reachable by this movement alone.
              </p>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
