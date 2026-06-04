/**
 * Item Spec helpers — single source of truth for rules-driven Case Request items.
 *
 * Each `presets` row of `category='request_type'` carries a spec in `applies_to`
 * (jsonb). This module exposes a typed reader with safe defaults so the UI,
 * billing logic, and conversion logic can branch off the same shape without
 * sprinkling `?? defaults` everywhere.
 *
 * See migration 20260422151724 for the canonical seed of 30 specs.
 */
import type { Preset } from '@/types';

export type QtyRuleKind = 'arch_count' | 'tooth_count' | 'manual' | 'fixed';

export interface QtyRule {
  kind: QtyRuleKind;
  /** Used when `kind === 'fixed'`. */
  value?: number;
}

export interface ItemBillingRule {
  unit?: string;
  tax_pct?: number;
}

export interface ItemSpec {
  /** Stable code (e.g. "ALIGNERS_FULL"). Falls back to preset.id. */
  code: string;
  /** Top-level grouping ("orthodontic" | "dental_lab" | "diagnostic" | "other"). */
  group: string;
  /** Display subcategory (mirrors preset.subcategory). */
  subcategory: string;
  /** Whether the per-item Chart tab is shown. */
  requires_chart: boolean;
  /** Whether the Upper / Lower / Both arch selector is shown. */
  requires_arch: boolean;
  /** Tabs to render in the per-item editor (in order). */
  param_tabs: string[];
  /** Quantity derivation strategy. */
  qty_rule: QtyRule;
  /** Phase name applied on conversion (fallback: preset.name). */
  phase_template: string;
  /** Optional plan_preset id to hydrate plan sections from on conversion. */
  plan_preset_id?: string | null;
  /** Billing-line metadata (unit + tax). */
  billing: ItemBillingRule;
  /** True when this row is a multi-service template, not a service. */
  is_template: boolean;
  /**
   * When true, qty auto-tracks the count of teeth tagged for this item on the
   * shared Palmer chart. When false, chart selections never change qty
   * (qty stays under arch_count / fixed / manual).
   * Restorative services (Crown, Veneer, Inlay, Implant) ship `true`;
   * arch-based services (Aligner, Retainer, Splint) ship `false`.
   */
  units_follow_teeth: boolean;
}

const DEFAULT_TABS = ['clinical', 'attachments'];

/** Read a spec off a preset, applying safe defaults so callers never crash. */
export function getItemSpec(preset: Preset | null | undefined): ItemSpec {
  const rawAp = (preset as any)?.applies_to;
  const ap = rawAp && typeof rawAp === 'object' && !Array.isArray(rawAp) ? rawAp : {};
  const subcategory = (preset as any)?.subcategory || ap.subcategory || 'Other services';
  const tabs = Array.isArray(ap.param_tabs) && ap.param_tabs.length > 0 ? ap.param_tabs.map(String) : DEFAULT_TABS;
  const qty = (ap.qty_rule && typeof ap.qty_rule === 'object') ? ap.qty_rule : { kind: 'manual' };
  return {
    code: String(ap.code || preset?.id || 'UNSPECIFIED'),
    group: String(ap.group || 'other'),
    subcategory: String(subcategory),
    requires_chart: !!ap.requires_chart,
    requires_arch: !!ap.requires_arch,
    param_tabs: tabs,
    qty_rule: { kind: (qty.kind as QtyRuleKind) || 'manual', value: typeof qty.value === 'number' ? qty.value : undefined },
    phase_template: String(ap.phase_template || preset?.name || 'Phase 1'),
    plan_preset_id: ap.plan_preset_id ?? null,
    billing: {
      unit: ap.billing?.unit || preset?.unit || 'unit',
      tax_pct: typeof ap.billing?.tax_pct === 'number' ? ap.billing.tax_pct : (preset?.tax_rate ?? 0),
    },
    is_template: !!ap.is_template,
    units_follow_teeth: !!ap.units_follow_teeth,
  };
}

/**
 * Derive qty from a spec given the current arch and tooth selection.
 * Returns null when the rule is `manual` (caller should keep user-entered qty).
 */
export function deriveQty(spec: ItemSpec, archScope: string | null, toothCount: number): number | null {
  switch (spec.qty_rule.kind) {
    case 'arch_count':
      if (archScope === 'both') return 2;
      if (archScope === 'upper' || archScope === 'lower') return 1;
      return 1;
    case 'tooth_count':
      return Math.max(1, toothCount);
    case 'fixed':
      return Math.max(1, spec.qty_rule.value ?? 1);
    case 'manual':
    default:
      return null;
  }
}

/** Filter preset.fields by tab name; treats missing `tab` as the first tab. */
export function getFieldsForTab(preset: Preset | null | undefined, tab: string, allTabs: string[]): any[] {
  const rawFields = (preset as any)?.fields;
  const fields = Array.isArray(rawFields) ? rawFields : [];
  const fallbackTab = Array.isArray(allTabs) ? allTabs[0] : undefined;
  return fields.filter((f) => {
    if (!f || typeof f !== 'object') return false;
    const t = (f.tab || fallbackTab || 'clinical').toString().toLowerCase();
    return t === tab.toLowerCase();
  });
}

/** Pretty label for a tab key (e.g. "clinical" → "Clinical"). */
export function tabLabel(tab: string): string {
  if (!tab) return '';
  if (tab.toLowerCase() === 'chart') return 'Chart';
  return tab.charAt(0).toUpperCase() + tab.slice(1);
}
