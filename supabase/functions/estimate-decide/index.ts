/**
 * estimate-decide — public endpoint hit from the /estimate/:token page.
 *
 * Verifies the share_token (+ optional PIN), applies client selections in
 * dynamic mode, flips the estimate to approved/rejected, and — on approve —
 * spawns a child *final* invoice with only the selected lines. The client's
 * note is captured on both the estimate and the child invoice as an internal
 * note (never exposed on the public share view).
 */
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0';
import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

interface Body {
  token: string;
  pin?: string | null;
  decision: 'approve' | 'reject';
  selections?: Array<{ id: string; selected: boolean; qty?: number }>;
  note?: string;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  try {
    const body = (await req.json()) as Body;
    if (!body?.token || !body?.decision) return json({ error: 'bad_request' }, 400);

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);

    const { data: est, error: fe } = await admin
      .from('invoices')
      .select('*')
      .eq('share_token', body.token)
      .maybeSingle();
    if (fe || !est) return json({ error: 'not_found' }, 404);
    if (est.type !== 'estimate') return json({ error: 'not_an_estimate' }, 400);
    if (est.share_expires_at && new Date(est.share_expires_at).getTime() < Date.now()) return json({ error: 'expired' }, 410);
    if (est.share_pin && est.share_pin !== body.pin) return json({ error: 'bad_pin' }, 403);
    if (est.status === 'approved' || est.status === 'rejected') return json({ error: 'already_decided', status: est.status }, 409);

    // Apply client selections into a locked items snapshot.
    let items = Array.isArray(est.items) ? [...est.items] : [];
    if (est.is_dynamic && body.selections) {
      const map = new Map(body.selections.map(s => [s.id, s]));
      items = items.map((l: any) => {
        const sel = map.get(l.id);
        if (!sel) return l;
        // Non-optional lines can never be dropped, and quantities stay sane.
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
      if (ue) return json({ error: 'update_failed', detail: ue.message }, 500);

      await emit(admin, 'estimate.rejected', est.id, est.patient_id, {
        note: body.note ?? null,
        invoice_number: est.invoice_number ?? null,
        patient_name: est.patient_name ?? null,
      });
      return json({ ok: true, decision: 'rejected' });
    }

    // ---- Approve path -----------------------------------------------------
    // Snapshot the estimate lines (only accepted ones flow to the invoice).
    const selectedLines = items.filter((l: any) => !l.optional || l.selected !== false);
    if (selectedLines.length === 0) return json({ error: 'no_items_selected' }, 400);
    const totals = computeTotals(selectedLines);

    // The billing screen reads { description, hsn, qty, rate, disc_pct, gst_pct }.
    // Keep the estimate keys too so the public share page still renders images,
    // freight and per-line taxes exactly as approved.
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

    const invoiceNumber = await nextNumber(admin, 'INV');
    const rate = Number(est.exchange_rate) || 1;
    const childToken = crypto.randomUUID();
    const { data: pro, error: pe } = await admin.from('invoices').insert({
      user_id: est.user_id,
      patient_id: est.patient_id,
      patient_name: est.patient_name,
      primary_user_id: est.primary_user_id,
      type: 'standard',
      // 'sent' is this app's unpaid/receivable state (mark-paid flips it to 'paid').
      status: 'sent',
      parent_invoice_id: est.id,
      currency_local: est.currency_local,
      exchange_rate: rate,
      invoice_number: invoiceNumber,
      display_id: invoiceNumber,
      items: invoiceLines,
      client_details: appendInternalNote(est.client_details, body.note, 'approve'),
      merchant_details: est.merchant_details,
      place_of_supply: est.place_of_supply,
      due_date: est.due_date,
      // The client keeps a printable copy on the same link they approved from.
      share_token: childToken,
      amount_usd: Number((totals.grand_total / rate).toFixed(2)) || 0,
      balance_due: totals.grand_total,
    }).select().single();
    if (pe) return json({ error: 'invoice_failed', detail: pe.message }, 500);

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

    // Stock ledger: decrement any catalog variants linked to inventory items.
    await consumeInventory(admin, selectedLines, invoiceNumber);

    return json({ ok: true, decision: 'approved', invoice_id: pro.id, invoice_number: invoiceNumber, invoice_share_token: childToken });
  } catch (e) {
    return json({ error: 'internal', detail: String(e) }, 500);
  }
});

/**
 * consumeInventory — when an approved estimate becomes an invoice, any line
 * whose catalog variant is linked to an `inventory_items` row is consumed
 * through the same `inventory_transactions` ledger the Inventory page uses
 * ('use' rows carry a positive qty; stock is decremented on the item).
 */
async function consumeInventory(admin: any, lines: any[], invoiceNumber: string) {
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

    // Aggregate quantities per inventory item (a line can repeat a variant).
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
      .select('id, name, current_stock, min_stock')
      .in('id', [...perItem.keys()]);

    for (const item of items || []) {
      const qty = perItem.get(item.id) || 0;
      await admin.from('inventory_transactions').insert({
        item_id: item.id,
        qty,
        transaction_type: 'use',
        notes: `Auto-consumed by invoice ${invoiceNumber}`,
      });
      const next = Number(item.current_stock || 0) - qty;
      await admin.from('inventory_items').update({ current_stock: next }).eq('id', item.id);
      if (item.min_stock != null && next <= Number(item.min_stock)) {
        await emit(admin, 'inventory.low_stock', item.id, null, {
          item_name: item.name, current_stock: next, min_stock: item.min_stock,
        }, 'inventory_item');
      }
    }
  } catch (e) {
    console.warn('[estimate-decide.consumeInventory]', e);
  }
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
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
  return { subtotal, freight, tax, grand_total: subtotal + freight + tax };
}

async function nextNumber(admin: any, prefix: 'PRO' | 'INV') {
  const year = new Date().getFullYear();
  const { data } = await admin
    .from('invoices')
    .select('invoice_number')
    .like('invoice_number', `${prefix}-${year}-%`)
    .order('invoice_number', { ascending: false })
    .limit(1);
  const last = data?.[0]?.invoice_number as string | undefined;
  const n = last ? parseInt(last.split('-').pop() || '0', 10) + 1 : 1;
  return `${prefix}-${year}-${String(n).padStart(4, '0')}`;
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

async function emit(admin: any, eventType: string, aggregateId: string, patientId: string | null, payload: Record<string, unknown>, aggregateType = 'invoice') {
  try {
    await admin.rpc('emit_event', {
      _event_type: eventType,
      _aggregate_type: aggregateType,
      _aggregate_id: aggregateId,
      _patient_id: patientId ?? null,
      _payload: payload,
    });
  } catch (e) { console.warn('[estimate-decide.emit]', eventType, e); }
}