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

export interface ClinicalProposal {
  summary?: string;
  primary_intent?: string;
  findings?: { description: string; tooth_numbers?: string[]; severity?: string; icd10_codes?: string[] }[];
  plan_name?: string;
  procedures?: { procedure_name: string; tooth_numbers?: string[]; fee?: number; units?: number; code?: string }[];
  soap?: { subjective?: string; objective?: string; assessment?: string; plan_text?: string };
  tooth_chart?: { tooth: string; condition: string; surfaces?: string[]; note?: string }[];
  event_note?: string;
  kb_candidate?: { is_generic: boolean; title?: string; summary?: string; tags?: string[] };
}

export interface PickFlags {
  findings?: boolean;
  plan?: boolean;
  soap?: boolean;
  chart?: boolean;
  event?: boolean;
  knowledge?: boolean;
}

export interface ApplyContext {
  patientId: string;
  providerId: string;
  source: 'ai-voice' | 'ai-snap';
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
): Promise<{ writes: number; planOptionId?: string; findingIds: string[] }> {
  let writes = 0;
  let planOptionId: string | undefined;
  const findingIds: string[] = [];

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
      }
    }
  }

  // 2) Tooth chart — store each chart entry as a finding so the dental chart picks it up
  //    (dental chart in this app reads clinical_findings; no separate chart table).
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
      }
    }
  }

  // 4) SOAP note
  if (picks.soap && proposal.soap && (proposal.soap.subjective || proposal.soap.objective || proposal.soap.assessment || proposal.soap.plan_text)) {
    const { data, error } = await supabase.from('clinical_notes').insert({
      patient_id: ctx.patientId,
      provider_id: ctx.providerId,
      note_type: 'SOAP',
      subjective: proposal.soap.subjective ?? null,
      objective: proposal.soap.objective ?? null,
      assessment: proposal.soap.assessment ?? null,
      plan_text: proposal.soap.plan_text ?? null,
      ai_generated: true,
    } as never).select('id').single();
    if (!error) {
      writes += 1;
      const refId = (data as { id: string } | null)?.id;
      await ledger(ctx, `SOAP note added`, refId);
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
      const { error } = await supabase.functions.invoke('kb-ingest', {
        body: {
          title: proposal.kb_candidate.title ?? proposal.summary ?? 'Untitled',
          source_type: 'note',
          raw_text: rawText,
        },
      });
      if (!error) writes += 1;
    } catch (e) {
      console.warn('[apply-clinical] kb-ingest failed', e);
    }
  }

  return { writes, planOptionId, findingIds };
}
