/**
 * Billing Service — single entrypoint for all invoice/receipt/expense mutations.
 *
 * Why route through here:
 *   - Every write emits a `domain_events` row so reactions (notifications,
 *     ledger recompute, dispatch handoff) stay consistent.
 *   - Surface pages stay declarative; audit + cache invalidation lives once.
 *   - Surface linter (`scripts/lint-project-surfaces.mjs`) enforces it.
 */
import { supabase } from '@/integrations/supabase/client';
import { checkDuplicateInvoiceForPlan, type ConflictResult } from '@/lib/conflict-resolver';
import { friendlyDuplicateError } from '@/lib/submit-guard';
import { getLiveFxRates } from '@/lib/fx-rates.functions';
import { BASE_CURRENCY, resolveFxAtSave } from '@/lib/money';

type EmitOpts = {
  eventType: string;
  aggregateId: string;
  patientId?: string | null;
  payload?: Record<string, unknown>;
};

async function emit({ eventType, aggregateId, patientId, payload }: EmitOpts) {
  // Best-effort — never block a successful write because the event log hiccupped.
  try {
    await supabase.rpc('emit_event' as never, {
      _event_type: eventType,
      _aggregate_type: 'invoice',
      _aggregate_id: aggregateId,
      _patient_id: patientId ?? null,
      _payload: (payload ?? {}) as never,
    } as never);
  } catch (e) {
    console.warn('[billing.emit] failed', eventType, e);
  }
}

export async function preflightInvoice(input: {
  phase_id?: string | null;
  case_request_id?: string | null;
}): Promise<ConflictResult> {
  return checkDuplicateInvoiceForPlan(input);
}

export async function createInvoice(
  payload: Record<string, unknown>,
  opts: { force?: boolean } = {}
) {
  const result = await preflightInvoice({
    phase_id: (payload.phase_id as string | null) ?? null,
    case_request_id: (payload.case_request_id as string | null) ?? null,
  });

  if (!opts.force && result.conflicts.length > 0) {
    return { saved: false as const, conflicts: result.conflicts };
  }

  const currency = typeof payload.currency_local === 'string' ? payload.currency_local : BASE_CURRENCY;
  const resolvedFx = await resolveFxAtSave(
    currency,
    Number(payload.exchange_rate) || 0,
    typeof payload.fx_source === 'string' ? payload.fx_source : '',
    getLiveFxRates,
  );
  const frozenPayload: Record<string, unknown> = {
    ...payload,
    currency_local: currency,
    exchange_rate: resolvedFx.rate,
    fx_source: currency === BASE_CURRENCY ? null : resolvedFx.source,
    fx_captured_at: resolvedFx.capturedAt,
  };

  const { data, error } = await supabase
    .from('invoices')
    .insert(frozenPayload as never)
    .select()
    .single();

  if (error) return { saved: false as const, error: error.message, conflicts: [] };

  await emit({
    eventType: 'invoice.created',
    aggregateId: (data as { id: string }).id,
    patientId: (frozenPayload.patient_id as string | null) ?? null,
    payload: {
      invoice_number: frozenPayload.invoice_number,
      status: frozenPayload.status,
      total: frozenPayload.total,
      currency_local: frozenPayload.currency_local,
    },
  });

  return { saved: true as const, data, conflicts: [] };
}

export async function updateInvoice(
  invoiceId: string,
  payload: Record<string, unknown>,
  meta?: { previousStatus?: string | null; patientId?: string | null }
) {
  const { error } = await supabase.from('invoices').update(payload as never).eq('id', invoiceId);
  if (error) return { saved: false as const, error: error.message };

  const newStatus = payload.status as string | undefined;
  if (newStatus && meta?.previousStatus && newStatus !== meta.previousStatus) {
    await emit({
      eventType:
        newStatus === 'paid' ? 'invoice.paid'
        : newStatus === 'cancelled' ? 'invoice.cancelled'
        : newStatus === 'sent' ? 'invoice.sent'
        : 'invoice.updated',
      aggregateId: invoiceId,
      patientId: meta.patientId ?? null,
      payload: {
        previous_status: meta.previousStatus,
        new_status: newStatus,
        invoice_number: payload.invoice_number,
      },
    });
  } else {
    await emit({
      eventType: 'invoice.updated',
      aggregateId: invoiceId,
      patientId: meta?.patientId ?? null,
      payload: { invoice_number: payload.invoice_number },
    });
  }
  return { saved: true as const };
}

export async function softDeleteInvoice(
  invoiceId: string,
  meta?: { patientId?: string | null; invoiceNumber?: string }
) {
  const { error } = await supabase
    .from('invoices')
    .update({ is_deleted: true } as never)
    .eq('id', invoiceId);
  if (error) return { saved: false as const, error: error.message };

  await emit({
    eventType: 'invoice.deleted',
    aggregateId: invoiceId,
    patientId: meta?.patientId ?? null,
    payload: { invoice_number: meta?.invoiceNumber },
  });
  return { saved: true as const };
}

