import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';

const state = vi.hoisted(() => ({
  sellerId: 'seller-org' as string | null,
  inserts: [] as Array<Record<string, unknown>>,
  seller: { id: 'seller-org', name: 'Lab', legal_name: 'Lab Legal Ltd', billing_address: 'Lab address',
    invoice_prefix: 'LAB', invoice_footer: '', tax_identifier: 'LAB-TAX', archived_at: null },
}));

vi.mock('@/integrations/supabase/client.server', () => ({ supabaseAdmin: {
  from: (table: string) => {
    let inserted: Record<string, unknown> | null = null;
    const query = {
      select: () => query, eq: () => query, order: () => query, limit: () => query,
      insert: (row: Record<string, unknown>) => { inserted = row; state.inserts.push(row); return query; },
      maybeSingle: async () => ({ data: table === 'app_settings' ? { value: state.sellerId }
        : table === 'organisations' ? state.seller : { display_name: 'Clinic buyer', email: 'buyer@example.test' }, error: null }),
      single: async () => ({ data: { id: 'estimate-id', invoice_number: inserted?.invoice_number }, error: null }),
    };
    return query;
  },
  rpc: async () => ({ data: 'EST-2026-0001', error: null }),
} }));
vi.mock('@/lib/shop-pricing.server', () => ({ priceBasket: async () => ({ lines: [{ qty: 1, unit_price: 10 }], grandTotal: 10 }) }));
vi.mock('@/lib/request-notify.server', () => ({ notifyRequestParties: async () => undefined }));
import { handleShopOrder } from './shop-order.server';

const caller = { rpc: async (name: string) => ({ data: name === 'has_permission' ? true : ['buyer-org'], error: null }) } as unknown as SupabaseClient;
const input = { items: [{ product_id: 'product', qty: 1 }], org_id: 'buyer-org' };

beforeEach(() => { state.sellerId = 'seller-org'; state.inserts = []; });
describe('Shop seller is enforced on the real order writer', () => {
  it('saves the selected seller even when the shopper belongs to a different buyer org', async () => {
    await handleShopOrder(input, { userId: 'buyer-user', supabase: caller });
    expect(state.inserts).toHaveLength(1);
    expect(state.inserts[0]).toMatchObject({ issuer_org_id: 'seller-org', merchant_details: {
      name: 'Lab Legal Ltd', address: 'Lab address', invoice_prefix: 'LAB',
    }, amount_usd: 10, currency_local: 'USD', exchange_rate: 1 });
  });
  it('creates no estimate when the seller has not been selected', async () => {
    state.sellerId = null;
    await expect(handleShopOrder(input, { userId: 'buyer-user', supabase: caller })).rejects.toThrow();
    expect(state.inserts).toHaveLength(0);
  });
});