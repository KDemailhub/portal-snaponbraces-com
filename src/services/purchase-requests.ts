/**
 * Purchase requests — materials, consumables and any non-lab purchase.
 *
 * WHY THIS EXISTS SEPARATELY FROM vendor_orders:
 * Patient lab work (crowns, bridges, aligners, retainers) is clinically
 * pre-approved the moment the treatment is accepted, so it dispatches straight
 * to the lab through `vendor_orders` with no sign-off step.
 * Spending on stock, consumables and equipment is a clinic expense, so it goes
 * through a head-of-department / admin approval gate here. The database guard
 * `purchase_request_guard` enforces the gate; this module is only the UI path.
 */
import { supabase } from '@/integrations/supabase/client';
import { sendNotification } from '@/lib/notifications';
import { logAction } from '@/lib/audit';
import { resolveFxAtSave, round2, round6, BASE_CURRENCY } from '@/lib/money';
import { getLiveFxRates } from '@/lib/fx-rates.functions';

export type PurchaseStatus =
  | 'draft' | 'pending_approval' | 'changes_requested'
  | 'approved' | 'rejected' | 'ordered' | 'received' | 'cancelled';

export interface PurchaseRequest {
  id: string;
  request_no: string | null;
  status: PurchaseStatus;
  urgency: 'low' | 'normal' | 'high' | 'urgent';
  supplier: string | null;
  purpose: string | null;
  requester_note: string | null;
  currency: string;
  fx_rate: number | null;
  estimated_total: number;
  estimated_total_usd: number | null;
  requested_by: string | null;
  submitted_at: string | null;
  decided_by: string | null;
  decided_at: string | null;
  decision_note: string | null;
  ordered_at: string | null;
  received_at: string | null;
  created_at: string;
}

export interface PurchaseLine {
  id?: string;
  request_id?: string;
  item_id: string | null;
  item_name: string;
  category: string;
  unit: string;
  qty: number;
  unit_cost: number;
  line_total: number;
  notes?: string | null;
}

export const PURCHASE_STATUS_LABEL: Record<PurchaseStatus, string> = {
  draft: 'Draft',
  pending_approval: 'Awaiting approval',
  changes_requested: 'Sent back for changes',
  approved: 'Approved',
  rejected: 'Rejected',
  ordered: 'Ordered',
  received: 'Received into stock',
  cancelled: 'Cancelled',
};

export const OPEN_STATUSES: PurchaseStatus[] = ['draft', 'pending_approval', 'changes_requested', 'approved', 'ordered'];

export function lineTotal(line: Pick<PurchaseLine, 'qty' | 'unit_cost'>) {
  return round2(Number(line.qty || 0) * Number(line.unit_cost || 0));
}

export function requestTotal(lines: Pick<PurchaseLine, 'qty' | 'unit_cost'>[]) {
  return round2(lines.reduce((sum, l) => sum + lineTotal(l), 0));
}

function audit(
  action: string,
  req: Pick<PurchaseRequest, 'id' | 'request_no'>,
  userId: string,
  userName: string,
  details: Record<string, unknown>,
) {
  return logAction({
    action,
    target_type: 'purchase_request',
    target_id: req.id,
    target_name: req.request_no || `PR-${req.id.slice(0, 8)}`,
    user_id: userId,
    user_name: userName,
    details: JSON.stringify(details),
  });
}

function summaryOf(req: Pick<PurchaseRequest, 'request_no' | 'id'>, lines: PurchaseLine[]) {
  const head = lines[0]?.item_name || 'purchase';
  const rest = lines.length > 1 ? ` +${lines.length - 1} more` : '';
  return `${req.request_no || `PR-${req.id.slice(0, 8)}`}: ${head}${rest}`;
}

export async function listRequests(limit = 100) {
  const { data, error } = await supabase
    .from('purchase_requests')
    .select('*')
    .eq('is_deleted', false)
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw error;
  return (data ?? []) as unknown as PurchaseRequest[];
}

