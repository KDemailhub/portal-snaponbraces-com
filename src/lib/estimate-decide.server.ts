/**
 * estimate-decide — public endpoint hit from the /estimate/:token page.
 * Ported from supabase/functions/estimate-decide/index.ts.
 */
import { supabaseAdmin } from '@/integrations/supabase/client.server';
import type { Json } from '@/integrations/supabase/types';
import { verifySharePin } from '@/lib/share-pin';
import { savedShopSeller } from '@/lib/shop-seller';

const TOKEN_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface EstimateDecideInput {
  token: string;
  pin?: string | null;
  decision: 'approve' | 'reject';
  selections?: Array<{ id: string; selected: boolean; qty?: number }>;
  note?: string;
}

export function validateEstimateDecide(data: unknown): EstimateDecideInput {
  const d = (data ?? {}) as Partial<EstimateDecideInput>;
  if (!d.token || !d.decision) throw new Error('bad_request');
  if (typeof d.token !== 'string' || !TOKEN_RE.test(d.token)) throw new Error('not_found');
  if (d.decision !== 'approve' && d.decision !== 'reject') throw new Error('bad_request');
  return {
    token: d.token,
    pin: typeof d.pin === 'string' ? d.pin.slice(0, 32) : null,
    decision: d.decision,
    selections: d.selections,
    note: d.note,
  };
}

export async function handleEstimateDecide(body: EstimateDecideInput) {
  const admin = supabaseAdmin;

  const { data: est, error: fe } = await admin
    .from('invoices')
    .select('*')
    .eq('share_token', body.token)
    .maybeSingle();
  if (fe || !est) throw new Error('not_found');
  if (est.type !== 'estimate') throw new Error('not_an_estimate');
  if (est.share_expires_at && new Date(est.share_expires_at).getTime() < Date.now()) throw new Error('expired');
  if (est.share_pin && !(await verifySharePin(body.pin, est.share_pin))) throw new Error('bad_pin');
  if (est.status === 'approved' || est.status === 'rejected') throw new Error('already_decided');

  let items = Array.isArray(est.items) ? [...(est.items as any[])] : [];
  if (est.is_dynamic && body.selections) {
    const map = new Map(body.selections.map((s) => [s.id, s]));
    items = items.map((l: any) => {
      const sel = map.get(l.id);
      if (!sel) return l;
      const qty = Math.max(1, Number(sel.qty ?? l.qty) || 1);
      return { ...l, selected: l.optional ? sel.selected : true, qty };
    });
  }

  if (body.decision === 'reject') {
    const { error: ue } = await admin.from('invoices').update({
      status: 'rejected',
      client_selection_locked_at: new Date().toISOString(),
      items,
      client_details: appendInternalNote(est.client_details, body.note, 'reject'),
    }).eq('id', est.id);
    if (ue) throw new Error(`update_failed: ${ue.message}`);

    await emit(admin, 'estimate.rejected', est.id, est.patient_id, {
      note: body.note ?? null,
      invoice_number: est.invoice_number ?? null,
      patient_name: est.patient_name ?? null,
    });
    return { ok: true, decision: 'rejected' as const };
  }

  // ---- Approve path -----------------------------------------------------
  const selectedLines = items.filter((l: any) => !l.optional || l.selected !== false);
  if (selectedLines.length === 0) throw new Error('no_items_selected');
  const totals = computeTotals(selectedLines);

  const invoiceLines = selectedLines.map((l: any) => {
    const qty = Math.max(1, Number(l.qty) || 1);
    const unit = Number(l.unit_price) || 0;
    const freight = Number(l.freight_per_unit) || 0;
    return {
      ...l,
      qty,
      description: [l.name, l.description].filter(Boolean).join(' — ') || 'Item',
      hsn: l.hsn ?? '',
      rate: unit + freight,
      disc_pct: Number(l.disc_pct) || 0,
      gst_pct: Number(l.tax_rate) || 0,
    };
  });

  const client = est.client_details && typeof est.client_details === 'object' && !Array.isArray(est.client_details)
    ? est.client_details as Record<string, unknown> : {};
  const isShop = client.source === 'shop' || client.source === 'shop_link';
  const seller = isShop ? savedShopSeller(est.issuer_org_id, est.merchant_details) : null;
  const invoiceNumber = await nextNumber(admin, seller?.prefix ?? 'INV');
  const rate = Number(est.exchange_rate) || 1;
  const childToken = crypto.randomUUID();
  const { data: pro, error: pe } = await admin.from('invoices').insert({
    user_id: est.user_id,
    patient_id: est.patient_id,
    patient_name: est.patient_name,
    primary_user_id: est.primary_user_id,
    type: 'standard',
    status: 'sent',
    parent_invoice_id: est.id,
    currency_local: est.currency_local,
    exchange_rate: rate,
    invoice_number: invoiceNumber,
    display_id: invoiceNumber,
    items: invoiceLines,
    client_details: appendInternalNote(est.client_details, body.note, 'approve'),
    client_entity_id: (est as { client_entity_id?: string | null }).client_entity_id ?? null,
    merchant_details: est.merchant_details,
    issuer_org_id: seller?.issuer_org_id ?? est.issuer_org_id,
    place_of_supply: est.place_of_supply,
    place_of_supply_country: est.place_of_supply_country,
    place_of_supply_state_code: est.place_of_supply_state_code,
    due_date: est.due_date,
    share_token: childToken,
    amount_usd: Number(totals.grand_total.toFixed(2)) || 0,
    fx_source: est.fx_source ?? 'carried from estimate',
    fx_captured_at: new Date().toISOString(),
    balance_due: totals.grand_total,
  }).select().single();
  if (pe) throw new Error(`invoice_failed: ${pe.message}`);

  await admin.from('invoices').update({
    status: 'approved',
    client_selection_locked_at: new Date().toISOString(),
    items,
    client_details: appendInternalNote(est.client_details, body.note, 'approve'),
  }).eq('id', est.id);

  await emit(admin, 'estimate.approved', est.id, est.patient_id, {
    invoice_id: pro.id,
    note: body.note ?? null,
    invoice_number: est.invoice_number ?? null,
    patient_name: est.patient_name ?? null,
  });
  await emit(admin, 'invoice.created', pro.id, est.patient_id, { estimate_id: est.id, total: totals.grand_total, invoice_number: invoiceNumber });

  await consumeInventory(admin, selectedLines, invoiceNumber);

  return {
    ok: true,
    decision: 'approved' as const,
    invoice_id: pro.id,
    invoice_number: invoiceNumber,
    invoice_share_token: childToken,
  };
}

