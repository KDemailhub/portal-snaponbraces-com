/**
 * shop-pricing — the single server-side price authority for the storefront.
 *
 * Both the signed-in Shop basket and the external browse-by-link basket price
 * through here, so an amount can never differ between the two doors, and a
 * client can never dictate one: only product/variant ids and quantities cross
 * the wire.
 */
import { supabaseAdmin } from '@/integrations/supabase/client.server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { indexOrgPrices, shopUnitPrice, type OrgPriceIndex, type OrgProductPrice } from '@/lib/shop-org-prices';

export interface BasketItem {
  product_id: string;
  variant_id?: string | null;
  qty: number;
}

export interface PricedLine {
  id: string;
  product_id: string;
  variant_id: string | null;
  name: string;
  description: string | null;
  qty: number;
  unit_price: number;
  freight_per_unit: number;
  tax_rate: number;
  images: string[];
  optional: boolean;
  selected: boolean;
}

/** Sum of the product's declared tax percentages (exclusive rates). */
export function taxPercentFor(taxRule: unknown): number {
  const rule = (taxRule ?? {}) as { mode?: string; rates?: Array<{ percent?: number }> };
  if (!Array.isArray(rule.rates)) return 0;
  if (rule.mode === 'inclusive') return 0;
  return rule.rates.reduce((sum, r) => sum + (Number(r?.percent) || 0), 0);
}

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export async function priceBasket(items: BasketItem[], caller?: SupabaseClient, pricingOrgId?: string | null): Promise<{ lines: PricedLine[]; grandTotal: number }> {
  // Signed-in orders read as the caller (RLS); token-only links see global items only.
  const reader = caller ?? supabaseAdmin;
  const productIds = [...new Set(items.map((i) => i.product_id))];
  const variantIds = [...new Set(items.map((i) => i.variant_id).filter((v): v is string => !!v))];

  let productQuery = reader.from('products').select('*').in('id', productIds).eq('is_active', true).limit(productIds.length || 1);
  if (!caller) productQuery = productQuery.or('visible_org_ids.is.null,visible_org_ids.eq.{}');
  const [{ data: products, error: pe }, { data: variants, error: ve }] = await Promise.all([
    productQuery,
    variantIds.length
      ? reader.from('product_variants').select('*').in('id', variantIds).eq('is_active', true).limit(variantIds.length)
      : Promise.resolve({ data: [], error: null } as never),
  ]);
  if (pe) throw new Error(`catalogue_read_failed: ${pe.message}`);
  if (ve) throw new Error(`catalogue_read_failed: ${ve.message}`);

  // Organisation prices only for signed-in shoppers (read as the caller, so RLS limits them to their own org).
  let orgPrices: OrgPriceIndex | null = null;
  if (caller && pricingOrgId) {
    const { data: op, error: oe } = await caller.from('org_product_prices')
      .select('product_id, variant_id, unit_price, is_active').eq('org_id', pricingOrgId).in('product_id', productIds).limit(1000);
    if (oe) throw new Error(`catalogue_read_failed: ${oe.message}`);
    orgPrices = indexOrgPrices((op ?? []) as OrgProductPrice[]);
  }

  const productById = new Map((products ?? []).map((p) => [p.id as string, p]));
  const variantById = new Map((variants ?? []).map((v) => [v.id as string, v]));

  const lines: PricedLine[] = items.map((item) => {
    const product = productById.get(item.product_id);
    if (!product) throw new Error('item_unavailable');
    const variant = item.variant_id ? variantById.get(item.variant_id) : null;
    if (item.variant_id && (!variant || variant.product_id !== product.id)) throw new Error('item_unavailable');
    return {
      id: crypto.randomUUID(),
      product_id: product.id as string,
      variant_id: (variant?.id as string) ?? null,
      name: variant ? `${product.name} — ${variant.name}` : String(product.name),
      description: (product.description as string | null) ?? null,
      qty: item.qty,
      unit_price: shopUnitPrice({
        product_id: product.id as string, variant_id: (variant?.id as string) ?? null,
        base_price: product.base_price as number | null, price_override: (variant?.price_override as number | null) ?? null,
      }, orgPrices).unit_price,
      freight_per_unit: Number(variant?.freight_override ?? product.freight_per_unit ?? 0) || 0,
      tax_rate: taxPercentFor(product.tax_rule),
      images: Array.isArray(product.images) ? (product.images as string[]).slice(0, 4) : [],
      optional: true,
      selected: true,
    };
  });

  const totals = lines.reduce(
    (acc, l) => {
      const base = l.qty * l.unit_price;
      const freight = l.qty * l.freight_per_unit;
      acc.net += base + freight;
      acc.tax += (base + freight) * (l.tax_rate / 100);
      return acc;
    },
    { net: 0, tax: 0 },
  );

  return { lines, grandTotal: r2(r2(totals.net) + r2(totals.tax)) };
}
