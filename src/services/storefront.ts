/**
 * Storefront service — CRUD for product_categories, products, product_variants.
 *
 * Kept separate from the clinical Catalogue (`presets`, `inventory_items`) so
 * sellable products can grow their own attributes (images, freight, variants,
 * dynamic estimates) without touching the clinical schema. Variants may
 * optionally link to an existing `inventory_items` row so stock decrement on
 * a final invoice flows through the existing `inventory_transactions` ledger.
 */
import { supabase } from '@/integrations/supabase/client';

export interface ProductCategory {
  id: string;
  parent_id: string | null;
  name: string;
  slug: string | null;
  sort_order: number;
  is_active: boolean;
  image_url: string | null;
}

export interface Product {
  id: string;
  category_id: string | null;
  name: string;
  description: string | null;
  kind: 'physical' | 'service';
  base_price: number;
  freight_per_unit: number;
  tax_rule: { mode: 'inclusive' | 'exclusive'; rates: Array<{ label: string; percent: number }> };
  images: string[];
  is_active: boolean;
  sort_order: number;
  visible_org_ids?: string[] | null;
}

export interface ProductVariant {
  id: string;
  product_id: string;
  name: string;
  attributes: Record<string, string>;
  price_override: number | null;
  freight_override: number | null;
  sku: string | null;
  stock_qty: number | null;
  inventory_item_id: string | null;
  images?: string[];
  description?: string | null;
  is_active: boolean;
  sort_order: number;
}

const sb: any = supabase;

/* Categories ---------------------------------------------------------------- */

export async function listCategories(): Promise<ProductCategory[]> {
  const { data, error } = await sb
    .from('product_categories')
    .select('*')
    .order('sort_order')
    .order('name');
  if (error) throw error;
  return (data || []) as ProductCategory[];
}

export async function upsertCategory(row: Partial<ProductCategory> & { name: string }) {
  const { data, error } = await sb.from('product_categories').upsert(row).select().single();
  if (error) throw error;
  return data as ProductCategory;
}

export async function deleteCategory(id: string) {
  const { error } = await sb.from('product_categories').delete().eq('id', id);
  if (error) throw error;
}

/* Products ------------------------------------------------------------------ */

export async function listProducts(opts: { activeOnly?: boolean; categoryId?: string | null } = {}): Promise<Product[]> {
  let q = sb.from('products').select('*').order('sort_order').order('name');
  if (opts.activeOnly) q = q.eq('is_active', true);
  if (opts.categoryId) q = q.eq('category_id', opts.categoryId);
  const { data, error } = await q;
  if (error) throw error;
  return (data || []) as Product[];
}

export async function getProduct(id: string): Promise<Product | null> {
  const { data, error } = await sb.from('products').select('*').eq('id', id).maybeSingle();
  if (error) throw error;
  return data as Product | null;
}

export async function upsertProduct(row: Partial<Product> & { name: string }) {
  const { data, error } = await sb.from('products').upsert(row).select().single();
  if (error) throw error;
  return data as Product;
}

export async function deleteProduct(id: string) {
  const { error } = await sb.from('products').delete().eq('id', id);
  if (error) throw error;
}

/* Variants ------------------------------------------------------------------ */

export async function listVariants(productId: string): Promise<ProductVariant[]> {
  const { data, error } = await sb
    .from('product_variants')
    .select('*')
    .eq('product_id', productId)
    .order('sort_order')
    .order('name');
  if (error) throw error;
  return (data || []) as ProductVariant[];
}

export async function upsertVariant(row: Partial<ProductVariant> & { product_id: string; name: string }) {
  const { data, error } = await sb.from('product_variants').upsert(row).select().single();
  if (error) throw error;
  return data as ProductVariant;
}

export async function deleteVariant(id: string) {
  const { error } = await sb.from('product_variants').delete().eq('id', id);
  if (error) throw error;
}

/** Resolve effective unit price / freight for a variant. */
export function effectivePrice(product: Product, variant?: ProductVariant | null) {
  return {
    unit_price: variant?.price_override ?? product.base_price ?? 0,
    freight_per_unit: variant?.freight_override ?? product.freight_per_unit ?? 0,
  };
}