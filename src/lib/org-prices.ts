/**
 * Organisation procedure prices.
 *
 * One rule: a project's clinic organisation may override the app-wide price
 * of a catalogue item; with no override the app-wide price is used.
 * Procedure fees are stored in USD, so an override in the clinic's own
 * currency is converted (1 USD = N local) before it is prefilled. The rate
 * that counts is still the one frozen on the invoice when it is saved.
 */
import { supabase } from '@/integrations/supabase/client';
import { BASE_CURRENCY, convertToBase, getCurrencySettings, getDefaultFx, round2 } from '@/lib/money';
import { getLiveFxRates } from '@/lib/fx-rates.functions';

export type ResolvedPrice = { usd: number; local: number; currency: string; source: 'organisation' | 'standard' };

/** Pure: org override wins, otherwise the standard price; convert to USD. */
export function pickPrice(
  standardUsd: number | null | undefined,
  override: { unit_price: number; currency: string } | null | undefined,
  rateFor: (currency: string) => number,
): ResolvedPrice {
  if (override) {
    const cur = (override.currency || BASE_CURRENCY).toUpperCase();
    const local = Number(override.unit_price) || 0;
    const usd = cur === BASE_CURRENCY ? local : round2(convertToBase(local, rateFor(cur)));
    return { usd, local, currency: cur, source: 'organisation' };
  }
  const usd = Number(standardUsd ?? 0) || 0;
  return { usd, local: usd, currency: BASE_CURRENCY, source: 'standard' };
}

/** Overrides active for the organisation of this project (empty when none). */
export async function loadProjectPriceOverrides(patientId: string | null | undefined) {
  const map = new Map<string, { unit_price: number; currency: string }>();
  if (!patientId) return map;
  const { data: orgId } = await supabase.rpc('project_org_id', { _patient: patientId });
  if (!orgId) return map;
  const { data } = await supabase
    .from('org_procedure_prices')
    .select('preset_id, unit_price, currency')
    .eq('org_id', orgId as string)
    .eq('is_active', true)
    .limit(2000);
  for (const r of data ?? []) map.set(r.preset_id, { unit_price: Number(r.unit_price), currency: r.currency });
  return map;
}

/** Rate lookup: live market rate, else workspace fallback. */
export async function loadRateLookup(): Promise<(c: string) => number> {
  const [live, settings] = await Promise.all([getLiveFxRates().catch(() => null), getCurrencySettings()]);
  return (c: string) => {
    const r = live?.rates?.[c];
    return r && r > 0 ? r : getDefaultFx(c, settings);
  };
}

/** Replace unit_price on each preset with the project's effective USD price. */
export async function applyProjectPrices<T extends { id: string; unit_price: number | null }>(
  patientId: string | null | undefined,
  presets: T[],
): Promise<(T & { price_source?: 'organisation' | 'standard' })[]> {
  const overrides = await loadProjectPriceOverrides(patientId);
  if (overrides.size === 0) return presets;
  const rateFor = await loadRateLookup();
  return presets.map((p) => {
    const o = overrides.get(p.id);
    if (!o) return p;
    const r = pickPrice(p.unit_price, o, rateFor);
    return { ...p, unit_price: r.usd, price_source: r.source };
  });
}
