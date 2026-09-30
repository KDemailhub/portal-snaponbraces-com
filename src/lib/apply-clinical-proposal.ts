/**
 * applyClinicalProposal — single writer used by both Voice-to-Clinical and
 * Snap AI Review. Each ticked block writes its domain row + ONE patient_notes
 * ledger row (dedup index on body+source+source_ref_id keeps re-runs idempotent).
 *
 * Source tags:
 *   - 'ai-voice'  → Voice-to-Clinical recorder
 *   - 'ai-snap'   → Snap capture AI Review
 */
import { supabase } from '@/integrations/supabase/client';
import { kbIngest } from '@/lib/kb-ingest.functions';
import { createInvoice, recordReceipt } from '@/services/billing';
import { BASE_CURRENCY, round2 } from '@/lib/money';
import { bookingLinkGenerate } from '@/lib/booking-link-generate.functions';
import { getPublicUrl } from '@/lib/share-utils';

export interface ExecutionUpdate {
  procedure_id: string;
  procedure_name: string;
  current_status: string;
  proposed_status: 'in_progress' | 'completed';
  completed_teeth?: string[];
  materials_used?: string[];
  notes?: string;
}

export interface PrescriptionLine {
  medication: string;
  dosage?: string;
  frequency?: string;
  duration?: string;
  instructions?: string;
}

export interface BillingProposal {
  currency?: string;
  total_amount?: number;
  paid_amount?: number;
  payment_method?: string;
  note?: string;
}

export interface FollowupProposal {
  days?: number;
  purpose?: string;
}

export interface ClinicalProposal {
  summary?: string;
  primary_intent?: string;
  findings?: { description: string; tooth_numbers?: string[]; severity?: string; icd10_codes?: string[] }[];
  plan_name?: string;
  procedures?: { procedure_name: string; tooth_numbers?: string[]; fee?: number; units?: number; code?: string }[];
  /** SOAP retained in type for backward compat but no longer surfaced/written. */
  soap?: { subjective?: string; objective?: string; assessment?: string; plan_text?: string };
  tooth_chart?: { tooth: string; condition: string; surfaces?: string[]; note?: string }[];
  event_note?: string;
  kb_candidate?: { is_generic: boolean; title?: string; summary?: string; tags?: string[] };
  execution_updates?: ExecutionUpdate[];
  prescriptions?: PrescriptionLine[];
  billing?: BillingProposal;
  followup?: FollowupProposal;
}

export interface PickFlags {
  findings?: boolean;
  plan?: boolean;
  chart?: boolean;
  event?: boolean;
  knowledge?: boolean;
  execution?: boolean;
  prescriptions?: boolean;
  billing?: boolean;
  followup?: boolean;
}

export interface ApplyContext {
  patientId: string;
  providerId: string;
  source: 'ai-voice' | 'ai-snap';
  /** Needed for the invoice block — invoices store the project name on the row. */
  patientName?: string | null;
}


async function ledger(ctx: ApplyContext, body: string, sourceRefId?: string) {
  await supabase.from('patient_notes').insert({
    patient_id: ctx.patientId,
    author_id: ctx.providerId,
    source: ctx.source,
    source_ref_id: sourceRefId ?? null,
    body,
    tags: [],
  } as never);
}

