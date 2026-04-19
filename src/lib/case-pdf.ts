// Lightweight one-page case handoff PDF — uses browser's native print to PDF.
// No external deps; opens a new window with print-friendly HTML and triggers print().
import { supabase } from '@/integrations/supabase/client';
import { buildCareFlow } from '@/lib/careflow-stages';

export async function exportCasePdf(patientId: string) {
  const [{ data: patient }, snap, { data: findings }, { data: plans }, { data: invoices }, { data: jobs }] = await Promise.all([
    supabase.from('patients').select('patient_name, patient_id_label, doctor_name, clinic_name, contact_phone, contact_email, patient_age, patient_sex, country, created_at').eq('id', patientId).maybeSingle(),
    buildCareFlow(patientId),
    supabase.from('clinical_findings').select('finding_description, severity, tooth_numbers, created_at').eq('patient_id', patientId).eq('is_deleted', false).order('created_at', { ascending: false }).limit(8),
    supabase.from('treatment_plans').select('plan_name, status, is_finalized, plan_date, phases!inner(patient_id, phase_name)').eq('phases.patient_id', patientId).eq('is_deleted', false).order('created_at', { ascending: false }).limit(5),
    supabase.from('invoices').select('display_id, amount_usd, balance_due, status').eq('patient_id', patientId).eq('is_deleted', false),
    supabase.from('production_jobs').select('display_id, job_type, current_stage, status, expected_ship_date').eq('patient_id', patientId).eq('is_deleted', false).order('created_at', { ascending: false }).limit(3),
  ]);

  if (!patient) throw new Error('Patient not found');

  const total = (invoices || []).reduce((s, i: any) => s + Number(i.amount_usd || 0), 0);
  const balance = (invoices || []).reduce((s, i: any) => s + Number(i.balance_due ?? i.amount_usd ?? 0), 0);
  const currentStage = snap.stages.find((s) => s.id === snap.currentStageId);

  const esc = (v: unknown) => String(v ?? '').replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c] as string));
  const fmt = (d?: string | null) => d ? new Date(d).toLocaleDateString('en-GB') : '—';

  const html = `<!doctype html><html><head><meta charset="utf-8"><title>Case Handoff — ${esc(patient.patient_name)}</title>
<style>
  @page { size: A4; margin: 14mm; }
  * { box-sizing: border-box; }
  body { font: 11px/1.4 -apple-system, system-ui, "Segoe UI", sans-serif; color: #1a1a1a; margin: 0; }
  h1 { font-size: 18px; margin: 0 0 4px; }
  h2 { font-size: 12px; margin: 12px 0 6px; padding-bottom: 3px; border-bottom: 1px solid #ccc; text-transform: uppercase; letter-spacing: 0.5px; color: #555; }
  .meta { color: #666; font-size: 10px; }
  .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 6px 16px; }
  .kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin: 8px 0; }
  .kpi { border: 1px solid #ddd; border-radius: 6px; padding: 8px; }
  .kpi .label { font-size: 9px; color: #666; text-transform: uppercase; letter-spacing: 0.5px; }
  .kpi .value { font-size: 14px; font-weight: 600; margin-top: 2px; }
  table { width: 100%; border-collapse: collapse; font-size: 10px; }
  th { text-align: left; background: #f5f5f5; padding: 4px 6px; font-weight: 600; border-bottom: 1px solid #ddd; }
  td { padding: 4px 6px; border-bottom: 1px solid #eee; vertical-align: top; }
  .pill { display: inline-block; padding: 1px 6px; border-radius: 8px; background: #eef; font-size: 9px; }
  .danger { color: #b00020; }
  .footer { margin-top: 16px; padding-top: 8px; border-top: 1px solid #ccc; font-size: 9px; color: #888; }
  ul { margin: 0; padding-left: 16px; }
</style></head><body>
<h1>Case Handoff — ${esc(patient.patient_name)}</h1>
<div class="meta">${esc(patient.patient_id_label || patientId.slice(0, 8))} • Generated ${new Date().toLocaleString('en-GB')}</div>

<h2>Patient</h2>
<div class="grid">
  <div><b>Age / Sex:</b> ${esc(patient.patient_age || '—')} / ${esc(patient.patient_sex || '—')}</div>
  <div><b>Country:</b> ${esc(patient.country || '—')}</div>
  <div><b>Doctor:</b> ${esc(patient.doctor_name || '—')}</div>
  <div><b>Clinic:</b> ${esc(patient.clinic_name || '—')}</div>
  <div><b>Phone:</b> ${esc(patient.contact_phone || '—')}</div>
  <div><b>Email:</b> ${esc(patient.contact_email || '—')}</div>
  <div><b>Created:</b> ${fmt(patient.created_at)}</div>
</div>

<div class="kpis">
  <div class="kpi"><div class="label">Current stage</div><div class="value">${esc(currentStage?.label || '—')}</div></div>
  <div class="kpi"><div class="label">Days in stage</div><div class="value ${(currentStage?.daysInStage || 0) > (currentStage?.slaTarget || 99) ? 'danger' : ''}">${currentStage?.daysInStage ?? 0}d</div></div>
  <div class="kpi"><div class="label">Total billed</div><div class="value">$${total.toFixed(0)}</div></div>
  <div class="kpi"><div class="label">Balance due</div><div class="value ${balance > 0 ? 'danger' : ''}">$${balance.toFixed(0)}</div></div>
</div>

<h2>CareFlow timeline</h2>
<table>
  <thead><tr><th>Stage</th><th>Status</th><th>Notes</th></tr></thead>
  <tbody>
  ${snap.stages.map((s) => `<tr>
    <td>${esc(s.label)}</td>
    <td><span class="pill">${esc(s.status)}</span></td>
    <td>${esc(s.meta || '—')}</td>
  </tr>`).join('')}
  </tbody>
</table>

<h2>Recent findings</h2>
${(findings || []).length === 0 ? '<div class="meta">No findings recorded.</div>' : `<ul>${(findings || []).map((f: any) => `<li>${esc(f.finding_description || '—')} <span class="pill">${esc(f.severity || 'n/a')}</span> ${(f.tooth_numbers || []).length ? `(teeth: ${esc((f.tooth_numbers || []).join(', '))})` : ''}</li>`).join('')}</ul>`}

<h2>Treatment plans</h2>
${(plans || []).length === 0 ? '<div class="meta">No plans created.</div>' : `<table>
  <thead><tr><th>Plan</th><th>Phase</th><th>Date</th><th>Status</th></tr></thead>
  <tbody>${(plans || []).map((p: any) => `<tr>
    <td>${esc(p.plan_name)}</td>
    <td>${esc(p.phases?.phase_name || '—')}</td>
    <td>${fmt(p.plan_date)}</td>
    <td>${esc(p.is_finalized ? 'Finalized' : (p.status || 'draft'))}</td>
  </tr>`).join('')}</tbody></table>`}

<h2>Production</h2>
${(jobs || []).length === 0 ? '<div class="meta">No production jobs.</div>' : `<table>
  <thead><tr><th>Job</th><th>Type</th><th>Stage</th><th>Status</th><th>Expected ship</th></tr></thead>
  <tbody>${(jobs || []).map((j: any) => `<tr>
    <td>${esc(j.display_id || '—')}</td>
    <td>${esc(j.job_type)}</td>
    <td>${esc(j.current_stage || '—')}</td>
    <td>${esc(j.status)}</td>
    <td>${fmt(j.expected_ship_date)}</td>
  </tr>`).join('')}</tbody></table>`}

<div class="footer">CaseGraph handoff summary • Confidential — for clinical use only</div>

<script>window.onload = () => { window.print(); };</script>
</body></html>`;

  const w = window.open('', '_blank', 'width=900,height=1100');
  if (!w) throw new Error('Pop-up blocked. Allow pop-ups to export the PDF.');
  w.document.open();
  w.document.write(html);
  w.document.close();
}
