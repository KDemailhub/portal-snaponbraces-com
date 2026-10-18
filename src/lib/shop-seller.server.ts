import type { SupabaseClient } from '@supabase/supabase-js';
import { shopSellerSnapshot, type ShopSellerOrganisation } from './shop-seller';

/** Privileged read after ordering permission or a valid Shop token was verified. */
export async function resolveShopSeller(reader: SupabaseClient) {
  const { data: setting, error } = await reader.from('app_settings')
    .select('value').eq('key', 'shop_seller_org_id').maybeSingle();
  if (error) throw new Error('Could not read the Shop seller configuration.');
  const id = typeof setting?.value === 'string' ? setting.value : '';
  if (!id) return shopSellerSnapshot(null);
  const { data: org, error: orgError } = await reader.from('organisations')
    .select('id, name, legal_name, billing_address, tax_identifier, invoice_prefix, invoice_footer, archived_at')
    .eq('id', id).maybeSingle();
  if (orgError) throw new Error('Could not read the Shop seller billing details.');
  return shopSellerSnapshot(org as ShopSellerOrganisation | null);
}