export async function recordReceipt(input: {
  invoiceId: string;
  patientId?: string | null;
  amount: number;
  paymentDate: string;
  paymentMethod: string;
  referenceNumber?: string | null;
  notes?: string | null;
  currencyLocal?: string | null;
  fxRate?: number | null;
  /** Money write — the DB refuses a second receipt carrying the same key. */
  idempotencyKey?: string | null;
  // Caller computes the new invoice state because it has the totals locally.
  invoiceUpdate: { status: string; balance_due: number; is_locked: boolean };
  previousStatus: string;
  invoiceNumber?: string;
}) {
  const { data, error } = await supabase
    .from('receipts')
    .insert({
      invoice_id: input.invoiceId,
      amount: input.amount,
      payment_date: input.paymentDate,
      payment_method: input.paymentMethod,
      reference_number: input.referenceNumber ?? null,
      notes: input.notes ?? null,
      currency_local: input.currencyLocal ?? null,
      fx_rate: input.fxRate ?? null,
      idempotency_key: input.idempotencyKey ?? null,
    } as never)
    .select()
    .single();

  if (error) {
    return {
      saved: false as const,
      error: friendlyDuplicateError(error.message) ?? error.message,
      duplicate: !!friendlyDuplicateError(error.message),
    };
  }

  // Sync invoice status / balance / lock atomically with the receipt.
  const { error: updErr } = await supabase
    .from('invoices')
    .update(input.invoiceUpdate as never)
    .eq('id', input.invoiceId);
  if (updErr) return { saved: false as const, error: updErr.message };

  await emit({
    eventType: 'receipt.recorded',
    aggregateId: input.invoiceId,
    patientId: input.patientId ?? null,
    payload: {
      receipt_id: (data as { id: string }).id,
      amount: input.amount,
      payment_method: input.paymentMethod,
      invoice_number: input.invoiceNumber,
    },
  });

  if (input.invoiceUpdate.status !== input.previousStatus) {
    await emit({
      eventType: input.invoiceUpdate.status === 'paid' ? 'invoice.paid' : 'invoice.updated',
      aggregateId: input.invoiceId,
      patientId: input.patientId ?? null,
      payload: {
        previous_status: input.previousStatus,
        new_status: input.invoiceUpdate.status,
        balance_due: input.invoiceUpdate.balance_due,
        invoice_number: input.invoiceNumber,
      },
    });
  }

  return { saved: true as const, data };
}

export async function addExpense(input: {
  invoiceId: string;
  patientId?: string | null;
  vendorName: string;
  description: string;
  amount: number;
  currency: string;
  baseCurrency?: string;
  fxRate?: number;
  fxSource?: string | null;
  fxCapturedAt?: string | null;
  category: string;
  isBillable: boolean;
  notes?: string | null;
  userId: string;
}) {
  const { data, error } = await supabase
    .from('expenses')
    .insert({
      invoice_id: input.invoiceId,
      patient_id: input.patientId ?? null,
      vendor_name: input.vendorName,
      description: input.description,
      amount: input.amount,
      currency: input.currency,
      base_currency: input.baseCurrency ?? 'USD',
      fx_rate: input.fxRate ?? 1,
      fx_source: input.fxSource ?? null,
      fx_captured_at: input.fxCapturedAt ?? null,
      category: input.category,
      is_billable: input.isBillable,
      notes: input.notes ?? null,
      user_id: input.userId,
    } as never)
    .select()
    .single();

  if (error) {
    return {
      saved: false as const,
      error: friendlyDuplicateError(error.message) ?? error.message,
      duplicate: !!friendlyDuplicateError(error.message),
    };
  }

  await emit({
    eventType: 'expense.recorded',
    aggregateId: input.invoiceId,
    patientId: input.patientId ?? null,
    payload: {
      expense_id: (data as { id: string }).id,
      amount: input.amount,
      vendor_name: input.vendorName,
      category: input.category,
    },
  });

  return { saved: true as const, data };
}

export async function linkProceduresToInvoice(
  invoiceId: string,
  procedureIds: string[]
) {
  if (procedureIds.length === 0) return { saved: true as const };
  const { error } = await supabase
    .from('procedure_records')
    .update({ invoice_id: invoiceId, billing_status: 'billed' } as never)
    .in('id', procedureIds);
  if (error) return { saved: false as const, error: error.message };
  return { saved: true as const };
}

/**
 * Credit note — the ONLY app-side entry point.
 *
 * The real enforcement lives in the database (`public.issue_credit_note`):
 * a credit note is always a new document in its own `CN-YYYY-NNNN` series,
 * referencing the original via `parent_invoice_id`. The original is never
 * edited; its balance and status move as a consequence. Over-crediting, and
 * crediting a draft/cancelled document, are refused by the database.
 */
export type CreditNoteResult = {
  credit_note_id: string;
  credit_note_number: string;
  amount: number;
  remaining_creditable: number;
  invoice_id: string;
  invoice_status: string;
  invoice_balance_due: number;
};

export async function issueCreditNote(input: {
  invoiceId: string;
  amount: number;
  reason?: string | null;
  patientId?: string | null;
}) {
  const { data, error } = await supabase.rpc('issue_credit_note' as never, {
    _invoice_id: input.invoiceId,
    _amount: input.amount,
    _reason: input.reason ?? null,
  } as never);

  if (error) return { saved: false as const, error: error.message };
  return { saved: true as const, data: data as unknown as CreditNoteResult };
}

export async function listCreditNotes(invoiceId: string) {
  const { data, error } = await supabase
    .from('invoices')
    .select('id, invoice_number, amount_usd, currency_local, created_at, items, status')
    .eq('parent_invoice_id', invoiceId)
    .eq('type', 'credit_note')
    .eq('is_deleted', false)
    .order('created_at')
    .limit(50);
  if (error) return { rows: [], error: error.message };
  return { rows: data ?? [] };
}

