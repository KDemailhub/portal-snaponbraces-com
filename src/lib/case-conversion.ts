import { supabase } from '@/integrations/supabase/client';
import { CaseRequest, Preset } from '@/types';
import { resolveCrmContacts } from '@/lib/crm-resolve';
import { mergeUserIds, normalizeAssignmentSelection, parseAssignmentSelection } from '@/lib/case-assignment';

export interface ConversionResult {
  patientId: string;
  phaseId: string;
  planIds: string[];
  invoiceId?: string;
}

/**
 * Centralised case request → project conversion.
 * Creates patient (or links existing), phase, plan(s), copies attachments,
 * and optionally creates a draft invoice from request_items.
 */
export async function convertCaseToProject(
  caseReq: CaseRequest,
  presets: Preset[],
  currentUserId: string,
): Promise<ConversionResult | null> {
  // Idempotency: prevent double conversion
  if ((caseReq as any).converted_at) {
    return null;
  }

  let patientId = caseReq.patient_id || null;

  if (!patientId) {
    // Normalize empty strings to null for matching
    const clinicVal = caseReq.clinic_name?.trim() || null;
    const doctorVal = caseReq.doctor_name?.trim() || null;
    const labVal = caseReq.lab_name?.trim() || null;
    const companyVal = ((caseReq.dynamic_data as Record<string, any> | undefined)?.company_name as string | null)?.trim() || null;

    let matchQuery = supabase
      .from('patients')
      .select('id')
      .eq('patient_name', caseReq.patient_name)
      .eq('user_id', caseReq.user_id);

    // Handle null vs empty for each field
    if (clinicVal) { matchQuery = matchQuery.eq('clinic_name', clinicVal); } else { matchQuery = matchQuery.or('clinic_name.is.null,clinic_name.eq.'); }
    if (doctorVal) { matchQuery = matchQuery.eq('doctor_name', doctorVal); } else { matchQuery = matchQuery.or('doctor_name.is.null,doctor_name.eq.'); }
    if (labVal) { matchQuery = matchQuery.eq('lab_name', labVal); } else { matchQuery = matchQuery.or('lab_name.is.null,lab_name.eq.'); }
    if (companyVal) { matchQuery = matchQuery.eq('company_name', companyVal); } else { matchQuery = matchQuery.or('company_name.is.null,company_name.eq.'); }

    const { data: existingConverted } = await matchQuery
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (existingConverted?.id) {
      patientId = existingConverted.id;
    }
  }

  // Resolve CRM contacts early for primary/secondary user tagging
  const companyName = ((caseReq.dynamic_data as Record<string, any> | undefined)?.company_name as string | null)?.trim() || null;
  const crm = await resolveCrmContacts({
    company_name: companyName,
    clinic_name: caseReq.clinic_name,
    doctor_name: caseReq.doctor_name,
    lab_name: caseReq.lab_name,
  });
  const explicitAssignments = parseAssignmentSelection((caseReq.dynamic_data as Record<string, any> | undefined) || null);
  const resolvedAssignments = normalizeAssignmentSelection(
    explicitAssignments.primaryUserId || crm.primaryUserId || null,
    mergeUserIds(explicitAssignments.secondaryUserIds, crm.entityCircleUserIds, caseReq.user_id),
  );

  // 1. Create patient if not linked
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

  // 2. Determine next phase order
  const { data: existingPhases } = await supabase
    .from('phases')
    .select('phase_order')
    .eq('patient_id', patientId)
    .order('phase_order', { ascending: false })
    .limit(1);
  const nextOrder = (existingPhases?.[0]?.phase_order ?? -1) + 1;

  // 3. Create phase named after the request
  const phaseName = (caseReq as any).request_name || caseReq.patient_name;
  const { data: newPhase, error: phaseErr } = await supabase.from('phases').insert({
    patient_id: patientId,
    phase_name: phaseName,
    phase_order: nextOrder,
  }).select('id').single();
  if (phaseErr || !newPhase) return null;

  // 4. Create plan(s) from request items or fallback to single request_type
  const planIds: string[] = [];
  const requestItems = ((caseReq as any).request_items as any[]) || [];

  if (requestItems.length > 0) {
    for (const item of requestItems) {
      const reqTypePreset = presets.find(p => p.category === 'request_type' && p.name === item.request_type);
      const planPresetId = reqTypePreset?.description;
      const planPreset = planPresetId ? presets.find(p => p.id === planPresetId) : null;
      const planName = planPreset?.name || item.request_type || 'Treatment Plan';

      const notesJson = JSON.stringify({
        source: 'case_request',
        case_request_id: caseReq.id,
        request_type: item.request_type,
        plan_preset_id: planPresetId || null,
        qty: item.qty,
        rate: item.rate,
      });

      const { data: plan } = await supabase.from('treatment_plans').insert({
        phase_id: newPhase.id,
        plan_name: planName,
        plan_date: new Date().toISOString().split('T')[0],
        notes: notesJson,
        status: 'draft',
        case_request_id: caseReq.id,
        sort_order: planIds.length,
      }).select('id').single();
      if (plan) planIds.push(plan.id);
    }
  } else {
    // Fallback: single plan from request_type
    const reqTypePreset = presets.find(p => p.category === 'request_type' && p.name === caseReq.request_type);
    const planPresetId = reqTypePreset?.description;
    const planPreset = planPresetId ? presets.find(p => p.id === planPresetId) : null;
    const planName = planPreset?.name || caseReq.request_type || 'Treatment Plan';

    const notesJson = JSON.stringify({
      source: 'case_request',
      case_request_id: caseReq.id,
      request_type: caseReq.request_type,
      plan_preset_id: planPresetId || null,
    });

    const { data: plan } = await supabase.from('treatment_plans').insert({
      phase_id: newPhase.id,
      plan_name: planName,
      plan_date: new Date().toISOString().split('T')[0],
      notes: notesJson,
      status: 'draft',
      case_request_id: caseReq.id,
      sort_order: 0,
    }).select('id').single();
    if (plan) planIds.push(plan.id);
  }

  // 5. Copy attachments to assets (deduplicate by file_url)
  const caseAttachments = caseReq.attachments || [];
  if (caseAttachments.length > 0) {
    const urls = caseAttachments.map((att: any) => att.url).filter(Boolean);
    const { data: existingAssets } = await supabase.from('assets')
      .select('file_url')
      .eq('case_id', patientId!)
      .in('file_url', urls);
    const existingUrls = new Set((existingAssets || []).map(a => a.file_url));
    const seenUrls = new Set<string>();
    const newAttachments = caseAttachments.filter((att: any) => {
      if (!att.url || existingUrls.has(att.url) || seenUrls.has(att.url)) return false;
      seenUrls.add(att.url);
      return true;
    });
    if (newAttachments.length > 0) {
      const assetInserts = newAttachments.map((att: any) => ({
        case_id: patientId!,
        file_url: att.url,
        file_type: att.type || 'application/octet-stream',
        original_name: att.name,
        category: 'case_request_attachment',
        is_viewable: true,
        is_downloadable: true,
      }));
      await supabase.from('assets').insert(assetInserts);
    }
  }

  // 6b. Materialise unified tooth-chart flags into clinical_findings
  // Shape: dynamic_data.tooth_chart_unified = { "11": { flags: ["extraction"], ... } }
  const unified = ((caseReq.dynamic_data as Record<string, any> | undefined)?.tooth_chart_unified) as
    | Record<string, { flags?: string[]; notes?: string }>
    | undefined;
  if (unified && typeof unified === 'object' && Object.keys(unified).length > 0 && patientId) {
    const SEVERITY: Record<string, string> = {
      extraction: 'severe',
      missing: 'severe',
      restrict: 'moderate',
      restoration: 'mild',
      ipr: 'mild',
      no_attach: 'mild',
    };
    // Group teeth by flag so each flag becomes one finding row
    const byFlag = new Map<string, string[]>();
    Object.entries(unified).forEach(([tooth, entry]) => {
      (entry?.flags || []).forEach((f) => {
        const arr = byFlag.get(f) || [];
        arr.push(tooth);
        byFlag.set(f, arr);
      });
    });
    if (byFlag.size > 0) {
      const findingRows = Array.from(byFlag.entries()).map(([flag, teeth]) => ({
        patient_id: patientId!,
        provider_id: currentUserId,
        tooth_numbers: teeth.sort(),
        finding_description: `Auto-generated from case request: ${flag.replace('_', ' ')}`,
        severity: SEVERITY[flag] || 'moderate',
        status: 'active',
        created_by: currentUserId,
      }));
      await supabase.from('clinical_findings').insert(findingRows as any);
    }
  }

  // 6c. Link case request to patient and mark as converted
  await supabase.from('case_requests').update({
    patient_id: patientId,
    status: 'accepted',
    converted_at: new Date().toISOString(),
  } as any).eq('id', caseReq.id);

  // 7. Create draft invoice from request_items (honors billing overrides on the case)
  let invoiceId: string | undefined;
  if (requestItems.length > 0) {
    // Pull discount/tax overrides set by user on the case-request right rail.
    // Stored at dynamic_data.billing_overrides = { discount_pct, tax_pct }
    const billingOverrides = ((caseReq.dynamic_data as Record<string, any> | undefined)?.billing_overrides) as
      | { discount_pct?: number; tax_pct?: number }
      | undefined;
    const orderDiscountPct = Math.max(0, Math.min(100, Number(billingOverrides?.discount_pct ?? 0)));
    const orderTaxPct = Math.max(0, Math.min(100, Number(billingOverrides?.tax_pct ?? 18)));

    const lineItems = requestItems.map((item: any) => ({
      description: item.request_type || 'Service',
      hsn: '9993',
      qty: item.qty || 1,
      rate: item.rate || 0,
      disc_pct: 0,
      gst_pct: orderTaxPct,
    }));
    const subtotal = lineItems.reduce((s: number, li: any) => s + li.qty * li.rate, 0);
    const discountAmt = subtotal * (orderDiscountPct / 100);
    const afterDiscount = subtotal - discountAmt;
    const taxAmt = afterDiscount * (orderTaxPct / 100);
    const totalAmount = afterDiscount + taxAmt;

    // Use already-resolved CRM contacts from step 1

    // Auto-populate CRM details with primary user email fallback
    let clientEmail = crm.client?.email || '';
    if (!clientEmail && crm.primaryUserId) {
      const { data: puProfile } = await supabase.from('profiles').select('email').eq('user_id', crm.primaryUserId).single();
      if (puProfile?.email) clientEmail = puProfile.email;
    }
    let clientDetails: any = { name: crm.client?.name || caseReq.patient_name, email: clientEmail, address: crm.client?.address || '' };
    let merchantDetails: any = { name: '', email: '', address: '', bank_details: '' };
    let gstNumber = crm.client?.gstNumber || '';
    let placeOfSupply = crm.client?.state || '';

    if (crm.merchant) {
      merchantDetails = {
        name: crm.merchant.name || '',
        email: crm.merchant.email || '',
        address: crm.merchant.address || '',
        bank_details: '',
      };
    }

    // Generate invoice number
    const { data: lastInv } = await supabase.from('invoices')
      .select('invoice_number')
      .like('invoice_number', `INV-${new Date().getFullYear()}-%`)
      .order('invoice_number', { ascending: false }).limit(1);
    const lastNum = lastInv?.[0]?.invoice_number;
    const num = lastNum ? parseInt(lastNum.split('-').pop() || '0') + 1 : 1;
    const invoiceNumber = `INV-${new Date().getFullYear()}-${String(num).padStart(4, '0')}`;

    const { data: inv } = await supabase.from('invoices').insert({
      patient_name: caseReq.patient_name,
      patient_id: patientId,
      phase_id: newPhase.id,
      user_id: currentUserId,
      status: 'draft',
      amount_usd: totalAmount,
      items: lineItems as any,
      merchant_details: merchantDetails as any,
      client_details: clientDetails as any,
      invoice_number: invoiceNumber,
      display_id: invoiceNumber,
      case_request_id: caseReq.id,
      balance_due: totalAmount,
      currency_local: 'INR',
      exchange_rate: 1,
      gst_number: gstNumber || null,
      place_of_supply: placeOfSupply || null,
      hsn_code: '9993',
      discount_data: { type: 'percent', value: orderDiscountPct } as any,
      tax_data: { rate: orderTaxPct } as any,
      primary_user_id: resolvedAssignments.primaryUserId,
      secondary_user_ids: resolvedAssignments.secondaryUserIds.length > 0 ? resolvedAssignments.secondaryUserIds as any : null,
    }).select('id').single();
    if (inv) invoiceId = inv.id;
  }

  // 8. Auto-create production job linked to case request and patient
  const jobType = caseReq.request_type?.toLowerCase().includes('aligner') ? 'aligner'
    : caseReq.request_type?.toLowerCase().includes('retainer') ? 'retainer'
    : caseReq.request_type?.toLowerCase().includes('splint') ? 'splint'
    : caseReq.request_type?.toLowerCase().includes('model') ? 'model'
    : 'other';

  const { data: newJob } = await supabase.from('production_jobs').insert({
    case_request_id: caseReq.id,
    patient_id: patientId,
    job_type: jobType,
    arch: 'both',
    stage_count: 14,
    status: 'in_progress',
    current_stage: 'scan_received',
    display_id: (caseReq as any).display_id || null,
    notes: caseReq.notes || null,
    created_by: currentUserId,
  }).select('id').single();

  // Auto-create initial production stages
  if (newJob) {
    const stages = ['scan_received', 'design', 'design_approval', 'printing', 'thermoforming', 'trimming', 'qc', 'packing', 'ready_dispatch'];
    await supabase.from('production_stages').insert(
      stages.map((s, i) => ({
        job_id: newJob.id,
        stage_name: s,
        stage_order: i,
        status: i === 0 ? 'in_progress' : 'pending',
        ...(i === 0 ? { started_at: new Date().toISOString() } : {}),
      }))
    );
  }

  return { patientId: patientId!, phaseId: newPhase.id, planIds, invoiceId };
}
