import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Badge } from '@/components/ui/badge';
import { toast } from 'sonner';
import { Save } from 'lucide-react';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  presetId: string;
  presetName: string;
  initialAppliesTo: any;
  initialUnit: string | null;
  initialTaxRate: number | null;
  planPresets: { id: string; name: string }[];
  onSaved?: () => void;
}

const ALL_TABS = ['clinical', 'technical', 'chart', 'attachments', 'parameters'];
const QTY_RULES = ['manual', 'arch_count', 'tooth_count', 'fixed'] as const;
const GROUPS = ['orthodontic', 'dental_lab', 'diagnostic', 'other'];

export default function ItemSpecEditor({
  open,
  onOpenChange,
  presetId,
  presetName,
  initialAppliesTo,
  initialUnit,
  initialTaxRate,
  planPresets,
  onSaved,
}: Props) {
  const ap = (initialAppliesTo || {}) as any;

  const [code, setCode] = useState<string>(ap.code || '');
  const [group, setGroup] = useState<string>(ap.group || 'other');
  const [subcategory, setSubcategory] = useState<string>(ap.subcategory || '');
  const [requiresChart, setRequiresChart] = useState<boolean>(!!ap.requires_chart);
  const [requiresArch, setRequiresArch] = useState<boolean>(!!ap.requires_arch);
  const [tabs, setTabs] = useState<string[]>(Array.isArray(ap.param_tabs) && ap.param_tabs.length ? ap.param_tabs : ['clinical', 'attachments']);
  const [qtyKind, setQtyKind] = useState<string>(ap.qty_rule?.kind || 'manual');
  const [qtyValue, setQtyValue] = useState<string>(ap.qty_rule?.value != null ? String(ap.qty_rule.value) : '1');
  const [phaseTemplate, setPhaseTemplate] = useState<string>(ap.phase_template || presetName);
  const [planPresetId, setPlanPresetId] = useState<string>(ap.plan_preset_id || '__none__');
  const [unit, setUnit] = useState<string>(ap.billing?.unit || initialUnit || 'unit');
  const [taxPct, setTaxPct] = useState<string>(
    ap.billing?.tax_pct != null ? String(ap.billing.tax_pct) : (initialTaxRate != null ? String(initialTaxRate) : '0')
  );
  const [isTemplate, setIsTemplate] = useState<boolean>(!!ap.is_template);
  const [unitsFollowTeeth, setUnitsFollowTeeth] = useState<boolean>(!!ap.units_follow_teeth);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    // refresh state when opened against a different preset
    const a = (initialAppliesTo || {}) as any;
    setCode(a.code || '');
    setGroup(a.group || 'other');
    setSubcategory(a.subcategory || '');
    setRequiresChart(!!a.requires_chart);
    setRequiresArch(!!a.requires_arch);
    setTabs(Array.isArray(a.param_tabs) && a.param_tabs.length ? a.param_tabs : ['clinical', 'attachments']);
    setQtyKind(a.qty_rule?.kind || 'manual');
    setQtyValue(a.qty_rule?.value != null ? String(a.qty_rule.value) : '1');
    setPhaseTemplate(a.phase_template || presetName);
    setPlanPresetId(a.plan_preset_id || '__none__');
    setUnit(a.billing?.unit || initialUnit || 'unit');
    setTaxPct(a.billing?.tax_pct != null ? String(a.billing.tax_pct) : (initialTaxRate != null ? String(initialTaxRate) : '0'));
    setIsTemplate(!!a.is_template);
    setUnitsFollowTeeth(!!a.units_follow_teeth);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, presetId]);

  const toggleTab = (t: string) => {
    setTabs(prev => prev.includes(t) ? prev.filter(x => x !== t) : [...prev, t]);
  };

  const save = async () => {
    setSaving(true);
    const appliesTo = {
      code: code.trim() || presetId,
      group,
      subcategory: subcategory.trim() || presetName,
      requires_chart: requiresChart,
      requires_arch: requiresArch,
      param_tabs: tabs.length ? tabs : ['clinical', 'attachments'],
      qty_rule: qtyKind === 'fixed'
        ? { kind: 'fixed', value: Math.max(1, parseInt(qtyValue || '1', 10) || 1) }
        : { kind: qtyKind },
      phase_template: phaseTemplate.trim() || presetName,
      plan_preset_id: planPresetId === '__none__' ? null : planPresetId,
      billing: {
        unit: unit.trim() || 'unit',
        tax_pct: Math.max(0, parseFloat(taxPct || '0') || 0),
      },
      is_template: isTemplate,
      units_follow_teeth: unitsFollowTeeth,
    };

    const { error } = await supabase
      .from('presets')
      .update({
        applies_to: appliesTo,
        subcategory: appliesTo.subcategory,
        unit: appliesTo.billing.unit,
        tax_rate: appliesTo.billing.tax_pct,
      })
      .eq('id', presetId);

    setSaving(false);
    if (error) {
      toast.error(`Failed to save: ${error.message}`);
      return;
    }
    toast.success('Item spec updated');
    onSaved?.();
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Item Spec — {presetName}</DialogTitle>
          <p className="text-xs text-muted-foreground">
            Rules that drive how this service renders in case requests, converts to phases, and bills.
          </p>
        </DialogHeader>

        <div className="space-y-4 py-2">
          {/* Identity */}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-xs">Item code</Label>
              <Input value={code} onChange={e => setCode(e.target.value)} placeholder="ALIGNERS_FULL" />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Group</Label>
              <Select value={group} onValueChange={setGroup}>
                <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {GROUPS.map(g => <SelectItem key={g} value={g}>{g}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1 col-span-2">
              <Label className="text-xs">Subcategory (display)</Label>
              <Input value={subcategory} onChange={e => setSubcategory(e.target.value)} placeholder="Aligners / Crown & Bridge / Diagnostics…" />
            </div>
          </div>

          {/* Form behaviour */}
          <div className="border-t border-border/40 pt-3 space-y-3">
            <div className="text-xs font-medium text-muted-foreground">Form behaviour</div>
            <div className="flex items-center justify-between">
              <Label className="text-sm">Requires tooth chart</Label>
              <Switch checked={requiresChart} onCheckedChange={setRequiresChart} />
            </div>
            <div className="flex items-center justify-between">
              <Label className="text-sm">Requires arch selector (Upper / Lower / Both)</Label>
              <Switch checked={requiresArch} onCheckedChange={setRequiresArch} />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Parameter tabs (rendered in this order)</Label>
              <div className="flex flex-wrap gap-1.5">
                {ALL_TABS.map(t => (
                  <Badge
                    key={t}
                    variant={tabs.includes(t) ? 'default' : 'outline'}
                    className="cursor-pointer capitalize"
                    onClick={() => toggleTab(t)}
                  >
                    {t}
                  </Badge>
                ))}
              </div>
              <p className="text-[10px] text-muted-foreground">Click to toggle. "chart" is auto-shown when chart is required, even if not selected here.</p>
            </div>
          </div>

          {/* Quantity */}
          <div className="border-t border-border/40 pt-3 space-y-3">
            <div className="text-xs font-medium text-muted-foreground">Quantity rule</div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs">Derive qty from…</Label>
                <Select value={qtyKind} onValueChange={setQtyKind}>
                  <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {QTY_RULES.map(r => <SelectItem key={r} value={r}>{r}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              {qtyKind === 'fixed' && (
                <div className="space-y-1">
                  <Label className="text-xs">Fixed value</Label>
                  <Input type="number" min={1} value={qtyValue} onChange={e => setQtyValue(e.target.value)} />
                </div>
              )}
            </div>
            <p className="text-[10px] text-muted-foreground">
              <strong>arch_count</strong>: 1 per selected arch (both = 2). <strong>tooth_count</strong>: per selected tooth.
              <strong> manual</strong>: user-entered. <strong>fixed</strong>: always the value above.
            </p>
            <div className="flex items-center justify-between border-t border-border/40 pt-3">
              <div>
                <Label className="text-sm">Units follow tooth selection</Label>
                <p className="text-[10px] text-muted-foreground max-w-md">
                  When ON, the item's qty auto-tracks the number of teeth tagged for it on the Palmer chart.
                  Use for Crown / Veneer / Inlay / Implant. Leave OFF for Aligner / Retainer / Splint where qty is per arch.
                </p>
              </div>
              <Switch checked={unitsFollowTeeth} onCheckedChange={setUnitsFollowTeeth} />
            </div>
          </div>

          {/* Conversion */}
          <div className="border-t border-border/40 pt-3 space-y-3">
            <div className="text-xs font-medium text-muted-foreground">On acceptance (Case → Workbench)</div>
            <div className="space-y-1">
              <Label className="text-xs">Phase name template</Label>
              <Input value={phaseTemplate} onChange={e => setPhaseTemplate(e.target.value)} placeholder="Phase 1 — Aligner Therapy" />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Hydrate plan from preset</Label>
              <SearchableSelect
                value={planPresetId}
                onValueChange={setPlanPresetId}
                className="h-9"
                placeholder="None"
                searchPlaceholder="Search plan presets…"
                options={[{ value: '__none__', label: 'None' }, ...planPresets.map(p => ({ value: p.id, label: p.name }))]}
              />
            </div>
          </div>

          {/* Billing */}
          <div className="border-t border-border/40 pt-3 space-y-3">
            <div className="text-xs font-medium text-muted-foreground">Billing</div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs">Unit label</Label>
                <Input value={unit} onChange={e => setUnit(e.target.value)} placeholder="per arch" />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Tax %</Label>
                <Input type="number" min={0} step={0.01} value={taxPct} onChange={e => setTaxPct(e.target.value)} />
              </div>
            </div>
          </div>

          {/* Template flag */}
          <div className="border-t border-border/40 pt-3 flex items-center justify-between">
            <div>
              <Label className="text-sm">Is multi-service template</Label>
              <p className="text-[10px] text-muted-foreground">When true, picking this preset expands into multiple items.</p>
            </div>
            <Switch checked={isTemplate} onCheckedChange={setIsTemplate} />
          </div>
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={save} disabled={saving} className="gap-1">
            <Save className="w-3 h-3" /> {saving ? 'Saving…' : 'Save spec'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
