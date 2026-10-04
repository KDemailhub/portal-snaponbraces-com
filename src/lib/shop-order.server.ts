/**
 * shop-order — turns a basket picked in the Shop into a SENT estimate the
 * shopper can immediately approve or reject.
 *
 * Prices are read from the catalogue on the SERVER. The basket only carries
 * what was chosen and how many; a client can never dictate an amount.
 *
 * The estimate is created with a share token so the same document opens for a
 * signed-in shopper and for a forwarded link, and it names the shopper as the
 * primary user so the existing invoice read rule already lets them see it.
 * Approval keeps flowing through estimate-decide → invoice → stock, unchanged.
 */
import { supabaseAdmin } from '@/integrations/supabase/client.server';
import type { Json } from '@/integrations/supabase/types';
import type { SupabaseClient } from '@supabase/supabase-js';
import { priceBasket } from '@/lib/shop-pricing.server';

export interface ShopOrderItem {
  product_id: string;
  variant_id?: string | null;
  qty: number;
}

export interface ShopOrderInput {
  items: ShopOrderItem[];
  note?: string | null;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function validateShopOrder(data: unknown): ShopOrderInput {
  const d = (data ?? {}) as Partial<ShopOrderInput>;
  const items = Array.isArray(d.items) ? d.items : [];
  const clean: ShopOrderItem[] = [];
  for (const raw of items) {
    const productId = String((raw as ShopOrderItem)?.product_id ?? '');
    if (!UUID_RE.test(productId)) continue;
    const variantId = (raw as ShopOrderItem)?.variant_id;
    const qty = Math.max(1, Math.min(9999, Math.floor(Number((raw as ShopOrderItem)?.qty) || 1)));
    clean.push({
      product_id: productId,
      variant_id: typeof variantId === 'string' && UUID_RE.test(variantId) ? variantId : null,
      qty,
    });
  }
  if (clean.length === 0) throw new Error('empty_basket');
  if (clean.length > 50) throw new Error('too_many_items');
  return { items: clean, note: typeof d.note === 'string' ? d.note.slice(0, 2000) : null };
}

export async function handleShopOrder(
  input: ShopOrderInput,
  ctx: { userId: string; supabase: SupabaseClient },
) {
  // The shopper must hold the shop ordering permission. Checked as the caller,
  // through the same resolver the UI reads, so the two can never disagree.
  const { data: allowed, error: permError } = await ctx.supabase.rpc('has_permission', {
    _user: ctx.userId,
    _module: 'storefront',
    _action: 'create',
  } as never);
  if (permError) throw new Error(`permission_check_failed: ${permError.message}`);
  if (allowed !== true) throw new Error('forbidden');

  const admin = supabaseAdmin;

  // One price authority for both shop doors (see shop-pricing.server.ts).
  const { lines, grandTotal } = await priceBasket(input.items);

  const { data: profile } = await admin
    .from('profiles')
    .select('display_name, email')
    .eq('user_id', ctx.userId)
    .maybeSingle();
  const shopperName = (profile?.display_name || profile?.email || 'Shop order') as string;

  const { data: number, error: ne } = await admin.rpc('next_document_number', { _prefix: 'EST' });
  if (ne || !number) throw new Error(`numbering_failed: ${ne?.message ?? 'no number'}`);

  const shareToken = crypto.randomUUID();
  const { data: estimate, error: ie } = await admin
    .from('invoices')
    .insert({
      user_id: ctx.userId,
      primary_user_id: ctx.userId,
      patient_name: shopperName,
      type: 'estimate',
      status: 'sent',
      is_dynamic: true,
      currency_local: 'USD',
      exchange_rate: 1,
      invoice_number: number as string,
      display_id: number as string,
      items: lines as unknown as Json,
      client_details: {
        name: shopperName,
        email: profile?.email ?? null,
        source: 'shop',
        ...(input.note ? { internal_notes: [{ at: new Date().toISOString(), source: 'shop', text: input.note }] } : {}),
      } as unknown as Json,
      merchant_details: {} as unknown as Json,
      share_token: shareToken,
      amount_usd: grandTotal,
      balance_due: grandTotal,
    })
    .select('id, invoice_number, share_token')
    .single();
  if (ie) throw new Error(`estimate_failed: ${ie.message}`);

  for (const eventType of ['estimate.created', 'estimate.sent']) {
    try {
      await admin.rpc('emit_event', {
        _event_type: eventType,
        _aggregate_type: 'invoice',
        _aggregate_id: estimate.id,
        _payload: {
          source: 'shop',
          invoice_number: estimate.invoice_number,
          patient_name: shopperName,
          share_token: shareToken,
          total: grandTotal,
        } as unknown as Json,
      });
    } catch (e) {
      console.warn('[shop-order.emit]', eventType, e);
    }
  }

  // Tell the shopper's organisation owner(s) and every app admin.
  try {
    const { data: mine } = await admin
      .from('entity_users').select('org_id').eq('user_id', ctx.userId).is('removed_at', null);
    const orgIds = [...new Set((mine ?? []).map((r) => r.org_id).filter(Boolean))] as string[];
    const owners = orgIds.length
      ? (await admin.from('entity_users').select('user_id').in('org_id', orgIds)
          .eq('role', 'owner').is('removed_at', null)).data ?? []
      : [];
    const admins = (await admin.from('user_roles').select('user_id').eq('role', 'admin')).data ?? [];
    const recipients = [...new Set([...owners, ...admins].map((r) => r.user_id as string))]
      .filter((id) => id && id !== ctx.userId);
    if (recipients.length) {
      await admin.from('notifications').insert(recipients.map((user_id) => ({
        user_id,
        title: `New shop order ${estimate.invoice_number ?? ''}`.trim(),
        body: `${shopperName} ordered ${lines.length} item(s) — USD ${grandTotal.toFixed(2)}.`,
        link: `/billing?invoice=${estimate.id}`,
      })));
    }
  } catch (e) {
    console.warn('[shop-order.notify]', e);
  }

  return {
    ok: true as const,
    estimate_id: estimate.id as string,
    estimate_number: estimate.invoice_number as string | null,
    share_token: shareToken,
    total: grandTotal,
  };
}
