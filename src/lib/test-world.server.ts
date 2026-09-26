/**
 * TEST WORLD — a self-evidently fake, fully-linked sandbox dataset.
 *
 * Every record created here is prefixed so it can never be mistaken for real
 * data ("ZZ TEST", "TEST-nnn", "*.test@inkd-test.local"). Seeding is idempotent
 * (keyed on those labels) and completely removable via removeTestWorld().
 *
 * Additive only: no pre-existing row is modified.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */

export const TEST_TAG = 'ZZ TEST';
export const TEST_EMAIL_DOMAIN = 'inkd-test.local';
export const TEST_PASSWORD = 'TestWorld@2026!';

export const TEST_PEOPLE: Array<{ key: string; role: string; org_role: string; org: 'clinic' | 'lab'; name: string }> = [
  { key: 'owner',       role: 'admin',          org_role: 'owner',   org: 'clinic', name: 'ZZ TEST Owner (Clinic)' },
  { key: 'admin',       role: 'admin',          org_role: 'admin',   org: 'clinic', name: 'ZZ TEST Admin' },
  { key: 'manager',     role: 'coordinator',    org_role: 'manager', org: 'clinic', name: 'ZZ TEST Manager' },
  { key: 'doctor',      role: 'doctor',         org_role: 'member',  org: 'clinic', name: 'ZZ TEST Dr. Doctor' },
  { key: 'coordinator', role: 'coordinator',    org_role: 'member',  org: 'clinic', name: 'ZZ TEST Coordinator' },
  { key: 'clinic',      role: 'clinic',         org_role: 'member',  org: 'clinic', name: 'ZZ TEST Clinic User' },
  { key: 'accounts',    role: 'accounts',       org_role: 'member',  org: 'clinic', name: 'ZZ TEST Accounts' },
  { key: 'sales',       role: 'sales',          org_role: 'member',  org: 'clinic', name: 'ZZ TEST Sales' },
  { key: 'viewer',      role: 'user',           org_role: 'viewer',  org: 'clinic', name: 'ZZ TEST Viewer' },
  { key: 'lab',         role: 'lab',            org_role: 'owner',   org: 'lab',    name: 'ZZ TEST Lab Owner' },
  { key: 'production',  role: 'production',     org_role: 'member',  org: 'lab',    name: 'ZZ TEST Production' },
  { key: 'designer',    role: 'designer',       org_role: 'member',  org: 'lab',    name: 'ZZ TEST Designer' },
  { key: 'dispatch',    role: 'dispatch',       org_role: 'member',  org: 'lab',    name: 'ZZ TEST Dispatch' },
  { key: 'agent',       role: 'customer_agent', org_role: 'member',  org: 'lab',    name: 'ZZ TEST Customer Agent' },
];

export const testEmail = (key: string) => `test.${key}@${TEST_EMAIL_DOMAIN}`;

const iso = (offsetDays: number) => new Date(Date.now() + offsetDays * 86400000).toISOString();
const day = (offsetDays: number) => iso(offsetDays).slice(0, 10);

type Counts = Record<string, number>;

function bump(c: Counts, k: string, n = 1) { c[k] = (c[k] ?? 0) + n; }

/** find-or-create keyed on `match`; never edits a row it did not create */
async function ensure(admin: any, counts: Counts, table: string, match: Record<string, any>, payload: Record<string, any>) {
  let q = admin.from(table).select('*');
  for (const [k, v] of Object.entries(match)) q = v === null ? q.is(k, null) : q.eq(k, v);
  const { data: found } = await q.limit(1);
  if (found?.length) return found[0];
  const { data, error } = await admin.from(table).insert({ ...match, ...payload }).select('*').single();
  if (error) throw new Error(`${table}: ${error.message}`);
  bump(counts, table);
  return data;
}

