import { useEffect, useState } from 'react';
import { SubmitButton } from '@/components/ui/submit-button';
import { useSubmitGuard } from '@/lib/submit-guard';
import { usePresetsLive } from '@/hooks/usePresetsLive';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { Trash2, Plus, Info } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';

interface InventoryItem { id: string; name: string; unit: string; current_stock: number; cost_per_unit: number }
interface BomLine { inventory_item_id: string; qty: number; notes?: string }

interface Props {
  presetId: string | null;
  presetName?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved?: () => void;
}

/**
 * Bill-of-Materials editor for a procedure preset.
 * Stored at `presets.mappings.bom` as an array of { inventory_item_id, qty, notes }.
 * `qty` is numeric — fractional sub-unit consumption is fully supported
 * (e.g. qty: 0.25 = consume a quarter unit). The DB trigger
 * `auto_deduct_inventory_on_procedure` honours decimals natively.
 */
export default function ProcedureBOMDialog({ presetId, presetName, open, onOpenChange, onSaved }: Props) {
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [lines, setLines] = useState<BomLine[]>([]);
  const { busy: saving, run } = useSubmitGuard();
  const [mappings, setMappings] = useState<any>({});

  const invTick = usePresetsLive('inventory_items');
  useEffect(() => {
    if (!open || !presetId) return;
    (async () => {
      const [{ data: inv }, { data: preset }] = await Promise.all([
        supabase.from('inventory_items').select('id,name,unit,current_stock,cost_per_unit').eq('is_deleted', false).order('name'),
        supabase.from('presets').select('mappings').eq('id', presetId).maybeSingle(),
      ]);
      setItems((inv as any) || []);
      const m = (preset?.mappings as any) || {};
      setMappings(m);
      setLines(Array.isArray(m.bom) ? m.bom : []);
    })();
  }, [open, presetId, invTick]);

  const addLine = () => setLines(prev => [...prev, { inventory_item_id: '', qty: 1 }]);
  const updateLine = (i: number, patch: Partial<BomLine>) =>
    setLines(prev => prev.map((l, idx) => (idx === i ? { ...l, ...patch } : l)));
  const removeLine = (i: number) => setLines(prev => prev.filter((_, idx) => idx !== i));

  const save = () => run(async () => {
    if (!presetId) return;
    const clean = lines.filter(l => l.inventory_item_id && Number(l.qty) > 0);
    const next = { ...(mappings || {}), bom: clean };
    const { error } = await supabase.from('presets').update({ mappings: next }).eq('id', presetId);
    if (error) { toast.error('Failed to save BOM: ' + error.message); return; }
    toast.success(`BOM saved — ${clean.length} material${clean.length === 1 ? '' : 's'} · visible in Catalogue export`);
    onSaved?.();
    onOpenChange(false);
  });

  const totalCost = lines.reduce((s, l) => {
    const it = items.find(i => i.id === l.inventory_item_id);
    return s + (it ? Number(l.qty || 0) * Number(it.cost_per_unit || 0) : 0);
  }, 0);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Materials (BOM) — {presetName || 'Procedure'}</DialogTitle>
          <DialogDescription>
            Map inventory items consumed each time this procedure is completed. Stock is auto-deducted on completion.
          </DialogDescription>
        </DialogHeader>

        <div className="flex items-start gap-2 p-3 rounded-md bg-muted/40 text-xs text-muted-foreground">
          <Info className="h-4 w-4 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p><strong>Fractional / sub-unit consumption is supported.</strong> Enter decimals such as <code>0.25</code> (a quarter syringe), <code>0.5</code> (half a vial), or <code>1.5</code>.</p>
            <p>For items billed per box but consumed singly, define the inventory <em>unit</em> as the smallest tracked unit (e.g. "ml", "tip", "g") and let qty be the per-procedure consumption.</p>
          </div>
        </div>

        <div className="space-y-2 max-h-[50vh] overflow-y-auto">
          {lines.length === 0 && (
            <p className="text-sm text-muted-foreground text-center py-6">No materials mapped yet.</p>
          )}
          {lines.map((line, i) => {
            const it = items.find(x => x.id === line.inventory_item_id);
            return (
              <div key={i} className="grid grid-cols-12 gap-2 items-end border rounded-md p-2">
                <div className="col-span-6">
                  <Label className="text-[10px]">Inventory item</Label>
                  <Select value={line.inventory_item_id} onValueChange={v => updateLine(i, { inventory_item_id: v })}>
                    <SelectTrigger className="h-8 text-xs"><SelectValue placeholder="Select item" /></SelectTrigger>
                    <SelectContent>
                      {items.map(x => (
                        <SelectItem key={x.id} value={x.id}>
                          {x.name} <span className="text-muted-foreground">({x.unit}, stock {x.current_stock})</span>
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="col-span-2">
                  <Label className="text-[10px]">Qty / procedure</Label>
                  <Input
                    type="number"
                    step="0.001"
                    min={0}
                    className="h-8 text-xs"
                    value={line.qty}
                    onChange={e => updateLine(i, { qty: parseFloat(e.target.value) || 0 })}
                  />
                </div>
                <div className="col-span-3">
                  <Label className="text-[10px]">Note (optional)</Label>
                  <Input
                    className="h-8 text-xs"
                    value={line.notes || ''}
                    onChange={e => updateLine(i, { notes: e.target.value })}
                    placeholder={it ? `1 ${it.unit}` : ''}
                  />
                </div>
                <div className="col-span-1 flex justify-end">
                  <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive" onClick={() => removeLine(i)}>
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            );
          })}
        </div>

        <div className="flex items-center justify-between pt-2 border-t">
          <Button variant="outline" size="sm" onClick={addLine} className="gap-1.5">
            <Plus className="h-3.5 w-3.5" /> Add material
          </Button>
          <Badge variant="secondary" className="text-xs">Est. cost / procedure: ${totalCost.toFixed(2)}</Badge>
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
          <SubmitButton onClick={save} busy={saving}>Save BOM</SubmitButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}