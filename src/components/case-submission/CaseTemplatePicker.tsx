/**
 * CaseTemplatePicker — one-click hydration of a full case-request from a
 * `plan_preset` row whose `applies_to.is_template === true`.
 *
 * Manifest shape (stored in `presets.applies_to`):
 *   {
 *     is_template: true,
 *     service_keys: [{ name: "Aligners", qty: 1 }, ...],
 *     arch_scope: "upper" | "lower" | "both",
 *     billing: { discount_pct: 0, tax_pct: 18 }
 *   }
 *
 * Selecting a template resolves each service_keys[].name to a `request_type`
 * preset and emits the resolved bundle to the parent. Pure presentation —
 * the parent (CaseSubmission) owns all state mutation.
 */
import React, { useMemo } from 'react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, DropdownMenuLabel, DropdownMenuSeparator } from '@/components/ui/dropdown-menu';
import { LayoutTemplate, Sparkles } from 'lucide-react';
import type { Preset } from '@/types';

export interface TemplateApply {
  /** Resolved service rows: { presetId, name, qty, fee } — ready to merge into `selectedRequestTypes`. */
  services: { presetId: string; name: string; qty: number; fee: number }[];
  /** Optional billing overrides from manifest. */
  discountPct?: number;
  taxPct?: number;
  /** Template name (for toast). */
  templateName: string;
}

interface Props {
  presets: Preset[];
  onApply: (applied: TemplateApply) => void;
  disabled?: boolean;
}

const CaseTemplatePicker: React.FC<Props> = ({ presets, onApply, disabled }) => {
  const templates = useMemo(
    () => presets.filter(
      (p) => p.category === 'plan_preset' && (p as any).applies_to?.is_template === true,
    ),
    [presets],
  );

  const requestTypeByName = useMemo(() => {
    const map = new Map<string, Preset>();
    presets
      .filter((p) => p.category === 'request_type')
      .forEach((p) => map.set(p.name.toLowerCase().trim(), p));
    return map;
  }, [presets]);

  const handleApply = (template: Preset) => {
    const manifest = (template as any).applies_to as
      | { service_keys?: { name: string; qty?: number }[]; billing?: { discount_pct?: number; tax_pct?: number } }
      | undefined;
    const keys = manifest?.service_keys || [];
    const services = keys
      .map((k) => {
        const p = requestTypeByName.get(k.name.toLowerCase().trim());
        if (!p) return null;
        return {
          presetId: p.id,
          name: p.name,
          qty: k.qty || 1,
          fee: p.unit_price ?? p.fee_usd ?? 0,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    onApply({
      services,
      discountPct: manifest?.billing?.discount_pct,
      taxPct: manifest?.billing?.tax_pct,
      templateName: template.name.replace(/^Template:\s*/i, ''),
    });
  };

  if (templates.length === 0) return null;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          className="h-8 gap-1.5 text-xs border-primary/40 hover:bg-primary/5"
          disabled={disabled}
        >
          <LayoutTemplate className="w-3.5 h-3.5 text-primary" />
          <span>Load Template</span>
          <Badge variant="secondary" className="h-4 px-1 text-[9px]">{templates.length}</Badge>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-72">
        <DropdownMenuLabel className="flex items-center gap-1.5 text-xs">
          <Sparkles className="w-3 h-3 text-primary" />
          Quick-start templates
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {templates.map((t) => {
          const manifest = (t as any).applies_to as { service_keys?: { name: string }[]; arch_scope?: string } | undefined;
          const services = manifest?.service_keys || [];
          return (
            <DropdownMenuItem
              key={t.id}
              className="flex flex-col items-start gap-1 cursor-pointer py-2"
              onClick={() => handleApply(t)}
            >
              <div className="font-medium text-xs">{t.name.replace(/^Template:\s*/i, '')}</div>
              {t.description && (
                <div className="text-[10px] text-muted-foreground leading-tight">{t.description}</div>
              )}
              <div className="flex flex-wrap gap-1 pt-1">
                {services.slice(0, 4).map((s, i) => (
                  <Badge key={i} variant="outline" className="text-[9px] h-4 px-1">{s.name}</Badge>
                ))}
                {manifest?.arch_scope && (
                  <Badge variant="secondary" className="text-[9px] h-4 px-1 capitalize">{manifest.arch_scope}</Badge>
                )}
              </div>
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

export default CaseTemplatePicker;