export async function seedTestWorld(admin: any, actorId: string) {
  const counts: Counts = {};
  const notes: string[] = [];

  /* ---------- 1. logins ---------- */
  const authUsers: Record<string, string> = {};
  const existing: any[] = [];
  for (let page = 1; page <= 5; page++) {
    const { data } = await admin.auth.admin.listUsers({ page, perPage: 200 });
    const list = data?.users ?? [];
    existing.push(...list);
    if (list.length < 200) break;
  }
  for (const p of TEST_PEOPLE) {
    const email = testEmail(p.key);
    const found = existing.find((u) => (u.email ?? '').toLowerCase() === email);
    let id: string;
    if (found) {
      id = found.id;
      await admin.auth.admin.updateUserById(id, { password: TEST_PASSWORD, email_confirm: true, user_metadata: { display_name: p.name } });
    } else {
      const { data, error } = await admin.auth.admin.createUser({ email, password: TEST_PASSWORD, email_confirm: true, user_metadata: { display_name: p.name } });
      if (error || !data?.user) throw new Error(`auth ${email}: ${error?.message}`);
      id = data.user.id;
      bump(counts, 'auth.users');
    }
    authUsers[p.key] = id;
    await admin.from('profiles').upsert({ user_id: id, email, display_name: p.name, is_internal: false }, { onConflict: 'user_id' });
    await admin.from('user_roles').upsert({ user_id: id, role: p.role }, { onConflict: 'user_id,role' });
  }
  bump(counts, 'profiles', TEST_PEOPLE.length);
  bump(counts, 'user_roles', TEST_PEOPLE.length);

  /* ---------- 2. organisations ----------
   * public.create_organisation() gates on auth.uid(), which a service-role
   * caller does not have, so this mirrors that function's exact steps:
   * org row -> explicit org_modules (never inherited) -> owner membership.
   */
  async function org(name: string, kind: string, ownerKey: string, slug: string) {
    const { data: found } = await admin.from('organisations').select('*').eq('name', name).limit(1);
    if (found?.length) return found[0];
    const { data: created, error } = await admin.from('organisations').insert({ name, slug, kind, is_default: false }).select('*').single();
    if (error) throw new Error(`organisations ${name}: ${error.message}`);
    bump(counts, 'organisations');
    const { data: mods } = await admin.rpc('org_default_modules', { _kind: kind });
    if (mods?.length) {
      await admin.from('org_modules').upsert(
        mods.map((m: any) => ({ org_id: created.id, module: m.module, enabled: m.enabled })),
        { onConflict: 'org_id,module' },
      );
      bump(counts, 'org_modules', mods.length);
    }
    await admin.from('entity_users').insert({ org_id: created.id, user_id: authUsers[ownerKey], role: 'owner', is_primary: true });
    bump(counts, 'entity_users');
    return created;
  }
  const orgClinic = await org(`${TEST_TAG} — Northgate Dental (TEST)`, 'clinic', 'owner', 'zz-test-northgate');
  const orgLab = await org(`${TEST_TAG} — Apex Dental Lab (TEST)`, 'lab', 'lab', 'zz-test-apex');
  const orgOf = (p: { org: string }) => (p.org === 'clinic' ? orgClinic.id : orgLab.id);

  /* ---------- 3. entities (clinic / doctor / lab) ---------- */
  const entClinic = await ensure(admin, counts, 'settings_entities', { entity_name: `${TEST_TAG} Northgate Dental Clinic` }, { entity_type: 'clinic', org_id: orgClinic.id, contact_person: 'ZZ TEST Front Desk', email: testEmail('clinic'), city: 'Testville', country: 'India', notes: 'TEST DATA — safe to delete' });
  const entDoctor = await ensure(admin, counts, 'settings_entities', { entity_name: `${TEST_TAG} Dr. Doctor` }, { entity_type: 'doctor', org_id: orgClinic.id, email: testEmail('doctor'), notes: 'TEST DATA — safe to delete' });
  const entLab = await ensure(admin, counts, 'settings_entities', { entity_name: `${TEST_TAG} Apex Dental Lab` }, { entity_type: 'lab', org_id: orgLab.id, email: testEmail('lab'), notes: 'TEST DATA — safe to delete' });

  for (const e of [entClinic, entDoctor, entLab]) {
    const { error } = await admin.rpc('ensure_entity_circle', { p_entity_id: e.id });
    if (error) notes.push(`ensure_entity_circle(${e.entity_name}): ${error.message}`);
  }

  /* ---------- 4. memberships ---------- */
  for (const p of TEST_PEOPLE) {
    await ensure(admin, counts, 'entity_users', { user_id: authUsers[p.key], org_id: orgOf(p), entity_id: null }, { role: p.org_role, is_primary: p.org_role === 'owner' });
  }
  const entityMembers: Array<[string, string]> = [['doctor', entDoctor.id], ['clinic', entClinic.id], ['coordinator', entClinic.id], ['lab', entLab.id], ['production', entLab.id], ['designer', entLab.id], ['accounts', entClinic.id], ['sales', entClinic.id], ['viewer', entClinic.id], ['dispatch', entLab.id], ['agent', entLab.id]];
  for (const [key, entityId] of entityMembers) {
    await ensure(admin, counts, 'entity_users', { user_id: authUsers[key], entity_id: entityId }, { role: 'member', org_id: null });
  }
  await ensure(admin, counts, 'member_invites', { email: `test.pending@${TEST_EMAIL_DOMAIN}` }, { org_id: orgClinic.id, display_name: 'ZZ TEST Pending Invite', global_role: 'user', org_role: 'member', status: 'pending', invited_by: actorId });

  /* ---------- 5. circles + resources ---------- */
  const circle = await ensure(admin, counts, 'circles', { name: `${TEST_TAG} Manual Circle` }, { org_id: orgClinic.id, description: 'TEST DATA — manual circle for access testing', kind: 'custom', created_by: actorId });
  for (const key of ['doctor', 'coordinator', 'designer']) {
    await ensure(admin, counts, 'circle_members', { circle_id: circle.id, member_type: 'user', member_id: authUsers[key] }, { added_by: actorId });
  }
  await ensure(admin, counts, 'circle_members', { circle_id: circle.id, member_type: 'entity', member_id: entClinic.id }, { added_by: actorId });

  const tool = await ensure(admin, counts, 'tools', { slug: 'zz-test-tool' }, { title: `${TEST_TAG} Sample Tool`, kind: 'document', storage_path: 'zz-test/tool.txt', description: 'TEST DATA — circle-granted tool', visibility: 'users', is_active: true, org_id: orgClinic.id, created_by: actorId });
  const kbDoc = await ensure(admin, counts, 'kb_documents', { title: `${TEST_TAG} Sample Knowledge Doc` }, { source_type: 'manual', status: 'ready', summary: 'TEST DATA — circle-granted knowledge document', org_id: orgClinic.id, uploaded_by: actorId });
  await ensure(admin, counts, 'circle_resources', { circle_id: circle.id, resource_type: 'tool', resource_id: tool.id }, { added_by: actorId });
  await ensure(admin, counts, 'circle_resources', { circle_id: circle.id, resource_type: 'kb_document', resource_id: kbDoc.id }, { added_by: actorId });

  /* ---------- 6. projects (patients) ---------- */
  const words = ['One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight'];
  const projects: any[] = [];
  for (let i = 0; i < 8; i++) {
    const label = `TEST-${String(i + 1).padStart(3, '0')}`;
    const p = await ensure(admin, counts, 'patients', { patient_id_label: label }, {
      patient_name: `Test Patient ${words[i]} (TEST)`,
      patient_age: 20 + i, patient_sex: i % 2 ? 'M' : 'F',
      contact_email: testEmail('doctor'), contact_phone: '+910000000000',
      clinic_name: entClinic.entity_name, doctor_name: entDoctor.entity_name, lab_name: entLab.entity_name,
      clinic_id: entClinic.id, doctor_id: entDoctor.id, lab_id: entLab.id,
      user_id: authUsers['doctor'], primary_user_id: authUsers['doctor'], country: 'India',
    });
    projects.push(p);
  }
  const [pA, pB, pC, pD] = projects;

  /* ---------- 7. clinical layer ---------- */
  await ensure(admin, counts, 'dental_history', { patient_id: pA.id }, { chief_complaint: 'TEST — crowding, upper arch', oral_hygiene: 'fair', occlusion_class: 'Class I', notes: 'TEST DATA' });
  await ensure(admin, counts, 'medical_history', { patient_id: pA.id }, { allergies: ['TEST penicillin'], conditions: ['TEST none'], blood_group: 'O+', notes: 'TEST DATA' });
  const finding = await ensure(admin, counts, 'clinical_findings', { patient_id: pA.id, finding_description: 'TEST — caries on 26 occlusal' }, { provider_id: authUsers['doctor'], tooth_numbers: ['26'], severity: 'moderate', status: 'open', created_by: authUsers['doctor'] });
  await ensure(admin, counts, 'clinical_notes', { patient_id: pA.id, note_type: 'soap' }, { provider_id: authUsers['doctor'], subjective: 'TEST — patient reports sensitivity', objective: 'TEST — occlusal cavitation 26', assessment: 'TEST — dental caries', plan_text: 'TEST — composite restoration' });
  const visit = await ensure(admin, counts, 'visits', { patient_id: pA.id, note: 'TEST — first consultation' }, { provider_id: authUsers['doctor'], visit_date: day(-7), status: 'completed', created_by: authUsers['doctor'] });

  /* ---------- 8. planning ---------- */
  const phase = await ensure(admin, counts, 'phases', { patient_id: pA.id, phase_name: 'TEST Phase 1' }, { phase_order: 1, status: 'active', description: 'TEST DATA' });
  const plan = await ensure(admin, counts, 'treatment_plans', { phase_id: phase.id, plan_name: 'TEST Treatment Plan A' }, { status: 'draft', plan_date: day(-5), notes: 'TEST DATA' });
  await ensure(admin, counts, 'plan_sections', { plan_id: plan.id, section_type: 'text' }, { data_json: { text: 'TEST — plan narrative section' }, caption: 'TEST section', sort_order: 1 });
  const option = await ensure(admin, counts, 'treatment_plan_options', { patient_id: pA.id, option_name: 'TEST Option — Aligners 20 steps' }, {
    description: 'TEST DATA — clear aligner therapy', status: 'proposed', total_estimate: 45000,
    procedures: [{ code: 'TEST-ALN', name: 'TEST Clear aligner therapy', fee: 45000, quantity: 1 }],
    finding_ids: [finding.id], created_by: authUsers['doctor'],
  });
  const journey = await ensure(admin, counts, 'journeys', { subject_kind: 'patient', subject_id: pA.id, kind: 'aligner_case' }, { patient_id: pA.id, goal: 'TEST — complete aligner therapy', status: 'active', current_stage: 'planning', owner_user_id: authUsers['coordinator'], created_by: actorId });
  for (const [seq, title] of [[1, 'TEST — records taken'], [2, 'TEST — plan approved'], [3, 'TEST — aligners delivered']] as Array<[number, string]>) {
    await ensure(admin, counts, 'journey_steps', { journey_id: journey.id, seq }, { title, status: seq === 1 ? 'done' : 'pending', assigned_to: authUsers['coordinator'] });
  }

  /* ---------- 9. aligners / devices ---------- */
  const treatment = await ensure(admin, counts, 'aligner_treatments', { patient_id: pA.id, arch: 'both' }, { total_aligners: 20, current_aligner_number: 3, start_date: day(-30), days_per_aligner: 10, status: 'active', plan_id: plan.id, primary_doctor_id: authUsers['doctor'], assigned_designer_id: authUsers['designer'], notes: 'TEST DATA', created_by: actorId });
  const lot = await ensure(admin, counts, 'aligner_lots', { treatment_id: treatment.id, lot_number: 1 }, { patient_id: pA.id, from_aligner: 1, to_aligner: 5, arch: 'both', status: 'delivered', device_type: 'aligner', eta_ship_date: day(-20), delivered_at: iso(-15), notes: 'TEST DATA', created_by: actorId });
  await ensure(admin, counts, 'aligner_changes', { lot_id: lot.id, aligner_number: 1 }, { patient_id: pA.id, treatment_id: treatment.id, due_date: day(-10), status: 'confirmed' }).catch?.(() => {});
  await ensure(admin, counts, 'device_lots', { patient_id: pB.id, device_type: 'retainer' }, { device_subtype: 'TEST Essix', quantity: 2, arch: 'upper', status: 'in_production', eta_ship_date: day(5), notes: 'TEST DATA', created_by: actorId });

  /* ---------- 10. production ---------- */
  const caseReq = await ensure(admin, counts, 'case_requests', { patient_name: pB.patient_name, request_name: 'TEST Case Request — Retainer' }, {
    user_id: authUsers['clinic'], patient_id: pB.id, request_type: 'retainer', work_order_type: 'new',
    status: 'submitted', is_submitted: true, clinic_id: entClinic.id, doctor_id: entDoctor.id, lab_id: entLab.id,
    clinic_name: entClinic.entity_name, doctor_name: entDoctor.entity_name, lab_name: entLab.entity_name, notes: 'TEST DATA',
  });
  const job = await ensure(admin, counts, 'production_jobs', { patient_id: pB.id, notes: 'TEST DATA — seeded job' }, { case_request_id: caseReq.id, job_type: 'retainer', arch: 'upper', status: 'in_progress', current_stage: 'design', priority: 'normal', assigned_designer: authUsers['designer'], assigned_technician: authUsers['production'], due_date: day(4), created_by: actorId });

  /* ---------- 11. inventory ---------- */
  const items: any[] = [];
  for (const [name, unit, stock] of [['ZZ TEST Aligner Sheet 0.75mm', 'sheet', 40], ['ZZ TEST Retainer Wire', 'metre', 12], ['ZZ TEST Model Resin', 'litre', 3]] as Array<[string, string, number]>) {
    items.push(await ensure(admin, counts, 'inventory_items', { name }, { category: 'TEST materials', unit, current_stock: stock, min_stock: 5, cost_per_unit: 100, supplier: 'ZZ TEST Supplier', notes: 'TEST DATA' }));
  }
  await ensure(admin, counts, 'inventory_transactions', { item_id: items[0].id, notes: 'TEST DATA — seeded consumption' }, { qty: -2, transaction_type: 'consume', job_id: job.id, created_by: actorId });
  await ensure(admin, counts, 'inventory_transactions', { item_id: items[1].id, notes: 'TEST DATA — seeded restock' }, { qty: 10, transaction_type: 'restock', created_by: actorId });

  /* ---------- 12. billing ---------- */
  const proc = await ensure(admin, counts, 'procedure_records', { patient_id: pA.id, procedure_name: 'TEST Composite restoration 26' }, { procedure_code: 'TEST-D2391', tooth_numbers: ['26'], status: 'completed', billing_status: 'unbilled', provider_id: authUsers['doctor'], performed_by_entity_id: entDoctor.id, fee: 3500, visit_id: visit.id, finding_id: finding.id, completed_by: authUsers['doctor'], completed_at: iso(-6), notes: 'TEST DATA — left unbilled on purpose' });
  await ensure(admin, counts, 'procedure_records', { patient_id: pB.id, procedure_name: 'TEST Scaling and polishing' }, { procedure_code: 'TEST-D1110', status: 'completed', billing_status: 'unbilled', provider_id: authUsers['doctor'], performed_by_entity_id: entDoctor.id, fee: 1500, completed_by: authUsers['doctor'], completed_at: iso(-3), notes: 'TEST DATA — left unbilled on purpose' });

  const invDraft = await ensure(admin, counts, 'invoices', { patient_name: pC.patient_name, display_id: 'TEST-INV-DRAFT' }, {
    user_id: authUsers['accounts'], patient_id: pC.id, status: 'draft', type: 'standard', amount_usd: 12000, currency_local: 'INR', exchange_rate: 83,
    items: [{ description: 'TEST line — consultation', amount: 12000, quantity: 1 }], due_date: day(15), client_entity_id: entClinic.id,
  });
  const invPaid = await ensure(admin, counts, 'invoices', { patient_name: pD.patient_name, display_id: 'TEST-INV-PAID' }, {
    user_id: authUsers['accounts'], patient_id: pD.id, status: 'paid', type: 'standard', amount_usd: 8000, currency_local: 'INR', exchange_rate: 83,
    items: [{ description: 'TEST line — retainer set', amount: 8000, quantity: 1 }], due_date: day(-5), balance_due: 0, is_locked: true, client_entity_id: entClinic.id,
  });
  await ensure(admin, counts, 'receipts', { invoice_id: invPaid.id, reference_number: 'TEST-RCPT-001' }, { amount: 8000, payment_date: day(-4), payment_method: 'bank_transfer', notes: 'TEST DATA', idempotency_key: 'zz-test-rcpt-001' });
  const est = await ensure(admin, counts, 'invoices', { patient_name: pA.patient_name, display_id: 'TEST-EST-001' }, {
    user_id: authUsers['accounts'], patient_id: pA.id, status: 'draft', type: 'estimate', amount_usd: 45000, currency_local: 'INR', exchange_rate: 83,
    items: [{ description: 'TEST Clear aligner therapy', amount: 45000, quantity: 1 }], plan_id: plan.id, plan_option_id: option.id, client_entity_id: entClinic.id,
  });
  await ensure(admin, counts, 'expenses', { description: 'TEST expense — courier to lab' }, { vendor_name: 'ZZ TEST Courier', amount: 450, currency: 'INR', fx_rate: 83, category: 'logistics', is_billable: true, user_id: authUsers['accounts'], patient_id: pB.id, production_job_id: job.id, notes: 'TEST DATA' });

  // credit note against the settled+locked invoice, through the real path
  const { data: existingCn } = await admin.from('invoices').select('id').eq('parent_invoice_id', invPaid.id).eq('type', 'credit_note').limit(1);
  if (!existingCn?.length) {
    const { error } = await admin.rpc('issue_credit_note', { _invoice_id: invPaid.id, _amount: 500, _reason: 'TEST DATA — seeded credit note', _items: [{ description: 'TEST goodwill adjustment', amount: 500 }] });
    if (error) notes.push(`issue_credit_note: ${error.message}`); else bump(counts, 'invoices (credit note)');
  }

  /* ---------- 13. appointments ---------- */
  await ensure(admin, counts, 'appointments', { patient_id: pA.id, notes: 'TEST DATA — completed past visit' }, { provider_id: authUsers['doctor'], appointment_date: day(-7), start_time: '10:00', duration_minutes: 30, type: 'consultation', status: 'completed', provider_name: entDoctor.entity_name, doctor_entity_id: entDoctor.id });
  const appt = await ensure(admin, counts, 'appointments', { patient_id: pB.id, notes: 'TEST DATA — confirmed upcoming visit' }, { provider_id: authUsers['doctor'], appointment_date: day(3), start_time: '11:00', duration_minutes: 45, type: 'review', status: 'confirmed', provider_name: entDoctor.entity_name, doctor_entity_id: entDoctor.id });
  await ensure(admin, counts, 'appointment_change_requests', { appointment_id: appt.id, reason: 'TEST DATA — patient asked to move later' }, {
    requested_by: authUsers['coordinator'], requester_kind: 'staff', request_type: 'reschedule', status: 'pending',
    proposed_start: `${day(5)}T15:00:00Z`, proposed_end: `${day(5)}T15:45:00Z`,
  });

  /* ---------- 13b. consent ---------- */
  const { data: tpl } = await admin.from('consent_templates').select('id,name').limit(1);
  await ensure(admin, counts, 'signed_consents', { patient_id: pA.id, template_name: 'ZZ TEST Consent Template' }, {
    template_id: tpl?.[0]?.id ?? null,
    rendered_html: '<p>TEST DATA — signed consent placeholder.</p>',
    signer_name: 'Test Patient One (TEST)', signer_email: testEmail('doctor'),
    content_hash: 'zz-test-consent-hash', signed_at: iso(-6), signed_by: authUsers['doctor'], tier: 2,
  });

  /* ---------- 14. comms, tasks, captures ---------- */
  await ensure(admin, counts, 'tasks', { patient_id: pA.id, title: 'TEST task — chase records' }, { description: 'TEST DATA', assigned_to: authUsers['coordinator'], due_date: day(2), status: 'pending', created_by: actorId });
  await ensure(admin, counts, 'tasks', { patient_id: pB.id, title: 'TEST task — confirm delivery date' }, { description: 'TEST DATA', assigned_to: authUsers['dispatch'], due_date: day(6), status: 'pending', created_by: actorId });
  await ensure(admin, counts, 'communications', { subject: 'TEST thread — case discussion' }, { sender_id: authUsers['doctor'], sender_name: 'ZZ TEST Dr. Doctor', content: 'TEST DATA — seeded message on the test project.', message: 'TEST DATA — seeded message on the test project.', type: 'message', related_type: 'patient', related_id: pA.id, case_id: pA.id, recipient_ids: [authUsers['coordinator']] });
  await ensure(admin, counts, 'notifications', { user_id: authUsers['coordinator'], title: 'TEST notification — review the test project' }, { body: 'TEST DATA — seeded notification.', link: `/patient/${pA.id}`, is_read: false });
  await ensure(admin, counts, 'quick_captures', { user_id: authUsers['doctor'], body_text: 'TEST quick capture — check 26 next visit' }, { teeth: ['26'], suggested_patient_id: pA.id, status: 'open', labels: ['TEST'], event_name: 'TEST capture' });

  /* ---------- 15. assets ---------- */
  const bucket = 'case-files';
  const files: Array<[string, string]> = [
    ['zz-test/zz-test-clinical-note.txt', 'ZZ TEST clinical note placeholder — safe to delete.\n'],
    ['zz-test/zz-test-lab-sheet.txt', 'ZZ TEST lab prescription placeholder — safe to delete.\n'],
  ];
  for (const [path, body] of files) {
    const up = await admin.storage.from(bucket).upload(path, new Blob([body], { type: 'text/plain' }), { upsert: true, contentType: 'text/plain' });
    if (up.error) { notes.push(`storage ${path}: ${up.error.message}`); continue; }
    const asset = await ensure(admin, counts, 'assets', { file_url: `${bucket}/${path}` }, {
      original_name: path.split('/').pop(), file_type: 'text/plain', file_size: body.length, category: 'TEST',
      case_id: pA.id, related_id: pA.id, uploaded_by: actorId, is_viewable: true, is_downloadable: true, tags: ['TEST'],
    });
    await ensure(admin, counts, 'asset_links', { asset_id: asset.id, related_id: pA.id }, { created_by: actorId });
  }

  /* ---------- 16. entity links ---------- */
  await ensure(admin, counts, 'entity_links', { from_kind: 'clinic', from_id: entClinic.id, to_kind: 'lab', to_id: entLab.id, rel_type: 'works_with' }, { created_by: actorId, metadata: { note: 'TEST DATA' } });
  await ensure(admin, counts, 'entity_links', { from_kind: 'doctor', from_id: entDoctor.id, to_kind: 'clinic', to_id: entClinic.id, rel_type: 'practises_at' }, { created_by: actorId, metadata: { note: 'TEST DATA' } });

  /* ---------- 17. assignments (real project access for the doctor) ---------- */
  await ensure(admin, counts, 'user_assignments', { user_id: authUsers['doctor'], assignment_type: 'doctor', assignment_value: entDoctor.entity_name }, { assignment_entity_id: entDoctor.id, assigned_by: actorId, is_primary: true });
  await ensure(admin, counts, 'user_assignments', { user_id: authUsers['clinic'], assignment_type: 'clinic', assignment_value: entClinic.entity_name }, { assignment_entity_id: entClinic.id, assigned_by: actorId, is_primary: true });
  await ensure(admin, counts, 'user_assignments', { user_id: authUsers['lab'], assignment_type: 'lab', assignment_value: entLab.entity_name }, { assignment_entity_id: entLab.id, assigned_by: actorId, is_primary: true });

  return {
    ok: true,
    password: TEST_PASSWORD,
    logins: TEST_PEOPLE.map((p) => ({ email: testEmail(p.key), role: p.role, org_role: p.org_role, org: p.org === 'clinic' ? orgClinic.name : orgLab.name })),
    orgs: [orgClinic.name, orgLab.name],
    projects: projects.map((p) => p.patient_id_label),
    created: counts,
    notes,
  };
}