export async function listLines(requestId: string) {
  const { data, error } = await supabase
    .from('purchase_request_lines')
    .select('*')
    .eq('request_id', requestId)
    .order('created_at')
    .limit(200);
  if (error) throw error;
  return (data ?? []) as unknown as PurchaseLine[];
}

/**
 * Create a request. FX is frozen at save time: a rate the user typed wins,
 * otherwise the live market rate, otherwise the workspace fallback.
 */
export async function createRequest(input: {
  lines: PurchaseLine[];
  supplier?: string | null;
  purpose?: string | null;
  requester_note?: string | null;
  urgency?: PurchaseRequest['urgency'];
  currency: string;
  manualFxRate?: number | null;
  submit: boolean;
  userId: string;
  requesterName?: string | null;
}) {
  if (!input.lines.length) throw new Error('Add at least one item to the request');

  const total = requestTotal(input.lines);
  const fx = await resolveFxAtSave(
    input.currency,
    Number(input.manualFxRate || 0),
    input.manualFxRate ? 'entered manually' : 'live',
    getLiveFxRates,
  );
  const totalUsd = input.currency === BASE_CURRENCY ? total : round2(total / fx.rate);

  const { data, error } = await supabase
    .from('purchase_requests')
    .insert({
      status: input.submit ? 'pending_approval' : 'draft',
      urgency: input.urgency || 'normal',
      supplier: input.supplier || null,
      purpose: input.purpose || null,
      requester_note: input.requester_note || null,
      currency: input.currency,
      fx_rate: round6(fx.rate),
      estimated_total: total,
      estimated_total_usd: totalUsd,
      requested_by: input.userId,
      submitted_at: input.submit ? new Date().toISOString() : null,
      request_no: `PR-${Date.now().toString(36).toUpperCase()}`,
    } as never)
    .select()
    .single();
  if (error) throw error;
  const req = data as unknown as PurchaseRequest;

  const payload = input.lines.map((l) => ({
    request_id: req.id,
    item_id: l.item_id,
    item_name: l.item_name,
    category: l.category,
    unit: l.unit,
    qty: Number(l.qty || 0),
    unit_cost: Number(l.unit_cost || 0),
    line_total: lineTotal(l),
    notes: l.notes || null,
  }));
  const { error: lineErr } = await supabase.from('purchase_request_lines').insert(payload as never);
  if (lineErr) throw lineErr;

  await audit(
    input.submit ? 'purchase_request.submitted' : 'purchase_request.drafted',
    req,
    input.userId,
    input.requesterName || 'Team member',
    { total, currency: input.currency, fx_rate: fx.rate, fx_source: fx.source, lines: payload.length },
  );

  if (input.submit) {
    // Template routes this to admins / heads of department.
    await sendNotification({
      eventType: 'purchase_request.submitted',
      placeholders: {
        requester: input.requesterName || 'A team member',
        summary: summaryOf(req, input.lines),
        amount: `${input.currency} ${total.toFixed(2)}`,
      },
      link: '/inventory?tab=purchases',
      actorUserId: input.userId,
    } as never);
    await notifyClinicApprovers(req.id, {
      eventType: 'purchase_request.submitted',
      placeholders: {
        requester: input.requesterName || 'A team member',
        summary: summaryOf(req, input.lines),
        amount: `${input.currency} ${total.toFixed(2)}`,
      },
      link: '/inventory?tab=purchases',
      actorUserId: input.userId,
    });
  }

  return req;
}


/** Also alert the owners of the requester's clinic (they may not be app admins). */
async function notifyClinicApprovers(requestId: string, payload: Record<string, unknown>) {
  const { data } = await supabase.rpc('purchase_request_approvers' as never, { _request: requestId } as never);
  const ids = ((data as unknown as string[] | null) ?? []).filter((id) => id && id !== payload.actorUserId);
  for (const userId of ids) {
    await sendNotification({ ...payload, userId } as never);
  }
}

