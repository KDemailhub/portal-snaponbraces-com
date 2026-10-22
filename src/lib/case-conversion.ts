import { supabase } from '@/integrations/supabase/client';
import { CaseRequest, Preset } from '@/types';
import { resolveCrmContacts } from '@/lib/crm-resolve';
import { mergeUserIds, normalizeAssignmentSelection, parseAssignmentSelection } from '@/lib/case-assignment';
import { getItemSpec } from '@/lib/item-spec';
import { logAction } from '@/lib/audit';
import { sendPlanToProduction } from '@/lib/production-jobs';
import { sendNotification } from '@/lib/notifications';
import { getLiveFxRates } from '@/lib/fx-rates.functions';
import { resolveFxAtSave } from '@/lib/money';
import { caseRequestIsBillable, labSellerSnapshot, type LabSellerOrganisation } from '@/lib/lab-seller';
import { toast } from 'sonner';

export interface ConversionResult {
  patientId: string;
  phaseId: string;        // first phase id (back-compat)
  planIds: string[];
  invoiceId?: string;
}

/**
 * Rules-driven case request → project conversion.
 *
 * Reads structured rows from `case_request_items` (preferred) and creates
 *   1 case_request_item ⇄ 1 phase ⇄ 1 plan ⇄ 1 invoice line
 * writing the linkage IDs back to the item row so each billed phase resolves
 * to its invoice line and back.
 *
 * Falls back to the legacy `request_items` jsonb when no rows exist (so old
 * drafts continue to work). Idempotent via `case_requests.converted_at`.
 */
