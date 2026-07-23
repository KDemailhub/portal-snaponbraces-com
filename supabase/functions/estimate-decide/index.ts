/**
 * estimate-decide — public endpoint hit from the /estimate/:token page.
 *
 * Verifies the share_token (+ optional PIN), applies client selections in
 * dynamic mode, flips the estimate to approved/rejected, and — on approve —
 * spawns a child proforma invoice with only the selected lines.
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
        return { ...l, selected: sel.selected, qty: sel.qty ?? l.qty };
      });
    }

    if (body.decision === 'reject') {
      const { error: ue } = await admin.from('invoices').update({
        status: 'rejected',
        client_selection_locked_at: new Date().toISOString(),
        items,
      }).eq('id', est.id);
      if (ue) return json({ error: 'update_failed', detail: ue.message }, 500);

      await emit(admin, 'estimate.rejected', est.id, est.patient_id, { note: body.note ?? null });
      return json({ ok: true, decision: 'rejected' });
    }

    // ---- Approve path -----------------------------------------------------
    // Snapshot the estimate lines (only the selected ones flow to the proforma).
    const selectedLines = items.filter((l: any) => !l.optional || l.selected !== false);
    const totals = computeTotals(selectedLines);

    const proformaNumber = await nextNumber(admin, 'PRO');
    const { data: pro, error: pe } = await admin.from('invoices').insert({
      user_id: est.user_id,
      patient_id: est.patient_id,
      patient_name: est.patient_name,
      primary_user_id: est.primary_user_id,
      type: 'proforma',
      status: 'sent',
      parent_invoice_id: est.id,
      currency_local: est.currency_local,
      exchange_rate: est.exchange_rate,
      invoice_number: proformaNumber,
      display_id: proformaNumber,
      items: selectedLines,
      client_details: est.client_details,
      merchant_details: est.merchant_details,
      amount_usd: totals.grand_total / Number(est.exchange_rate || 1),
      balance_due: totals.grand_total,
    }).select().single();
    if (pe) return json({ error: 'proforma_failed', detail: pe.message }, 500);

    await admin.from('invoices').update({
      status: 'approved',
      client_selection_locked_at: new Date().toISOString(),
      items,
    }).eq('id', est.id);

    await emit(admin, 'estimate.approved', est.id, est.patient_id, { proforma_id: pro.id });
    await emit(admin, 'proforma.created', pro.id, est.patient_id, { estimate_id: est.id, total: totals.grand_total });

    return json({ ok: true, decision: 'approved', proforma_id: pro.id });
  } catch (e) {
    return json({ error: 'internal', detail: String(e) }, 500);
  }
});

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

async function emit(admin: any, eventType: string, aggregateId: string, patientId: string | null, payload: Record<string, unknown>) {
  try {
    await admin.rpc('emit_event', {
      _event_type: eventType,
      _aggregate_type: 'invoice',
      _aggregate_id: aggregateId,
      _patient_id: patientId ?? null,
      _payload: payload,
    });
  } catch (e) { console.warn('[estimate-decide.emit]', eventType, e); }
}