/**
 * shop-link — the external door to the storefront.
 *
 * A shop link is a price list handed to one named recipient. It is therefore
 * minted like a booking link, not published: only the SHA-256 hash of the token
 * is stored, an optional PIN is hashed the same way, an expiry is mandatory, and
 * the number of baskets it may send is capped.
 *
 * Nothing on the recipient's screen decides an amount — every basket prices
 * through `shop-pricing` on the server, and the basket lands as a SENT estimate
 * so approval keeps flowing through the existing estimate → invoice → stock
 * chain untouched.
 */
import { supabaseAdmin } from '@/integrations/supabase/client.server';
import type { Json } from '@/integrations/supabase/types';
import type { SupabaseClient } from '@supabase/supabase-js';
import { guardPublicToken, registerFailedPin } from '@/lib/rate-limit.server';
import { priceBasket, type BasketItem } from '@/lib/shop-pricing.server';
import { resolveShopSeller } from '@/lib/shop-seller.server';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TOKEN_RE = /^[0-9a-f]{48}$/i;

async function sha256(s: string) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

function randomToken(bytes = 24) {
  const b = new Uint8Array(bytes);
  crypto.getRandomValues(b);
  return Array.from(b).map((x) => x.toString(16).padStart(2, '0')).join('');
}

/* ---------------------------------------------------------------- generate */

export interface ShopLinkGenerateInput {
  recipient_name: string;
  recipient_email?: string | null;
  note?: string | null;
  ttl_minutes?: number | null;
  max_uses?: number | null;
  pin?: string | null;
}

export function validateShopLinkGenerate(data: unknown): ShopLinkGenerateInput {
  const d = (data ?? {}) as Partial<ShopLinkGenerateInput>;
  const recipient_name = String(d.recipient_name ?? '').trim().slice(0, 160);
  if (recipient_name.length < 2) throw new Error('recipient_required');
  const email = typeof d.recipient_email === 'string' ? d.recipient_email.trim().toLowerCase().slice(0, 200) : '';
  const pin = typeof d.pin === 'string' && d.pin.trim().length >= 4 ? d.pin.trim().slice(0, 12) : null;
  return {
    recipient_name,
    recipient_email: email || null,
    note: typeof d.note === 'string' ? d.note.slice(0, 1000) : null,
    ttl_minutes: Math.max(60, Math.min(60 * 24 * 90, Number(d.ttl_minutes) || 60 * 24 * 14)),
    max_uses: Math.max(1, Math.min(100, Number(d.max_uses) || 25)),
    pin,
  };
}

export async function handleShopLinkGenerate(
  input: ShopLinkGenerateInput,
  ctx: { userId: string; supabase: SupabaseClient },
) {
  // Minting a browse link exposes the whole price list, so it is gated by its
  // own permission, checked as the caller through the same resolver the UI reads.
  const { data: allowed, error: permError } = await ctx.supabase.rpc('has_permission', {
    _user: ctx.userId,
    _module: 'storefront',
    _action: 'manage',
  } as never);
  if (permError) throw new Error(`permission_check_failed: ${permError.message}`);
  if (allowed !== true) throw new Error('forbidden');

  const raw = randomToken(24);
  const { data: row, error } = await supabaseAdmin
    .from('shop_links')
    .insert({
      token_hash: await sha256(raw),
      token_prefix: raw.slice(0, 8),
      pin_hash: input.pin ? await sha256(input.pin) : null,
      recipient_name: input.recipient_name,
      recipient_email: input.recipient_email,
      note: input.note,
      expires_at: new Date(Date.now() + (input.ttl_minutes ?? 20160) * 60_000).toISOString(),
      max_uses: input.max_uses ?? 25,
      created_by: ctx.userId,
    })
    .select('id, expires_at, max_uses, token_prefix')
    .single();
  if (error) throw new Error(`shop_link_failed: ${error.message}`);

  return {
    ok: true as const,
    id: row.id as string,
    token: raw,
    expires_at: row.expires_at as string,
    max_uses: row.max_uses as number,
    token_prefix: row.token_prefix as string,
  };
}