/** Requester submits a draft (or a returned request) for approval. */
export async function submitForApproval(req: PurchaseRequest, actorUserId: string, requesterName?: string | null) {
  const { error } = await supabase
    .from('purchase_requests')
    .update({ status: 'pending_approval' } as never)
    .eq('id', req.id);
  if (error) throw error;

  const lines = await listLines(req.id);
  await audit(
    'purchase_request.submitted', req, actorUserId, requesterName || 'Team member',
    { from: req.status, total: req.estimated_total, currency: req.currency },
  );
  await sendNotification({
    eventType: 'purchase_request.submitted',
    placeholders: {
      requester: requesterName || 'A team member',
      summary: summaryOf(req, lines),
      amount: `${req.currency} ${Number(req.estimated_total).toFixed(2)}`,
    },
    link: '/inventory?tab=purchases',
    actorUserId,
  } as never);
  await notifyClinicApprovers(req.id, {
    eventType: 'purchase_request.submitted',
    placeholders: {
      requester: requesterName || 'A team member',
      summary: summaryOf(req, lines),
      amount: `${req.currency} ${Number(req.estimated_total).toFixed(2)}`,
    },
    link: '/inventory?tab=purchases',
    actorUserId,
  });
}

/**
 * Head of department / admin decision. The internal note is mandatory for
 * anything other than a plain approval and is never shown outside the clinic.
 */
export async function decideRequest(
  req: PurchaseRequest,
  decision: 'approved' | 'rejected' | 'changes_requested',
  note: string,
  actorUserId: string,
  deciderName?: string | null,
) {
  if (decision !== 'approved' && !note.trim()) {
    throw new Error('Give an internal reason so the requester knows what to change');
  }
  const { error } = await supabase
    .from('purchase_requests')
    .update({ status: decision, decision_note: note.trim() || null } as never)
    .eq('id', req.id);
  if (error) throw error;

  const lines = await listLines(req.id);
  await audit(
    `purchase_request.${decision}`, req, actorUserId, deciderName || 'Head of department',
    {
      previous_status: req.status,
      new_status: decision,
      internal_reason: note.trim() || null,
      total: req.estimated_total,
      currency: req.currency,
    },
  );
  if (req.requested_by) {
    await sendNotification({
      userId: req.requested_by,
      eventType: `purchase_request.${decision}`,
      placeholders: {
        summary: summaryOf(req, lines),
        decider: deciderName || 'The head of department',
        reason: note.trim(),
      },
      link: '/inventory?tab=purchases',
      actorUserId,
    } as never);
  }
}

/** Approved purchase placed with the supplier. */
export async function markOrdered(req: PurchaseRequest, actorUserId: string, actorName?: string | null) {
  const { error } = await supabase
    .from('purchase_requests')
    .update({ status: 'ordered' } as never)
    .eq('id', req.id);
  if (error) throw error;
  await audit(
    'purchase_request.ordered', req, actorUserId, actorName || 'Team member',
    { supplier: req.supplier, total: req.estimated_total, currency: req.currency },
  );
}

/** Goods arrived: stock goes up for every linked item, with a movement record. */
export async function receiveRequest(req: PurchaseRequest, notes: string | undefined, actorUserId: string, actorName?: string | null) {
  const { data, error } = await supabase.rpc('receive_purchase_request' as never, {
    _request_id: req.id,
    _notes: notes || null,
  } as never);
  if (error) throw error;

  const lines = await listLines(req.id);
  await audit(
    'purchase_request.received', req, actorUserId, actorName || 'Team member',
    { notes: notes || null, result: data },
  );
  await sendNotification({
    eventType: 'purchase_request.received',
    placeholders: { summary: summaryOf(req, lines) },
    link: '/inventory?tab=purchases',
    actorUserId,
  } as never);
  return data as unknown as { ok: boolean; lines_stocked: number };
}

export async function cancelRequest(req: PurchaseRequest, reason: string, actorUserId: string, actorName?: string | null) {
  const { error } = await supabase
    .from('purchase_requests')
    .update({ status: 'cancelled', decision_note: reason || null } as never)
    .eq('id', req.id);
  if (error) throw error;
  await audit(
    'purchase_request.cancelled', req, actorUserId, actorName || 'Team member',
    { previous_status: req.status, internal_reason: reason || null },
  );
}
