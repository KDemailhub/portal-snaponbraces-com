import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  products: [] as Array<Record<string, unknown>>,
  variants: [] as Array<Record<string, unknown>>,
}));
vi.mock('@/integrations/supabase/client.server', () => ({
  supabaseAdmin: {
    from: (table: string) => {
      let rows = [...(table === 'products' ? state.products : state.variants)];
      const q = {
        select: () => q,
        in: (key: string, ids: string[]) => { rows = rows.filter(r => ids.includes(String(r[key]))); return q; },
        eq: (key: string, value: unknown) => { rows = rows.filter(r => r[key] === value); return q; },
        or: () => { rows = rows.filter(r => !Array.isArray(r.visible_org_ids) || r.visible_org_ids.length === 0); return q; },
        limit: () => q,
        then: (resolve: (value: unknown) => unknown) => Promise.resolve({ data: rows, error: null }).then(resolve),
      };
      return q;
    },
  },
}));
import { priceBasket } from './shop-pricing.server';

beforeEach(() => {
  state.products = [{ id: 'product', name: 'Material', is_active: true, base_price: 10, freight_per_unit: 0 }];
  state.variants = [];
});
describe('Shop product availability', () => {
  it('does not price an organisation-restricted item through a public link', async () => {
    state.products[0].visible_org_ids = ['clinic-a'];
    await expect(priceBasket([{ product_id: 'product', qty: 1 }])).rejects.toThrow('item_unavailable');
  });
  it('allows a global item through a public link', async () => {
    const result = await priceBasket([{ product_id: 'product', qty: 2 }]);
    expect(result.grandTotal).toBe(20);
  });
  it('rejects a variant belonging to another product', async () => {
    state.variants = [{ id: 'variant', product_id: 'other', name: 'Other', is_active: true, price_override: 1 }];
    await expect(priceBasket([{ product_id: 'product', variant_id: 'variant', qty: 1 }])).rejects.toThrow('item_unavailable');
  });
});