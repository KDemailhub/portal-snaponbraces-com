import { useState } from 'react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

export type ContactEdit = (arch: 'maxilla' | 'mandible', stage: number, left: string, right: string, a: number, b: number) => void;

export default function IPRContactEditor({ label, surfaceA, surfaceB, a, b, onSave }: {
  label: string; surfaceA: string; surfaceB: string; a: number; b: number; onSave: (a: number, b: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const [split, setSplit] = useState(false);
  const [common, setCommon] = useState('');
  const [first, setFirst] = useState('');
  const [second, setSecond] = useState('');
  const values = split ? [Number(first), Number(second)] : [Number(common) / 2, Number(common) / 2];
  const valid = (split ? first.trim() !== '' && second.trim() !== '' : common.trim() !== '') && values.every(value => Number.isFinite(value) && value >= 0);
  return <Popover open={open} onOpenChange={next => {
    setOpen(next);
    if (next) { setCommon(String(Number((a + b).toFixed(4)))); setFirst(String(a)); setSecond(String(b)); setSplit(a !== b); }
  }}>
    <PopoverTrigger asChild><button type="button" aria-label={`Edit IPR ${label}`} className="min-h-8 min-w-8 rounded border border-border px-1 text-xs font-medium touch-manipulation">{a + b > 0 ? Number((a + b).toFixed(4)) : '+'}</button></PopoverTrigger>
    <PopoverContent className="w-72 max-w-[calc(100vw-2rem)] space-y-3">
      <p className="text-sm font-semibold">IPR {label}</p>
      <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={split} onChange={e => {
        if (e.target.checked) { setFirst(String(Number(common) / 2)); setSecond(String(Number(common) / 2)); }
        else setCommon(String(Number(first) + Number(second)));
        setSplit(e.target.checked);
      }} />Set each tooth surface separately</label>
      {split ? <div className="grid grid-cols-2 gap-2">
        <label className="text-xs">{surfaceA.endsWith('m') ? 'Mesial' : 'Distal'} {surfaceA.slice(0, -1)} (mm)<Input aria-label={`${surfaceA} IPR`} type="number" min="0" step="0.01" value={first} onChange={e => setFirst(e.target.value)} /></label>
        <label className="text-xs">{surfaceB.endsWith('m') ? 'Mesial' : 'Distal'} {surfaceB.slice(0, -1)} (mm)<Input aria-label={`${surfaceB} IPR`} type="number" min="0" step="0.01" value={second} onChange={e => setSecond(e.target.value)} /></label>
      </div> : <label className="block text-xs">Contact total (mm)<Input aria-label="Contact total (mm)" type="number" min="0" step="0.01" value={common} onChange={e => setCommon(e.target.value)} /><span className="text-muted-foreground">Shared equally between the two surfaces.</span></label>}
      <p className="text-xs text-muted-foreground">Enter 0 to clear a value. Save the plan to keep your changes.</p>
      <Button size="sm" disabled={!valid} onClick={() => { onSave(values[0], values[1]); setOpen(false); }}>Apply IPR</Button>
    </PopoverContent>
  </Popover>;
}