/* ----------------------------------------------------------------- resolve */

export interface ShopLinkTokenInput {
  token: string;
  pin?: string | null;
}

export function validateShopLinkToken(data: unknown): ShopLinkTokenInput {
  const d = (data ?? {}) as Partial<ShopLinkTokenInput>;
  const token = String(d.token ?? '');
  if (!TOKEN_RE.test(token)) throw new Error('not_found');
  return { token, pin: typeof d.pin === 'string' ? d.pin.slice(0, 32) : null };
}

interface LinkRow {
  id: string;
  created_by: string;
  pin_hash: string | null;
  recipient_name: string;
  recipient_email: string | null;
  note: string | null;
  expires_at: string;
  max_uses: number;
  uses: number;
  revoked_at: string | null;
}

/** Load and check the link. Returns a status the caller may render as-is. */
async function loadLink(input: ShopLinkTokenInput): Promise<
  | { state: 'ok'; link: LinkRow }
  | { state: 'not_found' | 'expired' | 'revoked' | 'used_up' }
  | { state: 'locked'; bad_pin: boolean; recipient_name: string }
> {
  await guardPublicToken(supabaseAdmin, 'shop-link', input.token, { ipLimit: 60, tokenLimit: 300 });
  const { data, error } = await supabaseAdmin
    .from('shop_links')
    .select('id, created_by, pin_hash, recipient_name, recipient_email, note, expires_at, max_uses, uses, revoked_at')
    .eq('token_hash', await sha256(input.token))
    .maybeSingle();
  if (error || !data) return { state: 'not_found' };
  const link = data as LinkRow;
  if (link.revoked_at) return { state: 'revoked' };
  if (new Date(link.expires_at).getTime() < Date.now()) return { state: 'expired' };
  if (link.uses >= link.max_uses) return { state: 'used_up' };
  if (link.pin_hash) {
    const supplied = (input.pin ?? '').trim();
    const ok = !!supplied && (await sha256(supplied)) === link.pin_hash;
    if (!ok) {
      if (supplied) await registerFailedPin(supabaseAdmin, 'shop-link', input.token);
      return { state: 'locked', bad_pin: !!supplied, recipient_name: link.recipient_name };
    }
  }
  return { state: 'ok', link };
}

export async function handleShopLinkResolve(input: ShopLinkTokenInput) {
  const res = await loadLink(input);
  if (res.state === 'locked') {
    return { state: 'locked' as const, bad_pin: res.bad_pin, recipient_name: res.recipient_name };
  }
  if (res.state !== 'ok') return { state: res.state };

  const admin = supabaseAdmin;
  const [{ data: cats, error: ce }, { data: prods, error: pe }] = await Promise.all([
    admin.from('product_categories').select('id, parent_id, name, sort_order').eq('is_active', true).order('sort_order').limit(500),
    admin
      .from('products')
      .select('id, category_id, name, description, base_price, freight_per_unit, images, sort_order')
      .eq('is_active', true)
      .or('visible_org_ids.is.null,visible_org_ids.eq.{}')
      .order('sort_order')
      .limit(1000),
  ]);
  if (ce) throw new Error(`catalogue_read_failed: ${ce.message}`);
  if (pe) throw new Error(`catalogue_read_failed: ${pe.message}`);

  const { data: variants, error: ve } = await admin
    .from('product_variants')
    .select('id, product_id, name, description, sku, images, attributes, price_override, freight_override, sort_order')
    .eq('is_active', true)
    .order('sort_order')
    .limit(2000);
  if (ve) throw new Error(`catalogue_read_failed: ${ve.message}`);

  return {
    state: 'ok' as const,
    recipient_name: res.link.recipient_name,
    note: res.link.note,
    expires_at: res.link.expires_at,
    remaining_uses: res.link.max_uses - res.link.uses,
    categories: cats ?? [],
    products: prods ?? [],
    variants: (variants ?? []).filter((v) => (prods ?? []).some((p) => p.id === v.product_id)),
  };
}