/** Removes every TEST WORLD record, children first. */
export async function removeTestWorld(admin: any) {
  const removed: Counts = {};
  const del = async (table: string, apply: (q: any) => any) => {
    const { data, error } = await apply(admin.from(table).delete()).select('id');
    if (error) throw new Error(`${table}: ${error.message}`);
    removed[table] = data?.length ?? 0;
  };

  const ids = async (table: string, apply: (q: any) => any, col = 'id') => {
    const { data, error } = await apply(admin.from(table).select(col));
    if (error) throw new Error(`${table} (id scan): ${error.message}`);
    return (data ?? []).map((r: any) => r[col]);
  };

  const patientIds = await ids('patients', (q: any) => q.like('patient_id_label', 'TEST-%'));
  const entityIds = await ids('settings_entities', (q: any) => q.like('entity_name', `${TEST_TAG}%`));
  const circleIds = await ids('circles', (q: any) => q.or(`name.like.${TEST_TAG}%,source_entity_id.in.(${entityIds.length ? entityIds.join(',') : '00000000-0000-0000-0000-000000000000'})`));
  const orgIds = await ids('organisations', (q: any) => q.like('name', `${TEST_TAG}%`));
  const invoiceIds = await ids('invoices', (q: any) => (patientIds.length ? q.in('patient_id', patientIds) : q.eq('id', '00000000-0000-0000-0000-000000000000')));
  const inP = (q: any, col = 'patient_id') => (patientIds.length ? q.in(col, patientIds) : q.eq('id', '00000000-0000-0000-0000-000000000000'));

  if (invoiceIds.length) {
    await del('receipts', (q: any) => q.in('invoice_id', invoiceIds));
    await del('contribution_postings', (q: any) => q.in('invoice_id', invoiceIds));
    await del('credit_lots', (q: any) => q.in('source_invoice_id', invoiceIds));
  }
  await del('procedure_records', (q: any) => inP(q));
  await del('expenses', (q: any) => inP(q));
  await del('invoices', (q: any) => inP(q));
  const apptIds = await ids('appointments', (a: any) => inP(a));
  if (apptIds.length) await del('appointment_change_requests', (q: any) => q.in('appointment_id', apptIds));
  await del('appointments', (q: any) => inP(q));
  await del('aligner_changes', (q: any) => inP(q));
  await del('aligner_lots', (q: any) => inP(q));
  await del('aligner_treatments', (q: any) => inP(q));
  await del('device_lots', (q: any) => inP(q));
  await del('inventory_transactions', (q: any) => q.like('notes', 'TEST DATA%'));
  await del('inventory_items', (q: any) => q.like('name', `${TEST_TAG}%`));
  await del('production_jobs', (q: any) => inP(q));
  await del('case_requests', (q: any) => inP(q));
  const journeyIds = await ids('journeys', (a: any) => inP(a));
  if (journeyIds.length) await del('journey_steps', (q: any) => q.in('journey_id', journeyIds));
  await del('journeys', (q: any) => inP(q));
  await del('treatment_plan_options', (q: any) => inP(q));
  const phaseIds = await ids('phases', (q: any) => inP(q));
  if (phaseIds.length) {
    const planIds = await ids('treatment_plans', (a: any) => a.in('phase_id', phaseIds));
    if (planIds.length) await del('plan_sections', (q: any) => q.in('plan_id', planIds));
    await del('treatment_plans', (q: any) => q.in('phase_id', phaseIds));
  }
  await del('phases', (q: any) => inP(q));
  await del('clinical_notes', (q: any) => inP(q));
  await del('clinical_findings', (q: any) => inP(q));
  await del('visits', (q: any) => inP(q));
  await del('signed_consents', (q: any) => inP(q));
  await del('dental_history', (q: any) => inP(q));
  await del('medical_history', (q: any) => inP(q));
  await del('tasks', (q: any) => inP(q));
  await del('asset_links', (q: any) => q.in('related_id', patientIds.length ? patientIds : ['00000000-0000-0000-0000-000000000000']));
  await del('assets', (q: any) => q.like('file_url', '%zz-test/%'));
  await admin.storage.from('case-files').remove(['zz-test/zz-test-clinical-note.txt', 'zz-test/zz-test-lab-sheet.txt']);
  await del('quick_captures', (q: any) => q.like('body_text', 'TEST quick capture%'));
  await del('communications', (q: any) => q.like('subject', 'TEST thread%'));
  await del('patients', (q: any) => q.like('patient_id_label', 'TEST-%'));

  if (circleIds.length) {
    await del('circle_members', (q: any) => q.in('circle_id', circleIds));
    await del('circle_resources', (q: any) => q.in('circle_id', circleIds));
    await del('circles', (q: any) => q.in('id', circleIds));
  }
  await del('entity_links', (q: any) => (entityIds.length ? q.in('from_id', entityIds) : q.eq('id', '00000000-0000-0000-0000-000000000000')));
  await del('tools', (q: any) => q.eq('slug', 'zz-test-tool'));
  await del('kb_documents', (q: any) => q.like('title', `${TEST_TAG}%`));
  await del('member_invites', (q: any) => q.like('email', `%@${TEST_EMAIL_DOMAIN}`));

  // logins last: their FK'd rows are gone by now
  let deletedLogins = 0;
  const emails = new Set(TEST_PEOPLE.map((p) => testEmail(p.key)));
  for (let page = 1; page <= 5; page++) {
    const { data } = await admin.auth.admin.listUsers({ page, perPage: 200 });
    const list = data?.users ?? [];
    for (const u of list) {
      if (!emails.has((u.email ?? '').toLowerCase())) continue;
      const { error } = await admin.auth.admin.deleteUser(u.id);
      if (!error) deletedLogins++;
    }
    if (list.length < 200) break;
  }
  removed['auth.users'] = deletedLogins;
  if (entityIds.length) await del('entity_users', (q: any) => q.in('entity_id', entityIds));
  if (orgIds.length) {
    await del('entity_users', (q: any) => q.in('org_id', orgIds));
    await del('settings_entities', (q: any) => q.in('id', entityIds.length ? entityIds : ['00000000-0000-0000-0000-000000000000']));
    await del('organisations', (q: any) => q.in('id', orgIds));
  }
  return { ok: true, removed };
}
