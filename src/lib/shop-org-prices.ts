/**
 * Organisation Shop prices — what a given clinic pays for a catalogue item.
 * Order of precedence: variant-specific org price, then product-level org
 * price, then the catalogue price (variant override, then base price).
 * Shared by the server price authority and the Shop screen so the two agree.
 */
export interface OrgProductPrice { product_id: string; variant_id: string | null; unit_price: number; is_active?: boolean }

export type OrgPriceIndex = Map<string, number>;

const key = (productId: string, variantId: string | null | undefined) => `${productId}:${variantId ?? ''}`;

export function indexOrgPrices(rows: OrgProductPrice[]): OrgPriceIndex {
  const m: OrgPriceIndex = new Map();
  for (const r of rows) if (r.is_active !== false) m.set(key(r.product_id, r.variant_id), Number(r.unit_price));
  return m;
}

export function shopUnitPrice(
  catalogue: { product_id: string; variant_id?: string | null; base_price?: number | null; price_override?: number | null },
  orgPrices?: OrgPriceIndex | null,
): { unit_price: number; source: 'organisation' | 'standard' } {
  if (orgPrices) {
    const v = catalogue.variant_id ? orgPrices.get(key(catalogue.product_id, catalogue.variant_id)) : undefined;
    if (v !== undefined) return { unit_price: v, source: 'organisation' };
    const p = orgPrices.get(key(catalogue.product_id, null));
    if (p !== undefined) return { unit_price: p, source: 'organisation' };
  }
  return { unit_price: Number(catalogue.price_override ?? catalogue.base_price ?? 0) || 0, source: 'standard' };
}

/** Which organisation's prices apply: the one chosen if the shopper belongs to it, else their only one, else none. */
export function pricingOrgFor(memberOrgIds: string[], chosen?: string | null): string | null {
  if (chosen && memberOrgIds.includes(chosen)) return chosen;
  return memberOrgIds.length === 1 ? memberOrgIds[0] : null;
}