async function consumeInventory(admin: typeof supabaseAdmin, lines: any[], invoiceNumber: string) {
  try {
    const variantIds = [...new Set(lines.map((l: any) => l.variant_id).filter(Boolean))];
    if (variantIds.length === 0) return;
    const { data: variants } = await admin
      .from('product_variants')
      .select('id, inventory_item_id')
      .in('id', variantIds);
    const linked = new Map<string, string>();
    for (const v of variants || []) if (v.inventory_item_id) linked.set(v.id, v.inventory_item_id);
    if (linked.size === 0) return;

    const perItem = new Map<string, number>();
    for (const l of lines) {
      const itemId = l.variant_id ? linked.get(l.variant_id) : null;
      if (!itemId) continue;
      const qty = Math.max(0, Number(l.qty) || 0);
      if (!qty) continue;
      perItem.set(itemId, (perItem.get(itemId) || 0) + qty);
    }
    if (perItem.size === 0) return;

    const { data: items } = await admin
      .from('inventory_items')
      .select('id, name, min_stock')
      .in('id', [...perItem.keys()]);

    for (const item of items || []) {
      const qty = perItem.get(item.id) || 0;
      await admin.from('inventory_transactions').insert({
        item_id: item.id,
        qty,
        transaction_type: 'use',
        notes: `Auto-consumed by invoice ${invoiceNumber}`,
      });
      // Atomic decrement — concurrent approvals cannot lose a movement.
      const { data: next } = await admin.rpc('decrement_inventory_stock', { _item_id: item.id, _qty: qty });
      if (item.min_stock != null && next != null && Number(next) <= Number(item.min_stock)) {
        await emit(admin, 'inventory.low_stock', item.id, null, {
          item_name: item.name, current_stock: next, min_stock: item.min_stock,
        }, 'inventory_item');
      }
    }
  } catch (e) {
    console.warn('[estimate-decide.consumeInventory]', e);
  }
}

function computeTotals(lines: any[]) {
  let subtotal = 0, freight = 0, tax = 0;
  for (const l of lines) {
    const qty = Number(l.qty) || 0;
    const line = qty * (Number(l.unit_price) || 0);
    const lineFreight = qty * (Number(l.freight_per_unit) || 0);
    subtotal += line;
    freight += lineFreight;
    tax += (line + lineFreight) * ((Number(l.tax_rate) || 0) / 100);
  }
  // Money columns are numeric(14,2) — round before persisting so totals never
  // drift (and so the DB never silently re-rounds a value we already emitted).
  const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
  return {
    subtotal: r2(subtotal),
    freight: r2(freight),
    tax: r2(tax),
    grand_total: r2(r2(subtotal) + r2(freight) + r2(tax)),
  };
}

async function nextNumber(admin: typeof supabaseAdmin, prefix: string) {
  // Sequence-backed via a counters table so two simultaneous approvals can
  // never receive the same number (a unique index on invoice_number backstops).
  const { data, error } = await admin.rpc('next_document_number', { _prefix: prefix });
  if (error || !data) throw new Error(`numbering_failed: ${error?.message ?? 'no number'}`);
  return data as string;
}

function appendInternalNote(clientDetails: any, note: string | undefined | null, decision: 'approve' | 'reject') {
  const base = (clientDetails && typeof clientDetails === 'object') ? { ...clientDetails } : {};
  const trimmed = (note ?? '').trim();
  if (!trimmed) return base;
  const existing: any[] = Array.isArray(base.internal_notes) ? base.internal_notes : [];
  existing.push({
    at: new Date().toISOString(),
    source: 'client_share',
    decision,
    text: trimmed,
  });
  base.internal_notes = existing;
  return base;
}

async function emit(admin: typeof supabaseAdmin, eventType: string, aggregateId: string, patientId: string | null, payload: Record<string, unknown>, aggregateType = 'invoice') {
  try {
    await admin.rpc('emit_event', {
      _event_type: eventType,
      _aggregate_type: aggregateType,
      _aggregate_id: aggregateId,
      _patient_id: patientId ?? undefined,
      _payload: payload as unknown as Json,
    });
  } catch (e) { console.warn('[estimate-decide.emit]', eventType, e); }
}
