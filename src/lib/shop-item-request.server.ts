/**
 * shop-item-request — items a shopper asks for that are not in the Shop yet.
 *
 * One submission may carry several items (one row each, sharing a batch_id).
 * Nothing here touches `products` until a shop manager approves; the request
 * itself is readable only by the person who asked and by shop managers (RLS).
 * Every write runs here, after the caller's permission is proven.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { supabaseAdmin } from '@/integrations/supabase/client.server';
import { notifyRequestParties } from '@/lib/request-notify.server';
import { handleSendTransactionalEmail } from '@/lib/send-transactional-email.server';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CURRENCY_RE = /^[A-Z]{3}$/;
const ORIGIN = 'https://portal.snaponbraces.com';
const MANAGER_ROLES = ['admin', 'accounts', 'receptionist', 'sales'];
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic', 'image/heif'];

type Ctx = { userId: string; supabase: SupabaseClient };

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const isHttpUrl = (u: string) => { try { const x = new URL(u); return x.protocol === 'https:' || x.protocol === 'http:'; } catch { return false; } };

export interface ItemRequestLine {
  item_name: string;
  category_id: string | null;
  category_name: string | null;
  description: string | null;
  quantity: number;
  expected_price: number | null;
  currency: string;
  reference_urls: string[];
  images: string[];
}

export function validateItemRequest(data: unknown): { items: ItemRequestLine[]; note: string | null } {
  const d = (data ?? {}) as { items?: unknown[]; note?: unknown };
  const raw = Array.isArray(d.items) ? d.items : [];
  const items: ItemRequestLine[] = [];
  for (const r of raw as Record<string, unknown>[]) {
    const item_name = str(r?.item_name, 200);
    if (!item_name) continue;
    const catId = str(r?.category_id, 64);
    const price = r?.expected_price === null || r?.expected_price === '' || r?.expected_price === undefined ? null : Number(r.expected_price);
    const currency = str(r?.currency, 3).toUpperCase() || 'USD';
    items.push({
      item_name,
      category_id: UUID_RE.test(catId) ? catId : null,
      category_name: str(r?.category_name, 120) || null,
      description: str(r?.description, 4000) || null,
      quantity: Math.max(1, Math.min(9999, Math.floor(Number(r?.quantity) || 1))),
      expected_price: price !== null && Number.isFinite(price) && price >= 0 ? Math.round(price * 100) / 100 : null,
      currency: CURRENCY_RE.test(currency) ? currency : 'USD',
      reference_urls: (Array.isArray(r?.reference_urls) ? r.reference_urls : [])
        .map((u) => str(u, 1000)).filter(isHttpUrl).slice(0, 10),
      images: (Array.isArray(r?.images) ? r.images : [])
        .map((u) => str(u, 1000)).filter((u) => u.includes('/storage/v1/object/public/product-images/requests/')).slice(0, 8),
    });
  }
  if (items.length === 0) throw new Error('empty_request');
  if (items.length > 20) throw new Error('too_many_items');
  return { items, note: str(d.note, 2000) || null };
}

async function requireShopper(ctx: Ctx) {
  const { data, error } = await ctx.supabase.rpc('has_permission', { _user: ctx.userId, _module: 'storefront', _action: 'create' } as never);
  if (error) throw new Error(`permission_check_failed: ${error.message}`);
  if (data !== true) throw new Error('forbidden');
}

async function requireManager(userId: string) {
  const { data } = await supabaseAdmin.from('user_roles').select('role').eq('user_id', userId).in('role', MANAGER_ROLES).limit(1);
  if (!data?.length) throw new Error('forbidden');
}

export async function handleSubmitItemRequest(input: ReturnType<typeof validateItemRequest>, ctx: Ctx) {
  await requireShopper(ctx);
  const admin = supabaseAdmin;
  const { data: mem } = await admin.from('entity_users').select('org_id').eq('user_id', ctx.userId).is('removed_at', null).not('org_id', 'is', null).limit(1);
  const orgId = (mem?.[0]?.org_id as string | undefined) ?? null;
  const batchId = crypto.randomUUID();
  const rows = input.items.map((i) => ({
    batch_id: batchId,
    requested_by: ctx.userId,
    org_id: orgId,
    item_name: i.item_name,
    suggested_category_id: i.category_id,
    suggested_category_name: i.category_name,
    description: i.description,
    quantity: i.quantity,
    expected_price: i.expected_price,
    currency: i.currency,
    reference_urls: i.reference_urls,
    images: i.images,
    note: input.note,
  }));
  const { error } = await admin.from('shop_item_requests' as never).insert(rows as never);
  if (error) throw new Error(`request_failed: ${error.message}`);

  const names = input.items.map((i) => i.item_name);
  try {
    await notifyRequestParties({
      kind: 'item_request',
      creatorId: ctx.userId,
      aggregateId: batchId,
      requestName: names.length === 1 ? names[0] : `${names[0]} + ${names.length - 1} more`,
      summary: `${names.length} item(s): ${names.join(', ')}`.slice(0, 400),
      creatorLink: '/my-orders?tab=requests',
      staffLink: '/storefront?tab=requests',
    });
  } catch (e) { console.warn('[item-request.notify]', e); }
  return { ok: true as const, batch_id: batchId, count: rows.length };
}

export async function handleUploadRequestImage(data: unknown, ctx: Ctx) {
  await requireShopper(ctx);
  const d = (data ?? {}) as { name?: string; type?: string; base64?: string };
  const type = String(d.type ?? '').toLowerCase();
  if (!IMAGE_TYPES.includes(type)) throw new Error('bad_type');
  const b64 = String(d.base64 ?? '');
  const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_IMAGE_BYTES) throw new Error('too_large');
  const ext = (type.split('/')[1] || 'jpg').replace('jpeg', 'jpg');
  const key = `requests/${ctx.userId}/${crypto.randomUUID()}.${ext}`;
  const { error } = await supabaseAdmin.storage.from('product-images').upload(key, bytes, { contentType: type, upsert: false });
  if (error) throw new Error(`upload_failed: ${error.message}`);
  return { url: supabaseAdmin.storage.from('product-images').getPublicUrl(key).data.publicUrl };
}

export interface DecideInput {
  id: string;
  action: 'approve' | 'reject';
  admin_notes: string | null;
  product?: {
    name: string;
    description: string | null;
    category_id: string | null;
    new_category_name: string | null;
    base_price: number;
    freight_per_unit: number;
    kind: 'physical' | 'service';
    images: string[];
  };
}

export function validateDecide(data: unknown): DecideInput {
  const d = (data ?? {}) as Record<string, any>;
  const id = str(d.id, 64);
  if (!UUID_RE.test(id)) throw new Error('bad_id');
  const action = d.action === 'approve' ? 'approve' : d.action === 'reject' ? 'reject' : null;
  if (!action) throw new Error('bad_action');
  const admin_notes = str(d.admin_notes, 2000) || null;
  if (action === 'reject') {
    if (!admin_notes) throw new Error('reason_required');
    return { id, action, admin_notes };
  }
  const p = d.product ?? {};
  const name = str(p.name, 200);
  if (!name) throw new Error('name_required');
  const price = Number(p.base_price);
  if (!Number.isFinite(price) || price < 0) throw new Error('price_required');
  const freight = Number(p.freight_per_unit) || 0;
  const catId = str(p.category_id, 64);
  return {
    id, action, admin_notes,
    product: {
      name,
      description: str(p.description, 4000) || null,
      category_id: UUID_RE.test(catId) ? catId : null,
      new_category_name: str(p.new_category_name, 120) || null,
      base_price: Math.round(price * 100) / 100,
      freight_per_unit: Math.max(0, Math.round(freight * 100) / 100),
      kind: p.kind === 'service' ? 'service' : 'physical',
      images: (Array.isArray(p.images) ? p.images : []).map((u: unknown) => str(u, 1000)).filter(isHttpUrl).slice(0, 12),
    },
  };
}

export async function handleDecideItemRequest(input: DecideInput, ctx: { userId: string }) {
  await requireManager(ctx.userId);
  const admin = supabaseAdmin;
  const { data: req } = await admin.from('shop_item_requests' as never).select('*').eq('id', input.id).maybeSingle();
  const row = req as Record<string, any> | null;
  if (!row) throw new Error('not_found');
  if (row.status !== 'pending') throw new Error('already_decided');

  let productId: string | null = null;
  if (input.action === 'approve' && input.product) {
    const p = input.product;
    let categoryId = p.category_id;
    if (!categoryId && p.new_category_name) {
      // Reuse a same-named category rather than creating a duplicate.
      const { data: existing } = await admin.from('product_categories').select('id').ilike('name', p.new_category_name).limit(1);
      if (existing?.length) categoryId = existing[0].id as string;
      else {
        const { data: cat, error: ce } = await admin.from('product_categories')
          .insert({ name: p.new_category_name, is_active: true } as never).select('id').single();
        if (ce) throw new Error(`category_failed: ${ce.message}`);
        categoryId = (cat as { id: string }).id;
      }
    }
    const { data: prod, error: pe } = await admin.from('products').insert({
      name: p.name,
      description: p.description,
      category_id: categoryId,
      kind: p.kind,
      base_price: p.base_price,
      freight_per_unit: p.freight_per_unit,
      images: p.images,
      is_active: true,
      tax_rule: { mode: 'exclusive', rates: [] },
    } as never).select('id').single();
    if (pe) throw new Error(`product_failed: ${pe.message}`);
    productId = (prod as { id: string }).id;
  }

  // Only a still-pending row may be decided, so two reviewers can never both win.
  const { data: updated, error: ue } = await admin.from('shop_item_requests' as never).update({
    status: input.action === 'approve' ? 'approved' : 'rejected',
    admin_notes: input.admin_notes,
    approved_product_id: productId,
    reviewed_by: ctx.userId,
    reviewed_at: new Date().toISOString(),
  } as never).eq('id', input.id).eq('status', 'pending').select('id');
  if (ue || !(updated as unknown[] | null)?.length) {
    if (productId) await admin.from('products').delete().eq('id', productId);
    throw new Error(ue ? `update_failed: ${ue.message}` : 'already_decided');
  }

  const itemLabel = input.product?.name || row.item_name;
  const approved = input.action === 'approve';
  try {
    await admin.from('notifications').insert({
      user_id: row.requested_by,
      title: approved ? `Item request approved — ${itemLabel}` : `Item request declined — ${row.item_name}`,
      body: approved ? 'It is now in the Shop and ready to order.' : (input.admin_notes ?? ''),
      link: approved ? '/shop' : '/my-orders?tab=requests',
    } as never);
  } catch (e) { console.warn('[item-request.decide.inapp]', e); }
  try {
    const { data: prof } = await admin.from('profiles').select('email').eq('user_id', row.requested_by).maybeSingle();
    if (prof?.email) {
      await handleSendTransactionalEmail({
        templateName: 'request-update',
        recipientEmail: prof.email,
        idempotencyKey: `item-request-decided-${input.id}`,
        templateData: {
          audience: 'creator', kind: 'item_request', decision: approved ? 'approved' : 'rejected',
          request_name: itemLabel, reason: input.admin_notes ?? undefined,
          link: `${ORIGIN}${approved ? '/shop' : '/my-orders?tab=requests'}`,
        },
      });
    }
  } catch (e) { console.warn('[item-request.decide.email]', e); }

  return { ok: true as const, product_id: productId };
}
