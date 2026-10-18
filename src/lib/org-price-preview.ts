/** Display-only quotes; billing still resolves and freezes FX at save time. */
export function previewOrgPrice(standardUsd: number | null, override: { unit_price: number; currency: string } | null, currency: string, rate: number | null) {
  if (override) {
    if (!Number.isFinite(override.unit_price) || override.unit_price < 0) return null;
    return { amount: override.unit_price, currency: override.currency, source: 'organisation' as const };
  }
  if (standardUsd === null || !Number.isFinite(standardUsd) || standardUsd < 0) return null;
  if (currency !== 'USD' && (rate === null || !Number.isFinite(rate) || rate <= 0)) return null;
  return { amount: Math.round((standardUsd * (currency === 'USD' ? 1 : Number(rate)) + Number.EPSILON) * 100) / 100, currency, source: 'standard' as const };
}

export function previewRate(currency: string, rates: Record<string, number> | undefined): number | null {
  if (currency === 'USD') return 1;
  const value = rates?.[currency];
  return value !== undefined && Number.isFinite(value) && value > 0 ? value : null;
}