/* ------------------------------------------------------------------- order */

export interface ShopLinkOrderInput extends ShopLinkTokenInput {
  items: BasketItem[];
  note?: string | null;
}

export function validateShopLinkOrder(data: unknown): ShopLinkOrderInput {
  const base = validateShopLinkToken(data);
  const d = (data ?? {}) as Partial<ShopLinkOrderInput>;
  const items = Array.isArray(d.items) ? d.items : [];
  const clean: BasketItem[] = [];
  for (const raw of items) {
    const productId = String(raw?.product_id ?? '');
    if (!UUID_RE.test(productId)) continue;
    const variantId = raw?.variant_id;
    clean.push({
      product_id: productId,
      variant_id: typeof variantId === 'string' && UUID_RE.test(variantId) ? variantId : null,
      qty: Math.max(1, Math.min(9999, Math.floor(Number(raw?.qty) || 1))),
    });
  }
  if (clean.length === 0) throw new Error('empty_basket');
  if (clean.length > 50) throw new Error('too_many_items');
  return { ...base, items: clean, note: typeof d.note === 'string' ? d.note.slice(0, 2000) : null };
}

export async function handleShopLinkOrder(input: ShopLinkOrderInput) {
  const res = await loadLink(input);
  if (res.state !== 'ok') {
    if (res.state === 'locked') throw new Error('locked');
    throw new Error(res.state);
  }
  const link = res.link;
  const admin = supabaseAdmin;
  const seller = await resolveShopSeller(admin);

  const { lines, grandTotal } = await priceBasket(input.items);

  const { data: number, error: ne } = await admin.rpc('next_document_number', { _prefix: 'EST' });
  if (ne || !number) throw new Error(`numbering_failed: ${ne?.message ?? 'no number'}`);

  const shareToken = crypto.randomUUID();
  const { data: estimate, error: ie } = await admin
    .from('invoices')
    .insert({
      user_id: link.created_by,
      patient_name: link.recipient_name,
      type: 'estimate',
      status: 'sent',
      is_dynamic: true,
      currency_local: 'USD',
      exchange_rate: 1,
      invoice_number: number as string,
      display_id: number as string,
      items: lines as unknown as Json,
      client_details: {
        name: link.recipient_name,
        email: link.recipient_email,
        source: 'shop_link',
        shop_link_id: link.id,
        ...(input.note
          ? { internal_notes: [{ at: new Date().toISOString(), source: 'shop_link', text: input.note }] }
          : {}),
      } as unknown as Json,
      issuer_org_id: seller.issuer_org_id,
      merchant_details: seller.merchant_details as Json,
      share_token: shareToken,
      amount_usd: grandTotal,
      balance_due: grandTotal,
    })
    .select('id, invoice_number, share_token')
    .single();
  if (ie) throw new Error(`estimate_failed: ${ie.message}`);

  // Count the basket, not the browse: a recipient may look as often as they like.
  await admin.from('shop_links').update({ uses: link.uses + 1 }).eq('id', link.id);

  for (const eventType of ['estimate.created', 'estimate.sent']) {
    try {
      await admin.rpc('emit_event', {
        _event_type: eventType,
        _aggregate_type: 'invoice',
        _aggregate_id: estimate.id,
        _payload: {
          source: 'shop_link',
          invoice_number: estimate.invoice_number,
          patient_name: link.recipient_name,
          share_token: shareToken,
          total: grandTotal,
        } as unknown as Json,
      });
    } catch (e) {
      console.warn('[shop-link.emit]', eventType, e);
    }
  }

  return {
    ok: true as const,
    estimate_number: estimate.invoice_number as string | null,
    share_token: shareToken,
    total: grandTotal,
  };
}
