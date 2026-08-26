/**
 * CephViewControls — tracing layer visibility, label/tracing toggles, keyboard
 * shortcut reference and the full-screen switch. Presentation only.
 */
import { TRACE_LAYERS, LAYER_COLORS, type TraceLayer } from '@/lib/ceph/landmarks';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger,
} from '@/components/ui/dialog';
import { Eye, EyeOff, Keyboard, Maximize, Minimize } from 'lucide-react';

const SHORTCUTS: [string, string][] = [
  ['Click', 'Place the active landmark'],
  ['N / Space', 'Next landmark'],
  ['P', 'Previous landmark'],
  ['Arrow keys', 'Nudge the selected landmark by 1 px'],
  ['Shift + Arrows', 'Nudge by 10 px (coarse)'],
  ['Delete / Backspace', 'Clear the selected landmark'],
  ['Ctrl/⌘ + Z', 'Undo'],
  ['Ctrl/⌘ + Shift + Z', 'Redo'],
  ['T', 'Toggle tracing lines'],
  ['L', 'Toggle landmark labels'],
  ['F', 'Toggle full screen'],
  ['Esc', 'Exit full screen'],
];

interface Props {
  layers: Record<TraceLayer, boolean>;
  onLayers: (next: Record<TraceLayer, boolean>) => void;
  showTracing: boolean;
  onShowTracing: (v: boolean) => void;
  showLabels: boolean;
  onShowLabels: (v: boolean) => void;
  fullscreen: boolean;
  onFullscreen: (v: boolean) => void;
}

export default function CephViewControls({
  layers, onLayers, showTracing, onShowTracing, showLabels, onShowLabels,
  fullscreen, onFullscreen,
}: Props) {
  const setAll = (v: boolean) =>
    onLayers(Object.fromEntries(TRACE_LAYERS.map((l) => [l.k, v])) as Record<TraceLayer, boolean>);

  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="flex flex-wrap items-center gap-1">
        {TRACE_LAYERS.map((l) => {
          const on = layers[l.k] !== false;
          return (
            <button
              key={l.k}
              type="button"
              onClick={() => onLayers({ ...layers, [l.k]: !on })}
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition-colors ${on ? 'bg-muted' : 'opacity-50'}`}
              aria-pressed={on}
            >
              <span className="w-2 h-2 rounded-full" style={{ background: LAYER_COLORS[l.k] }} />
              {l.n}
            </button>
          );
        })}
        <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={() => setAll(true)}>
          <Eye className="w-3.5 h-3.5 mr-1" /> All
        </Button>
        <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={() => setAll(false)}>
          <EyeOff className="w-3.5 h-3.5 mr-1" /> None
        </Button>
      </div>

      <div className="flex items-center gap-3 ml-auto">
        <div className="flex items-center gap-1.5">
          <Switch id="ceph-tracing" checked={showTracing} onCheckedChange={onShowTracing} />
          <Label htmlFor="ceph-tracing" className="text-xs">Tracing</Label>
        </div>
        <div className="flex items-center gap-1.5">
          <Switch id="ceph-labels" checked={showLabels} onCheckedChange={onShowLabels} />
          <Label htmlFor="ceph-labels" className="text-xs">Labels</Label>
        </div>
        <Dialog>
          <DialogTrigger asChild>
            <Button type="button" variant="outline" size="sm" className="h-7">
              <Keyboard className="w-3.5 h-3.5 mr-1" /> Shortcuts
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader><DialogTitle>Keyboard shortcuts</DialogTitle></DialogHeader>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
              {SHORTCUTS.map(([k, d]) => (
                <div key={k} className="contents">
                  <dt><kbd className="rounded border bg-muted px-1.5 py-0.5 text-xs font-mono">{k}</kbd></dt>
                  <dd className="text-muted-foreground">{d}</dd>
                </div>
              ))}
            </dl>
          </DialogContent>
        </Dialog>
        <Button type="button" variant="outline" size="sm" className="h-7" onClick={() => onFullscreen(!fullscreen)}>
          {fullscreen ? <Minimize className="w-3.5 h-3.5 mr-1" /> : <Maximize className="w-3.5 h-3.5 mr-1" />}
          {fullscreen ? 'Exit full screen' : 'Full screen'}
        </Button>
      </div>
    </div>
  );
}
