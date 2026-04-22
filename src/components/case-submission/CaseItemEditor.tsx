/**
 * CaseItemEditor — per-item collapsible card driven entirely by an Item Spec.
 *
 * Renders dynamic tabs (Clinical / Technical / Chart / Attachments / …) based
 * on `preset.applies_to.param_tabs` and per-field `tab` assignments. The Chart
 * tab uses the canonical `<PalmerToothPicker>` so the dental-numbering
 * language matches Clinical Workflow.
 *
 * State is fully controlled by the parent (CaseSubmission) so multiple items
 * can coexist; this component is pure presentation + qty derivation.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { ChevronDown, Trash2, Copy, Minus, Plus } from 'lucide-react';
import PalmerToothPicker from '@/components/PalmerToothPicker';
import type { Preset } from '@/types';
import { deriveQty, getFieldsForTab, getItemSpec, tabLabel } from '@/lib/item-spec';
import { cn } from '@/lib/utils';

export interface CaseItemDraft {
  id: string;            // local row id
  presetId: string;
  itemCode: string;
  name: string;
  qty: number;
  rate: number;
  unit?: string;
  archScope: 'upper' | 'lower' | 'both' | null;
  toothSelection: string[];     // FDI codes
  parameters: Record<string, any>;
  notes: string;
  sortOrder: number;
}

interface Props {
  index: number;
  preset: Preset | null;
  item: CaseItemDraft;
  currency?: string;
  readOnly?: boolean;
  onChange: (id: string, patch: Partial<CaseItemDraft>) => void;
  onRemove: (id: string) => void;
  onDuplicate: (id: string) => void;
}

const ARCH_OPTIONS: { value: 'upper' | 'lower' | 'both'; label: string }[] = [
  { value: 'upper', label: 'Upper' },
  { value: 'lower', label: 'Lower' },
  { value: 'both', label: 'Both' },
];

const CaseItemEditor: React.FC<Props> = ({ index, preset, item, currency = 'USD', readOnly, onChange, onDuplicate, onRemove }) => {
  const spec = useMemo(() => getItemSpec(preset), [preset]);
  // Build the visible tabs: filter to ones that have content (chart always counts; arch handled separately)
  const visibleTabs = useMemo(() => {
    const wanted = [...spec.param_tabs];
    if (spec.requires_chart && !wanted.some((t) => t.toLowerCase() === 'chart')) wanted.push('chart');
    if (!wanted.some((t) => t.toLowerCase() === 'attachments')) wanted.push('attachments');
    // Strip tabs that have no fields (except chart/attachments which always render structural UI)
    return wanted.filter((t) => {
      const tk = t.toLowerCase();
      if (tk === 'chart') return spec.requires_chart;
      if (tk === 'attachments') return true; // attachments tab shows notes + per-item notes always
      return getFieldsForTab(preset, t, wanted).length > 0;
    });
  }, [preset, spec]);

  const [openTab, setOpenTab] = useState<string>(visibleTabs[0] || 'clinical');
  const [open, setOpen] = useState(true);

  useEffect(() => {
    if (!visibleTabs.includes(openTab)) setOpenTab(visibleTabs[0] || 'clinical');
  }, [visibleTabs, openTab]);

  // Auto-derive qty when arch / tooth selection / spec changes
  useEffect(() => {
    if (readOnly) return;
    const derived = deriveQty(spec, item.archScope, item.toothSelection.length);
    if (derived !== null && derived !== item.qty) {
      onChange(item.id, { qty: derived });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spec.qty_rule.kind, item.archScope, item.toothSelection.length]);

  const lineTotal = (item.qty || 0) * (item.rate || 0);
  const taxPct = spec.billing.tax_pct ?? 0;
  const taxAmt = lineTotal * (taxPct / 100);

  const setParam = (label: string, value: any) => {
    onChange(item.id, { parameters: { ...(item.parameters || {}), [label]: value } });
  };

  const renderField = (field: any) => {
    const v = item.parameters?.[field.label];
    if (field.type === 'radio' || field.type === 'dropdown') {
      return (
        <div key={field.id || field.label} className="space-y-1">
          <Label className="text-xs">{field.label}{field.required && ' *'}</Label>
          <Select value={v ?? ''} onValueChange={(val) => setParam(field.label, val)} disabled={readOnly}>
            <SelectTrigger className="h-8 text-xs"><SelectValue placeholder="Select..." /></SelectTrigger>
            <SelectContent>
              {(field.options || []).map((o: string) => <SelectItem key={o} value={o}>{o}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
      );
    }
    if (field.type === 'checkbox' && Array.isArray(field.options)) {
      const sel = Array.isArray(v) ? v : [];
      return (
        <div key={field.id || field.label} className="space-y-1">
          <Label className="text-xs">{field.label}</Label>
          <div className="flex flex-wrap gap-2">
            {field.options.map((o: string) => (
              <label key={o} className="flex items-center gap-1 text-xs">
                <input
                  type="checkbox"
                  checked={sel.includes(o)}
                  disabled={readOnly}
                  onChange={(e) => setParam(field.label, e.target.checked ? [...sel, o] : sel.filter((x: string) => x !== o))}
                />
                {o}
              </label>
            ))}
          </div>
        </div>
      );
    }
    if (field.type === 'textarea') {
      return (
        <div key={field.id || field.label} className="space-y-1">
          <Label className="text-xs">{field.label}{field.required && ' *'}</Label>
          <Textarea className="text-xs" rows={3} value={v ?? ''} disabled={readOnly} onChange={(e) => setParam(field.label, e.target.value)} />
        </div>
      );
    }
    return (
      <div key={field.id || field.label} className="space-y-1">
        <Label className="text-xs">{field.label}{field.required && ' *'}</Label>
        <Input className="h-8 text-xs" value={v ?? ''} disabled={readOnly} onChange={(e) => setParam(field.label, e.target.value)} />
      </div>
    );
  };

  return (
    <Card className="border-border/60 bg-card">
      <Collapsible open={open} onOpenChange={setOpen}>
        <div className="flex items-center gap-2 px-3 py-2 border-b border-border/40 bg-muted/20">
          <CollapsibleTrigger asChild>
            <Button variant="ghost" size="icon" className="h-6 w-6 shrink-0">
              <ChevronDown className={cn('h-3.5 w-3.5 transition-transform', !open && '-rotate-90')} />
            </Button>
          </CollapsibleTrigger>
          <Badge variant="secondary" className="text-[10px] h-5 shrink-0">#{index + 1}</Badge>
          <span className="font-medium text-sm truncate flex-1" title={item.name}>{item.name}</span>
          {spec.is_template && <Badge variant="outline" className="text-[9px] h-5">tpl</Badge>}
          <span className="text-[10px] text-muted-foreground hidden sm:inline shrink-0">{spec.code}</span>
          <Badge variant="outline" className="text-[10px] h-5 shrink-0">qty {item.qty}</Badge>
          <Badge variant="outline" className="text-[10px] h-5 shrink-0">{currency} {lineTotal.toFixed(2)}</Badge>
          {!readOnly && (
            <>
              <Button variant="ghost" size="icon" className="h-6 w-6" onClick={() => onDuplicate(item.id)} title="Duplicate">
                <Copy className="h-3 w-3" />
              </Button>
              <Button variant="ghost" size="icon" className="h-6 w-6 text-destructive" onClick={() => onRemove(item.id)} title="Remove">
                <Trash2 className="h-3 w-3" />
              </Button>
            </>
          )}
        </div>

        <CollapsibleContent>
          <CardContent className="p-3 space-y-3">
            {/* Arch + qty/rate strip */}
            <div className="flex flex-wrap items-end gap-3">
              {spec.requires_arch && (
                <div className="space-y-1">
                  <Label className="text-[10px] uppercase tracking-wider text-muted-foreground">Arch</Label>
                  <div className="flex gap-1">
                    {ARCH_OPTIONS.map((a) => (
                      <Button
                        key={a.value}
                        type="button" size="sm" variant={item.archScope === a.value ? 'default' : 'outline'}
                        className="h-7 text-[11px] px-2"
                        disabled={readOnly}
                        onClick={() => onChange(item.id, { archScope: item.archScope === a.value ? null : a.value })}
                      >
                        {a.label}
                      </Button>
                    ))}
                  </div>
                </div>
              )}
              <div className="space-y-1">
                <Label className="text-[10px] uppercase tracking-wider text-muted-foreground">Qty</Label>
                <div className="flex items-center gap-1">
                  <Button
                    type="button" size="icon" variant="outline" className="h-7 w-7"
                    disabled={readOnly || spec.qty_rule.kind !== 'manual'}
                    onClick={() => onChange(item.id, { qty: Math.max(1, (item.qty || 1) - 1) })}
                  ><Minus className="h-3 w-3" /></Button>
                  <Input
                    type="number" min={1}
                    className="h-7 w-14 text-xs text-center px-1"
                    disabled={readOnly || spec.qty_rule.kind !== 'manual'}
                    value={item.qty}
                    onChange={(e) => onChange(item.id, { qty: parseInt(e.target.value) || 1 })}
                  />
                  <Button
                    type="button" size="icon" variant="outline" className="h-7 w-7"
                    disabled={readOnly || spec.qty_rule.kind !== 'manual'}
                    onClick={() => onChange(item.id, { qty: (item.qty || 1) + 1 })}
                  ><Plus className="h-3 w-3" /></Button>
                </div>
                {spec.qty_rule.kind !== 'manual' && (
                  <span className="text-[9px] text-muted-foreground italic">auto: {spec.qty_rule.kind.replace('_', ' ')}</span>
                )}
              </div>
              <div className="space-y-1">
                <Label className="text-[10px] uppercase tracking-wider text-muted-foreground">Rate ({currency})</Label>
                <Input
                  type="number" min={0}
                  className="h-7 w-24 text-xs"
                  disabled={readOnly}
                  value={item.rate}
                  onChange={(e) => onChange(item.id, { rate: parseFloat(e.target.value) || 0 })}
                />
              </div>
              <div className="space-y-1 ml-auto text-right">
                <Label className="text-[10px] uppercase tracking-wider text-muted-foreground">Line</Label>
                <div className="text-sm font-semibold tabular-nums">
                  {currency} {lineTotal.toFixed(2)}
                  {taxPct > 0 && (
                    <span className="ml-1 text-[10px] text-muted-foreground">+{taxPct}% tax</span>
                  )}
                </div>
              </div>
            </div>

            {visibleTabs.length > 0 && (
              <Tabs value={openTab} onValueChange={setOpenTab}>
                <TabsList className="h-8 w-full justify-start flex-wrap">
                  {visibleTabs.map((t) => (
                    <TabsTrigger key={t} value={t} className="text-[11px] h-6 px-2">{tabLabel(t)}</TabsTrigger>
                  ))}
                </TabsList>

                {visibleTabs.map((t) => {
                  const tk = t.toLowerCase();
                  if (tk === 'chart') {
                    const selectedSet = new Set(item.toothSelection);
                    return (
                      <TabsContent key={t} value={t} className="pt-2">
                        <PalmerToothPicker
                          selected={selectedSet}
                          onChange={(next) => onChange(item.id, { toothSelection: Array.from(next) })}
                          readOnly={readOnly}
                        />
                        <p className="text-[10px] text-muted-foreground mt-1">
                          Same Palmer chart used in Clinical Workflow. Selection persists per item.
                        </p>
                      </TabsContent>
                    );
                  }
                  if (tk === 'attachments') {
                    return (
                      <TabsContent key={t} value={t} className="pt-2 space-y-2">
                        <div className="space-y-1">
                          <Label className="text-xs">Item notes</Label>
                          <Textarea
                            rows={3} className="text-xs"
                            placeholder="Optional notes specific to this item…"
                            disabled={readOnly}
                            value={item.notes}
                            onChange={(e) => onChange(item.id, { notes: e.target.value })}
                          />
                        </div>
                        <p className="text-[10px] text-muted-foreground italic">
                          Use the page-level Attachments section to upload files for the whole case request.
                        </p>
                      </TabsContent>
                    );
                  }
                  const fields = getFieldsForTab(preset, t, visibleTabs);
                  return (
                    <TabsContent key={t} value={t} className="pt-2 space-y-2">
                      {fields.length === 0 ? (
                        <p className="text-[10px] text-muted-foreground italic">No fields configured for this tab.</p>
                      ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">{fields.map(renderField)}</div>
                      )}
                    </TabsContent>
                  );
                })}
              </Tabs>
            )}
          </CardContent>
        </CollapsibleContent>
      </Collapsible>
    </Card>
  );
};

export default CaseItemEditor;