export async function convertCaseToProject(
  caseReq: CaseRequest,
  presets: Preset[],
  currentUserId: string,
): Promise<ConversionResult | null> {
  if ((caseReq as any).converted_at) return null;

  // Serialize concurrent conversions of the same case_request to prevent
  // duplicate-patient races (two tabs / two staff converting at once).
  try {
    await supabase.rpc('convert_case_advisory_lock' as any, { _case_id: caseReq.id } as any);
  } catch (e) {
    console.warn('convert_case_advisory_lock failed (continuing):', e);
  }

  // Re-read the row after the lock — a sibling transaction may have already
  // converted it while we were waiting.
  const { data: fresh } = await supabase
    .from('case_requests')
    .select('converted_at, patient_id, clinic_id, doctor_id, lab_id, company_id')
    .eq('id', caseReq.id)
    .maybeSingle();
  if ((fresh as any)?.converted_at) return null;

  // Clinic gate: the database refuses conversion without a resolved clinic
  // (trg_case_requests_require_clinic_on_convert). Check first so no patient,
  // phase or plan is created for a request that can never be marked converted.
  const links = {
    clinic_id: ((fresh as any)?.clinic_id as string | null) ?? null,
    doctor_id: ((fresh as any)?.doctor_id as string | null) ?? null,
    lab_id: ((fresh as any)?.lab_id as string | null) ?? null,
    company_id: ((fresh as any)?.company_id as string | null) ?? null,
  };
  if (!links.clinic_id) {
    toast.error('This request has no confirmed clinic yet. Resolve it in the identity review queue, then convert.');
    return null;
  }

  // ── 0b. Seller gate: a billable request must have a supplying lab whose
  // linked organisation carries a complete legal billing profile. Checked
  // before anything is written so a refused conversion leaves no half-state.
  let labSeller: ReturnType<typeof labSellerSnapshot> | null = null;
  {
    const { data: billRows } = await supabase
      .from('case_request_items')
      .select('rate, qty')
      .eq('case_request_id', caseReq.id)
      .limit(500);
    if (caseRequestIsBillable(billRows, (caseReq as any).request_items)) {
      if (!links.lab_id) {
        // Clients never pick a lab. Default to the single internal (central) lab
        // record — never guess when there is none or more than one.
        const { data: internalOrgs } = await supabase.from('organisations').select('id').eq('is_internal', true).limit(5);
        const ids = ((internalOrgs ?? []) as { id: string }[]).map(o => o.id);
        if (ids.length) {
          const { data: labs } = await supabase
            .from('settings_entities').select('id, entity_name')
            .eq('entity_type', 'lab').eq('is_deleted', false).in('org_id', ids).limit(5);
          if (labs && labs.length === 1) {
            const { error: le } = await supabase.from('case_requests')
              .update({ lab_id: labs[0].id, lab_name: labs[0].entity_name } as any).eq('id', caseReq.id);
            if (!le) { links.lab_id = labs[0].id; (caseReq as any).lab_name = labs[0].entity_name; }
          }
        }
      }
      if (!links.lab_id) {
        toast.error('This request has no confirmed lab. Resolve it in the identity review queue before converting a billable case.');
        return null;
      }
      const { data: labEntity } = await supabase
        .from('settings_entities')
        .select('id, entity_name, org_id')
        .eq('id', links.lab_id)
        .maybeSingle();
      let sellerOrg: LabSellerOrganisation | null = null;
      if ((labEntity as any)?.org_id) {
        const { data: org } = await supabase
          .from('organisations')
          .select('id, name, legal_name, billing_address, tax_identifier, invoice_prefix, invoice_footer, archived_at')
          .eq('id', (labEntity as any).org_id)
          .maybeSingle();
        sellerOrg = (org as LabSellerOrganisation | null) ?? null;
      }
      try {
        labSeller = labSellerSnapshot(sellerOrg, (labEntity as any)?.entity_name || caseReq.lab_name || '');
      } catch (e) {
        toast.error(e instanceof Error ? e.message : 'The supplying lab has no complete billing profile.');
        return null;
      }
    }
  }

  // ── 1. Resolve / create patient ──────────────────────────────────────────
  let patientId = caseReq.patient_id || null;
  if (!patientId && (fresh as any)?.patient_id) patientId = (fresh as any).patient_id;
  const dyn = (caseReq.dynamic_data as Record<string, any> | undefined) || {};
  const companyName = (dyn.company_name as string | null)?.trim() || null;

  if (!patientId) {
    const clinicVal = caseReq.clinic_name?.trim() || null;
    const doctorVal = caseReq.doctor_name?.trim() || null;
    const labVal = caseReq.lab_name?.trim() || null;

    let matchQuery = supabase
      .from('patients')
      .select('id')
      .eq('patient_name', caseReq.patient_name)
      .eq('user_id', caseReq.user_id);
    if (clinicVal) { matchQuery = matchQuery.eq('clinic_name', clinicVal); } else { matchQuery = matchQuery.or('clinic_name.is.null,clinic_name.eq.'); }
    if (doctorVal) { matchQuery = matchQuery.eq('doctor_name', doctorVal); } else { matchQuery = matchQuery.or('doctor_name.is.null,doctor_name.eq.'); }
    if (labVal) { matchQuery = matchQuery.eq('lab_name', labVal); } else { matchQuery = matchQuery.or('lab_name.is.null,lab_name.eq.'); }
    if (companyName) { matchQuery = matchQuery.eq('company_name', companyName); } else { matchQuery = matchQuery.or('company_name.is.null,company_name.eq.'); }

    const { data: existingMatch } = await matchQuery.order('created_at', { ascending: false }).limit(1).maybeSingle();
    if (existingMatch?.id) patientId = existingMatch.id;
  }

  // CRM + assignment resolution
  const crm = await resolveCrmContacts({
    company_name: companyName,
    clinic_name: caseReq.clinic_name,
    doctor_name: caseReq.doctor_name,
    lab_name: caseReq.lab_name,
  });
  const explicitAssignments = parseAssignmentSelection(dyn);
  const resolvedAssignments = normalizeAssignmentSelection(
    explicitAssignments.primaryUserId || crm.primaryUserId || null,
    mergeUserIds(explicitAssignments.secondaryUserIds, crm.entityCircleUserIds, caseReq.user_id),
  );

  if (!patientId) {
    const { data: newPatient, error } = await supabase.from('patients').insert({
      patient_name: caseReq.patient_name,
      patient_age: caseReq.patient_age,
      patient_sex: caseReq.patient_sex,
      user_id: caseReq.user_id,
      clinic_name: caseReq.clinic_name || null,
      doctor_name: caseReq.doctor_name || null,
      lab_name: caseReq.lab_name || null,
      company_name: companyName,
      clinic_id: links.clinic_id,
      doctor_id: links.doctor_id,
      lab_id: links.lab_id,
      company_id: links.company_id,
      primary_user_id: resolvedAssignments.primaryUserId,
      secondary_user_id: resolvedAssignments.secondaryUserIds[0] || null,
    }).select('id').single();
    if (error || !newPatient) return null;
    patientId = newPatient.id;
  } else {
    await supabase.from('patients').update({
      primary_user_id: resolvedAssignments.primaryUserId,
      secondary_user_id: resolvedAssignments.secondaryUserIds[0] || null,
    }).eq('id', patientId);
  }

  // ── 2. Load structured items (preferred) with legacy fallback ────────────
  const { data: itemRows } = await supabase
    .from('case_request_items')
    .select('*')
    .eq('case_request_id', caseReq.id)
    .order('sort_order', { ascending: true });

  type WorkItem = {
    rowId: string | null;       // case_request_items.id (null for legacy)
    preset: Preset | null;
    name: string;
    qty: number;
    rate: number;
    unit: string | null;
    archScope: string | null;
    toothSelection: string[];
    parameters: Record<string, any>;
    notes: string | null;
    sortOrder: number;
  };

  const presetById = new Map(presets.map(p => [p.id, p]));
  const presetByName = new Map(presets.filter(p => p.category === 'request_type').map(p => [p.name, p]));

  let workItems: WorkItem[] = [];
  if (itemRows && itemRows.length > 0) {
    workItems = itemRows.map((r: any, idx: number) => ({
      rowId: r.id,
      preset: r.preset_id ? (presetById.get(r.preset_id) || null) : null,
      name: r.item_name,
      qty: Number(r.qty) || 1,
      rate: Number(r.rate) || 0,
      unit: r.unit || null,
      archScope: r.arch_scope || null,
      toothSelection: Array.isArray(r.tooth_selection) ? r.tooth_selection.map(String) : [],
      parameters: (r.parameters && typeof r.parameters === 'object') ? r.parameters : {},
      notes: r.notes || null,
      sortOrder: r.sort_order ?? idx,
    }));
  } else {
    // Legacy fallback: derive from case_requests.request_items jsonb
    const rawLegacy = (caseReq as any).request_items;
    const legacy = Array.isArray(rawLegacy) ? rawLegacy : [];
    if (legacy.length > 0) {
      workItems = legacy.map((it: any, idx: number) => ({
        rowId: null,
        preset: it.preset_id ? (presetById.get(it.preset_id) || null) : (presetByName.get(it.request_type) || null),
        name: it.request_type || 'Treatment',
        qty: Number(it.qty) || 1,
        rate: Number(it.rate) || 0,
        unit: null, archScope: null, toothSelection: [], parameters: {}, notes: null,
        sortOrder: idx,
      }));
    } else if (caseReq.request_type) {
      workItems = [{
        rowId: null,
        preset: presetByName.get(caseReq.request_type) || null,
        name: caseReq.request_type,
        qty: 1, rate: 0, unit: null, archScope: null, toothSelection: [], parameters: {}, notes: null,
        sortOrder: 0,
      }];
    }
  }

  if (workItems.length === 0) {
    // Nothing to convert — still create a minimal phase so the patient page works.
    workItems = [{
      rowId: null, preset: null, name: caseReq.patient_name, qty: 1, rate: 0,
      unit: null, archScope: null, toothSelection: [], parameters: {}, notes: null, sortOrder: 0,
    }];
  }

  // ── 3. Determine starting phase order ────────────────────────────────────
  const { data: existingPhases } = await supabase
    .from('phases')
    .select('phase_order')
    .eq('patient_id', patientId)
    .order('phase_order', { ascending: false })
    .limit(1);
  let nextOrder = (existingPhases?.[0]?.phase_order ?? -1) + 1;

  // ── 4. Per-item: phase + plan ────────────────────────────────────────────
  const planIds: string[] = [];
  const phaseIds: string[] = [];
  const itemLinkUpdates: Array<{ rowId: string; phaseId: string }> = [];
  const itemPlans: Array<{ wi: WorkItem; planId: string; phaseId: string }> = [];

  for (const wi of workItems) {
    const spec = wi.preset ? getItemSpec(wi.preset) : null;
    const phaseName = spec?.phase_template || wi.name || `Phase ${nextOrder + 1}`;

    // ── Build rich snapshot of what the user submitted ──
    const snapshotLines: string[] = [];
    snapshotLines.push(`Source: ${wi.name}`);
    if (spec?.code) snapshotLines.push(`Code: ${spec.code}`);
    if (wi.archScope) snapshotLines.push(`Arch: ${wi.archScope}`);
    if (wi.toothSelection.length > 0) {
      snapshotLines.push(`Teeth: ${wi.toothSelection.join(', ')}`);
    }
    if (wi.parameters && Object.keys(wi.parameters).length > 0) {
      snapshotLines.push('Parameters:');
      for (const [tab, vals] of Object.entries(wi.parameters)) {
        if (!vals || typeof vals !== 'object') continue;
        const entries = Object.entries(vals as Record<string, any>)
          .filter(([, v]) => v !== null && v !== undefined && v !== '')
          .map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : v}`);
        if (entries.length > 0) {
          snapshotLines.push(`  ${tab} → ${entries.join(', ')}`);
        }
      }
    }
    if (wi.notes && wi.notes.trim()) snapshotLines.push(`Notes: ${wi.notes.trim()}`);
    snapshotLines.push(`Qty: ${wi.qty} ${wi.unit || spec?.billing.unit || 'unit'}${wi.rate > 0 ? ` @ ${wi.rate}` : ''}`);
    const snapshot = snapshotLines.join('\n');

    const { data: newPhase, error: phaseErr } = await supabase.from('phases').insert({
      patient_id: patientId!,
      phase_name: phaseName,
      phase_order: nextOrder++,
      case_request_item_id: wi.rowId,
      description: snapshot,
    } as any).select('id').single();
    if (phaseErr || !newPhase) continue;
    phaseIds.push(newPhase.id);
    if (wi.rowId) itemLinkUpdates.push({ rowId: wi.rowId, phaseId: newPhase.id });

    // Hydrate plan from plan_preset_id (spec) if present, else from preset.description
    // Legacy presets stored a plan-preset id in `description`; service fees now
    // keep readable text there, so only accept a real id.
    const legacyDesc = (wi.preset?.description as string | undefined) || '';
    const planPresetId = spec?.plan_preset_id
      || (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(legacyDesc) ? legacyDesc : null);
    const planPreset = planPresetId ? presetById.get(planPresetId) : null;
    const planName = planPreset?.name || wi.name || 'Treatment Plan';

    // Plan notes prepend the source-request snapshot for traceability
    const planNotesText = `=== Source request ===\n${snapshot}\n\n=== Plan notes ===\n`;

    const { data: plan } = await supabase.from('treatment_plans').insert({
      phase_id: newPhase.id,
      plan_name: planName,
      plan_date: new Date().toISOString().split('T')[0],
      notes: planNotesText,
      status: 'draft',
      case_request_id: caseReq.id,
      plan_preset_id: planPresetId,
      sort_order: planIds.length,
    } as any).select('id').single();
    if (plan) {
      planIds.push(plan.id);
      itemPlans.push({ wi, planId: plan.id, phaseId: newPhase.id });

      // ── Auto-copy tooth tags into IPR / restorative / movement sections of the plan preset ──
      if (planPreset && wi.toothSelection.length > 0) {
        const rawPlanFields = (planPreset as any).fields;
        const planFields = Array.isArray(rawPlanFields) ? rawPlanFields : [];
        const sectionInserts: any[] = [];
        let sortIdx = 0;
        for (const f of planFields) {
          const ft = String(f.type || '').toLowerCase();
          const accepts = ['ipr_data', 'tooth_movement', 'tooth_chart'].includes(ft);
          if (!accepts) continue;
          sectionInserts.push({
            plan_id: plan.id,
            section_type: ft,
            sort_order: sortIdx++,
            caption: f.label || null,
            data_json: {
              source_case_request_item_id: wi.rowId,
              teeth: wi.toothSelection,
              arch: wi.archScope,
              parameters: wi.parameters || {},
            } as any,
          });
        }
        if (sectionInserts.length > 0) {
          await supabase.from('plan_sections').insert(sectionInserts as any);
        }
      }
    }
  }

  // ── 5. Copy attachments to assets (deduplicate by file_url) ──────────────
  const caseAttachments = caseReq.attachments || [];
  if (caseAttachments.length > 0 && patientId) {
    const urls = caseAttachments.map((att: any) => att.url).filter(Boolean);
    const { data: existingAssets } = await supabase.from('assets')
      .select('file_url').eq('case_id', patientId).in('file_url', urls);
    const existingUrls = new Set((existingAssets || []).map(a => a.file_url));
    const seenUrls = new Set<string>();
    const newAttachments = caseAttachments.filter((att: any) => {
      if (!att.url || existingUrls.has(att.url) || seenUrls.has(att.url)) return false;
      seenUrls.add(att.url);
      return true;
    });
    if (newAttachments.length > 0) {
      await supabase.from('assets').insert(newAttachments.map((att: any) => ({
        case_id: patientId!,
        file_url: att.url,
        file_type: att.type || 'application/octet-stream',
        original_name: att.name,
        category: 'case_request_attachment',
        is_viewable: true,
        is_downloadable: true,
      })));
    }
  }

  // ── 6. Materialise unified tooth-chart flags into clinical_findings ──────
  const unified = (dyn.tooth_chart_unified) as Record<string, { flags?: string[]; notes?: string }> | undefined;
  if (unified && typeof unified === 'object' && Object.keys(unified).length > 0 && patientId) {
    const SEVERITY: Record<string, string> = {
      extraction: 'severe', missing: 'severe', restrict: 'moderate',
      restoration: 'mild', ipr: 'mild', no_attach: 'mild',
    };
    const byFlag = new Map<string, string[]>();
    Object.entries(unified).forEach(([tooth, entry]) => {
      const flags = Array.isArray(entry?.flags) ? entry.flags : [];
      flags.forEach((f) => {
        const arr = byFlag.get(f) || [];
        arr.push(tooth);
        byFlag.set(f, arr);
      });
    });
    if (byFlag.size > 0) {
      await supabase.from('clinical_findings').insert(
        Array.from(byFlag.entries()).map(([flag, teeth]) => ({
          patient_id: patientId!,
          provider_id: currentUserId,
          tooth_numbers: teeth.sort(),
          finding_description: `Auto-generated from case request: ${flag.replace('_', ' ')}`,
          severity: SEVERITY[flag] || 'moderate',
          status: 'active',
          created_by: currentUserId,
        })) as any,
      );
    }
  }

  // ── 7. Mark request as converted + linked ────────────────────────────────
  await supabase.from('case_requests').update({
    patient_id: patientId,
    status: 'accepted',
    converted_at: new Date().toISOString(),
  } as any).eq('id', caseReq.id);

  // ── 8. Single draft invoice with one line per item ───────────────────────
  let invoiceId: string | undefined;
  // Bill only when the seller gate judged the request billable and resolved a
  // seller; non-billable requests convert without a bill instead of crashing
  // half-way (which left them marked converted and impossible to retry).
  if (labSeller && workItems.some(w => w.rate > 0 || w.qty > 0)) {
    // Catalogue service prices are USD, so the generated invoice is USD (rate 1).
    const invoiceFx = await resolveFxAtSave('USD', 0, '', getLiveFxRates);
    const billingOverrides = (dyn.billing_overrides) as { discount_pct?: number; tax_pct?: number } | undefined;
    const orderDiscountPct = Math.max(0, Math.min(100, Number(billingOverrides?.discount_pct ?? 0)));
    const fallbackTaxPct = Math.max(0, Math.min(100, Number(billingOverrides?.tax_pct ?? 18)));

    const lineItems = workItems.map((wi) => {
      const spec = wi.preset ? getItemSpec(wi.preset) : null;
      const taxPct = typeof spec?.billing.tax_pct === 'number' ? spec.billing.tax_pct : fallbackTaxPct;
      return {
        description: wi.name || 'Service',
        hsn: '9993',
        qty: wi.qty || 1,
        rate: wi.rate || 0,
        disc_pct: 0,
        gst_pct: taxPct,
        unit: wi.unit || spec?.billing.unit || 'unit',
      };
    });

    const subtotal = lineItems.reduce((s, li) => s + li.qty * li.rate, 0);
    const discountAmt = subtotal * (orderDiscountPct / 100);
    const afterDiscount = subtotal - discountAmt;
    // Aggregate tax: per-line, weighted; for header use the request-level fallback.
    const taxAmt = lineItems.reduce((s, li) => s + (li.qty * li.rate * (1 - orderDiscountPct / 100)) * (li.gst_pct / 100), 0);
    const totalAmount = afterDiscount + taxAmt;

    let clientEmail = crm.client?.email || '';
    if (!clientEmail && crm.primaryUserId) {
      const { data: puProfile } = await supabase.from('profiles').select('email').eq('user_id', crm.primaryUserId).single();
      if (puProfile?.email) clientEmail = puProfile.email;
    }
    const clientDetails: any = { name: crm.client?.name || caseReq.patient_name, email: clientEmail, address: crm.client?.address || '' };
    // Seller identity is the supplying lab's organisation, frozen at creation
    // (resolved and validated in the seller gate above — never inferred).
    const merchantDetails: any = {
      ...labSeller!.merchant_details,
      email: crm.merchant?.email || '',
      bank_details: '',
    };

    // Sequence-backed numbering under the seller's own prefix so two
    // simultaneous conversions can never receive the same bill number.
    const { data: docNum, error: numErr } = await supabase.rpc('next_document_number', { _prefix: labSeller!.prefix } as any);
    if (numErr || !docNum) {
      toast.error('Could not allocate a bill number. The case was not billed — please retry.');
      return null;
    }
    const invoiceNumber = String(docNum);

    const { data: inv } = await supabase.from('invoices').insert({
      patient_name: caseReq.patient_name,
      patient_id: patientId,
      phase_id: phaseIds[0] || null,
      user_id: currentUserId,
      status: 'draft',
      amount_usd: totalAmount,
      items: lineItems as any,
      merchant_details: merchantDetails,
      issuer_org_id: labSeller!.issuer_org_id,
      client_details: clientDetails,
      client_entity_id: links.clinic_id,
      invoice_number: invoiceNumber,
      display_id: invoiceNumber,
      case_request_id: caseReq.id,
      balance_due: totalAmount,
      currency_local: 'USD',
      exchange_rate: invoiceFx.rate,
      fx_source: null,
      fx_captured_at: invoiceFx.capturedAt,
      gst_number: crm.client?.gstNumber || null,
      place_of_supply: crm.client?.state || null,
      hsn_code: '9993',
      discount_data: { type: 'percent', value: orderDiscountPct } as any,
      tax_data: { rate: fallbackTaxPct } as any,
      primary_user_id: resolvedAssignments.primaryUserId,
      secondary_user_ids: resolvedAssignments.secondaryUserIds.length > 0 ? resolvedAssignments.secondaryUserIds as any : null,
    }).select('id').single();
    if (inv) invoiceId = inv.id;

    // Write back invoice linkage to each item row
    if (invoiceId) {
      for (let i = 0; i < workItems.length; i++) {
        const wi = workItems[i];
        if (!wi.rowId) continue;
        await supabase.from('case_request_items').update({
          linked_invoice_id: invoiceId,
          linked_invoice_line_idx: i,
        } as any).eq('id', wi.rowId);
      }
    }
  }

  // ── 9. Write back phase linkage to item rows ─────────────────────────────
  for (const upd of itemLinkUpdates) {
    await supabase.from('case_request_items').update({ linked_phase_id: upd.phaseId } as any).eq('id', upd.rowId);
  }

  // ── 10. Auto-create production job (single, covering all items) ──────────
  const firstReqName = workItems[0]?.name || caseReq.request_type || '';
  const firstReqType = firstReqName.toLowerCase();
  const jobType = firstReqType.includes('aligner') ? 'aligner'
    : firstReqType.includes('retainer') ? 'retainer'
    : firstReqType.includes('splint') ? 'splint'
    : firstReqType.includes('model') ? 'model'
    : 'other';

  const jobNotes = [
    workItems.length > 1
      ? `Items: ${workItems.map(w => w.name).join(' · ')}`
      : `Item: ${firstReqName}`,
    caseReq.notes || null,
  ].filter(Boolean).join('\n');

  // Inherit upstream context from the first work-item's phase/plan
  const firstPhaseId = phaseIds[0] || null;
  const firstPlanId = planIds[0] || null;
  const firstItem = workItems[0];
  const inheritedTooth = firstItem?.toothSelection && firstItem.toothSelection.length > 0
    ? { teeth: firstItem.toothSelection, arch: firstItem.archScope || 'both' }
    : null;

  // Use the unified helper so jobs share the locked 6-stage Kanban schema
  // and benefit from idempotency (no duplicate jobs per plan).
  let newJob: { id: string } | null = null;
  // When the request carries manufacturing services, step 10b gives each its
  // own job — a catch-all job here would duplicate them on the floor.
  const hasManufacturing = itemPlans.some(ip => ((ip.wi.preset as any)?.applies_to || {}).production_link === true);
  if (firstPlanId && !hasManufacturing) {
    try {
      const result = await sendPlanToProduction({
        planId: firstPlanId,
        phaseId: firstPhaseId,
        patientId,
        caseRequestId: caseReq.id,
        jobType,
        archScope: firstItem?.archScope || 'both',
        toothSelection: inheritedTooth,
        clinicalNotes: jobNotes,
        dueDate: null,
        inheritedFromEventId: null,
        createdBy: currentUserId,
      });
      newJob = { id: result.jobId };
    } catch (e) {
      console.warn('sendPlanToProduction failed in case conversion', e);
    }
  }

  // ── 10b. One production job per manufacturing service ─────────────────
  // Manufacturing fees (production_link) each get their own job on their own
  // plan so the floor can track them separately. Idempotent per plan.
  for (const ip of itemPlans) {
    const ap = ((ip.wi.preset as any)?.applies_to || {}) as Record<string, unknown>;
    if (ap.production_link !== true) continue;
    try {
      await sendPlanToProduction({
        planId: ip.planId,
        phaseId: ip.phaseId,
        patientId,
        caseRequestId: caseReq.id,
        jobType: ip.wi.name,
        archScope: ip.wi.archScope || 'both',
        toothSelection: ip.wi.toothSelection.length > 0 ? { teeth: ip.wi.toothSelection, arch: ip.wi.archScope || 'both' } : null,
        clinicalNotes: `Item: ${ip.wi.name} × ${ip.wi.qty}${ip.wi.notes ? `\n${ip.wi.notes}` : ''}`,
        dueDate: null,
        inheritedFromEventId: null,
        createdBy: currentUserId,
      });
    } catch (e) {
      console.warn('manufacturing job failed in case conversion', ip.wi.name, e);
    }
  }


  // ── 11. Audit: case → project conversion (single summary entry) ──────────
  try {
    await logAction({
      action: 'Case Converted to Project',
      target_type: 'case_request',
      target_id: caseReq.id,
      target_name: caseReq.patient_name,
      user_id: currentUserId,
      user_name: '',
      details: `Converted to project · ${workItems.length} service${workItems.length !== 1 ? 's' : ''} → ${phaseIds.length} phase${phaseIds.length !== 1 ? 's' : ''}, ${planIds.length} plan${planIds.length !== 1 ? 's' : ''}${invoiceId ? ', 1 draft invoice' : ''}${newJob ? ', 1 production job' : ''}`,
      new_value: 'accepted',
      old_value: caseReq.status,
    });
    if (invoiceId) {
      await logAction({
        action: 'Draft Invoice Created',
        target_type: 'invoice',
        target_id: invoiceId,
        target_name: caseReq.patient_name,
        user_id: currentUserId,
        user_name: '',
        details: `Auto-generated draft invoice from case conversion (${workItems.length} line${workItems.length !== 1 ? 's' : ''})`,
      });
    }
  } catch (e) {
    console.warn('Audit log for conversion failed', e);
  }

  // Notify the case requester that their case was converted.
  try {
    if (caseReq.user_id && caseReq.user_id !== currentUserId) {
      await sendNotification({
        userId: caseReq.user_id,
        eventType: 'case_converted',
        patientId: patientId!,
        placeholders: {
          patient_name: caseReq.patient_name || 'patient',
          phase_count: String(phaseIds.length),
          plan_count: String(planIds.length),
        },
        link: `/patient/${patientId}`,
      });
    }
  } catch (e) {
    console.warn('case_converted notification failed', e);
  }

  return { patientId: patientId!, phaseId: phaseIds[0] || '', planIds, invoiceId };
}