export async function applyClinicalProposal(
  ctx: ApplyContext,
  proposal: ClinicalProposal,
  picks: PickFlags,
): Promise<{ writes: number; planOptionId?: string; findingIds: string[]; bookingUrl?: string }> {
  let writes = 0;
  let planOptionId: string | undefined;
  const findingIds: string[] = [];
  const blockErrors: string[] = [];
  let bookingUrl: string | undefined;

  // 1) Findings
  if (picks.findings && proposal.findings?.length) {
    const rows = proposal.findings
      .filter((f) => (f.description || '').trim())
      .map((f) => ({
        patient_id: ctx.patientId,
        provider_id: ctx.providerId,
        finding_description: f.description.trim(),
        tooth_numbers: f.tooth_numbers ?? [],
        icd10_codes: f.icd10_codes ?? [],
        severity: f.severity && f.severity !== 'unspecified' ? f.severity : 'moderate',
        status: 'active',
        created_by: ctx.providerId,
      }));
    if (rows.length) {
      const { data, error } = await supabase.from('clinical_findings').insert(rows as never).select('id');
      if (!error) {
        (data ?? []).forEach((r: { id: string }) => findingIds.push(r.id));
        writes += rows.length;
        const summary = rows.map((r) => `${r.finding_description}${r.tooth_numbers.length ? ` (${r.tooth_numbers.join(',')})` : ''}`).join('; ');
        await ledger(ctx, `Findings · ${summary}`);
      } else {
        console.error('[apply-clinical] findings insert failed', error);
        blockErrors.push(`Findings: ${error.message}`);
      }
    }
  }

  // 2) Tooth chart — store each chart entry as a finding so the dental chart picks it up
  if (picks.chart && proposal.tooth_chart?.length) {
    const rows = proposal.tooth_chart
      .filter((c) => c.tooth && c.condition)
      .map((c) => ({
        patient_id: ctx.patientId,
        provider_id: ctx.providerId,
        finding_description: `[chart] ${c.condition}${c.surfaces?.length ? ` · ${c.surfaces.join('')}` : ''}${c.note ? ` — ${c.note}` : ''}`,
        tooth_numbers: [c.tooth],
        severity: 'moderate',
        status: 'active',
        created_by: ctx.providerId,
      }));
    if (rows.length) {
      const { error } = await supabase.from('clinical_findings').insert(rows as never);
      if (!error) {
        writes += rows.length;
        const summary = rows.map((r) => `${r.tooth_numbers[0]}:${r.finding_description.replace('[chart] ', '')}`).join('; ');
        await ledger(ctx, `Chart · ${summary}`);
      } else {
        console.error('[apply-clinical] chart insert failed', error);
        blockErrors.push(`Chart: ${error.message}`);
      }
    }
  }

  // 3) Plan as PROPOSED — that's the approval gate.
  if (picks.plan && proposal.procedures?.length) {
    const procs = proposal.procedures
      .filter((p) => (p.procedure_name || '').trim())
      .map((p) => ({
        procedure_name: p.procedure_name.trim(),
        code: p.code ?? '',
        tooth_numbers: p.tooth_numbers ?? [],
        fee: Number(p.fee ?? 0),
        units: Number(p.units ?? 1),
      }));
    if (procs.length) {
      const total = procs.reduce((s, p) => s + p.fee * p.units, 0);
      const optionName = (proposal.plan_name || proposal.summary || 'AI proposal').slice(0, 60);
      const { data, error } = await supabase.from('treatment_plan_options').insert({
        patient_id: ctx.patientId,
        finding_ids: findingIds,
        option_name: `AI · ${optionName}`,
        procedures: procs as never,
        total_estimate: total,
        status: 'proposed',
        created_by: ctx.providerId,
      } as never).select('id').single();
      if (!error && data) {
        planOptionId = (data as { id: string }).id;
        writes += 1;
        await ledger(ctx, `Plan proposed · ${procs.map((p) => `${p.procedure_name}${p.tooth_numbers.length ? ` (${p.tooth_numbers.join(',')})` : ''}`).join(' + ')}  → review`, planOptionId);
      } else if (error) {
        console.error('[apply-clinical] plan insert failed', error);
        blockErrors.push(`Plan: ${error.message}`);
      }
    }
  }

  // 4) Execution updates — apply directly to procedure_records, ledger each.
  if (picks.execution && proposal.execution_updates?.length) {
    for (const u of proposal.execution_updates) {
      const patch: Record<string, unknown> = { status: u.proposed_status };
      if (u.proposed_status === 'in_progress') {
        patch.start_time = new Date().toISOString();
        patch.provider_id = ctx.providerId;
      }
      if (u.proposed_status === 'completed') {
        patch.end_time = new Date().toISOString();
        patch.completed_by = ctx.providerId;
        patch.completed_at = new Date().toISOString();
        patch.billing_status = 'unbilled';
        const { data: cur } = await supabase.from('procedure_records').select('performed_by_entity_id, procedure_name').eq('id', u.procedure_id).maybeSingle();
        const { ensurePerformer } = await import('@/lib/performer');
        const performer = await ensurePerformer(ctx.providerId as string, (cur as any)?.performed_by_entity_id, (cur as any)?.procedure_name);
        if (!performer) { blockErrors.push('Execution: pick who performed the procedure to complete it.'); continue; }
        patch.performed_by_entity_id = performer;
        if (u.notes) patch.notes = u.notes;
      }
      const { error } = await supabase.from('procedure_records').update(patch as never).eq('id', u.procedure_id);
      if (!error) {
        writes += 1;
      } else {
        console.error('[apply-clinical] execution update failed', error);
        blockErrors.push(`Execution: ${error.message}`);
      }
    }
  }

  // 5) Plain timeline event note
  if (picks.event && proposal.event_note?.trim()) {
    await ledger(ctx, `Event · ${proposal.event_note.trim()}`);
    writes += 1;
  }

  // 6) Knowledge candidate (PHI-scrubbed) → kb-ingest
  if (picks.knowledge && proposal.kb_candidate?.is_generic) {
    try {
      const scrub = (s?: string) => (s ?? '')
        .replace(/\b\d{10,}\b/g, '[redacted-id]')
        .replace(/\b[\w.+-]+@[\w-]+\.[\w.-]+\b/gi, '[redacted-email]')
        .replace(/\b(mr|mrs|ms|dr)\.?\s+[A-Z][a-z]+/g, '[redacted-name]');
      const rawText = [proposal.kb_candidate.title, proposal.kb_candidate.summary, scrub(proposal.summary)].filter(Boolean).join('\n\n');
      await kbIngest({
        data: {
          title: proposal.kb_candidate.title ?? proposal.summary ?? 'Untitled',
          source_type: 'note',
          raw_text: rawText,
        },
      });
      writes += 1;
    } catch (e) {
      console.warn('[apply-clinical] kb-ingest failed', e);
    }
  }

  // 7) Prescriptions — one clinical note carrying the medicines, plus a ledger line.
  if (picks.prescriptions && proposal.prescriptions?.length) {
    const lines = proposal.prescriptions
      .filter((p) => (p.medication || '').trim())
      .map((p) => [
        p.medication.trim(),
        p.dosage?.trim(),
        p.frequency?.trim(),
        p.duration?.trim(),
        p.instructions?.trim(),
      ].filter(Boolean).join(' · '));
    if (lines.length) {
      const { error } = await supabase.from('clinical_notes').insert({
        patient_id: ctx.patientId,
        provider_id: ctx.providerId,
        note_type: 'prescription',
        plan_text: lines.join('\n'),
        ai_generated: true,
      } as never);
      if (!error) {
        writes += 1;
        await ledger(ctx, `Prescription · ${lines.join(' | ')}`);
      } else {
        console.error('[apply-clinical] prescription insert failed', error);
        blockErrors.push(`Prescription: ${error.message}`);
      }
    }
  }

  // 8) Billing — a draft invoice (FX resolved and frozen by services/billing)
  //    plus a receipt when money actually changed hands.
  if (picks.billing && Number(proposal.billing?.total_amount ?? 0) > 0) {
    const bill = proposal.billing!;
    const total = round2(bill.total_amount);
    const paid = round2(bill.paid_amount ?? 0);
    const name = (ctx.patientName || '').trim();
    if (!name) {
      blockErrors.push('Billing: the project name is needed before an invoice can be raised.');
    } else {
      try {
        const currency = (bill.currency || '').trim().toUpperCase() || BASE_CURRENCY;
        const res = await createInvoice({
          user_id: ctx.providerId,
          patient_id: ctx.patientId,
          patient_name: name,
          status: 'draft',
          amount_usd: total,
          currency_local: currency,
          balance_due: round2(total - paid),
          items: [{
            description: (proposal.summary || bill.note || 'Treatment').slice(0, 120),
            hsn: '9993', qty: 1, rate: total, disc_pct: 0, gst_pct: 0,
          }] as never,
        }, { force: true });
        if (!res.saved) {
          throw new Error(('error' in res && res.error) || 'Invoice could not be saved');
        }
        const invoice = res.data as { id: string; exchange_rate?: number | null; currency_local?: string | null; invoice_number?: string | null };
        const invoiceId = invoice.id;
        writes += 1;
        await ledger(ctx, `Invoice raised · ${currency} ${total}`, invoiceId);

        if (paid > 0) {
          const receipt = await recordReceipt({
            invoiceId,
            patientId: ctx.patientId,
            amount: paid,
            paymentDate: new Date().toISOString().slice(0, 10),
            paymentMethod: (bill.payment_method || 'cash').toLowerCase(),
            notes: bill.note ?? null,
            currencyLocal: invoice.currency_local || currency,
            fxRate: Number(invoice.exchange_rate) || 1,
            invoiceUpdate: {
              status: paid >= total ? 'paid' : 'draft',
              balance_due: round2(total - paid),
              is_locked: paid >= total,
            },
            previousStatus: 'draft',
            invoiceNumber: invoice.invoice_number ?? undefined,
          });
          if (receipt.saved) {
            writes += 1;
            await ledger(ctx, `Payment received · ${currency} ${paid}`, invoiceId);
          } else {
            console.error('[apply-clinical] receipt insert failed', receipt.error);
            blockErrors.push(`Payment: ${receipt.error}`);
          }
        }
      } catch (e) {
        console.error('[apply-clinical] billing failed', e);
        blockErrors.push(`Billing: ${e instanceof Error ? e.message : 'invoice failed'}`);
      }
    }
  }

  // 9) Follow-up — create a patient-bound booking link. A spoken interval is
  // guidance, not consent to invent an appointment time on the calendar.
  if (picks.followup && Number(proposal.followup?.days ?? 0) > 0) {
    const days = Math.max(1, Math.round(Number(proposal.followup!.days)));
    const purpose = (proposal.followup!.purpose || 'Follow-up').trim();
    try {
      const issued = await bookingLinkGenerate({ data: {
        provider_user_id: ctx.providerId,
        scope: 'patient_companion',
        patient_id: ctx.patientId,
        purpose: `${purpose} · recommended in ${days} day${days === 1 ? '' : 's'}`,
        ttl_minutes: 60 * 24 * 30,
        max_uses: 10,
        pin: null,
      } });
      bookingUrl = getPublicUrl(`/b/${issued.token}`);
      writes += 1;
      // Keep the raw link in the timeline: the stored token is a one-way hash,
      // so this note is the only durable place it can be read again.
      await ledger(ctx, `Follow-up requested · in ${days} day${days === 1 ? '' : 's'} — ${purpose}\nBooking link: ${bookingUrl}`, issued.id);

    } catch (e) {
      console.error('[apply-clinical] booking link failed', e);
      blockErrors.push(`Follow-up: ${e instanceof Error ? e.message : 'booking link failed'}`);
    }
  }

  if (blockErrors.length) {
    throw new Error(blockErrors.join('\n'));
  }

  return { writes, planOptionId, findingIds, bookingUrl };

}
