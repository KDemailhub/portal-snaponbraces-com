// Seeds demo users for each role with pre-set password "Demo@2024!"
// Idempotent: skips users that already exist; ensures role+display name regardless.
// Also seeds 3 demo patient cases owned by Dr. Demo, all linked to patient.demo@kdx.test
// so signing in as Patient Demo immediately shows real data (active aligner, pending invoice, unsigned consent).
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

interface DemoUser { email: string; display_name: string; role: string; }

const DEMO_USERS: DemoUser[] = [
  { email: 'dr.demo@kdx.test',         display_name: 'Dr. Demo (Doctor)',           role: 'doctor' },
  { email: 'ortho.demo@kdx.test',      display_name: 'Ortho Demo (Orthodontist)',   role: 'doctor' },
  { email: 'reception.demo@kdx.test',  display_name: 'Reception Demo',              role: 'receptionist' },
  { email: 'coordinator.demo@kdx.test',display_name: 'Coordinator Demo',            role: 'coordinator' },
  { email: 'lab.demo@kdx.test',        display_name: 'Lab Demo (Designer)',         role: 'designer' },
  { email: 'production.demo@kdx.test', display_name: 'Production Demo',             role: 'production' },
  { email: 'dispatch.demo@kdx.test',   display_name: 'Dispatch Demo',               role: 'dispatch' },
  { email: 'accounts.demo@kdx.test',   display_name: 'Accounts Demo',               role: 'accounts' },
  { email: 'patient.demo@kdx.test',    display_name: 'Patient Demo',                role: 'patient' },
];

const DEMO_PASSWORD = 'Demo@2024!';
const PATIENT_EMAIL = 'patient.demo@kdx.test';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  try {
    const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
    const SERVICE_ROLE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const admin = createClient(SUPABASE_URL, SERVICE_ROLE, { auth: { autoRefreshToken: false, persistSession: false } });

    const authHeader = req.headers.get('Authorization');
    if (!authHeader) return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

    const userClient = createClient(SUPABASE_URL, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: { user }, error: userErr } = await userClient.auth.getUser();
    if (userErr || !user) return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

    const { data: roleRow } = await admin.from('user_roles').select('role').eq('user_id', user.id).eq('role', 'admin').maybeSingle();
    if (!roleRow) return new Response(JSON.stringify({ error: 'Forbidden — admin only' }), { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

    const results: { email: string; status: 'created' | 'updated' | 'error'; error?: string }[] = [];
    const userIds: Record<string, string> = {};
    const { data: list } = await admin.auth.admin.listUsers({ page: 1, perPage: 200 });

    for (const u of DEMO_USERS) {
      try {
        const existing = list?.users?.find((x) => (x.email || '').toLowerCase() === u.email.toLowerCase());
        let userId: string;
        let status: 'created' | 'updated';
        if (existing) {
          userId = existing.id;
          await admin.auth.admin.updateUserById(userId, { password: DEMO_PASSWORD, email_confirm: true, user_metadata: { display_name: u.display_name } });
          status = 'updated';
        } else {
          const { data: created, error: createErr } = await admin.auth.admin.createUser({
            email: u.email, password: DEMO_PASSWORD, email_confirm: true, user_metadata: { display_name: u.display_name },
          });
          if (createErr || !created.user) throw createErr || new Error('Failed to create user');
          userId = created.user.id;
          status = 'created';
        }
        userIds[u.email] = userId;
        await admin.from('profiles').upsert({ user_id: userId, display_name: u.display_name, email: u.email }, { onConflict: 'user_id' });
        await admin.from('user_roles').upsert({ user_id: userId, role: u.role }, { onConflict: 'user_id,role' });
        results.push({ email: u.email, status });
      } catch (e) {
        results.push({ email: u.email, status: 'error', error: e instanceof Error ? e.message : String(e) });
      }
    }

    // ---- Seed patient demo cases (idempotent) ----
    const seedResults: Record<string, string> = {};
    try {
      const doctorId = userIds['dr.demo@kdx.test'];
      const accountsId = userIds['accounts.demo@kdx.test'] ?? doctorId;

      if (doctorId) {
        // Find or create the 3 demo patient cases keyed by patient_id_label
        const cases = [
          { label: 'DEMO-ALIGN', patient_name: 'Demo Patient (Aligners)' },
          { label: 'DEMO-INV',   patient_name: 'Demo Patient (Invoice)' },
          { label: 'DEMO-CONS',  patient_name: 'Demo Patient (Consent)' },
        ];
        const ids: Record<string, string> = {};
        for (const c of cases) {
          const { data: existing } = await admin.from('patients').select('id').eq('patient_id_label', c.label).maybeSingle();
          if (existing?.id) {
            await admin.from('patients').update({
              contact_email: PATIENT_EMAIL, primary_user_id: doctorId, doctor_name: 'Dr. Demo',
            }).eq('id', existing.id);
            ids[c.label] = existing.id;
          } else {
            const { data: ins, error: insErr } = await admin.from('patients').insert({
              patient_name: c.patient_name, patient_id_label: c.label, contact_email: PATIENT_EMAIL,
              patient_age: 28, patient_sex: 'F', primary_user_id: doctorId, user_id: doctorId,
              doctor_name: 'Dr. Demo',
            }).select('id').single();
            if (insErr) throw insErr;
            ids[c.label] = ins.id;
          }
        }
        seedResults.patients = `${Object.keys(ids).length} demo patients ready`;

        // Aligner treatment for DEMO-ALIGN — upper + lower, 10 stages each
        const alignPid = ids['DEMO-ALIGN'];
        if (alignPid) {
          for (const arch of ['upper', 'lower'] as const) {
            const { data: existingT } = await admin.from('aligner_treatments')
              .select('id').eq('patient_id', alignPid).eq('arch', arch).eq('status', 'active').maybeSingle();
            if (!existingT) {
              const { data: t } = await admin.from('aligner_treatments').insert({
                patient_id: alignPid, arch, total_aligners: 10, days_per_aligner: 14,
                start_date: new Date().toISOString().slice(0, 10), status: 'active',
                primary_doctor_id: doctorId, created_by: doctorId,
              }).select('id').single();
              if (t?.id) {
                const today = new Date();
                const rows = Array.from({ length: 10 }, (_, i) => ({
                  treatment_id: t.id, aligner_number: i + 1,
                  due_date: new Date(today.getTime() + i * 14 * 86400000).toISOString().slice(0, 10),
                }));
                await admin.from('aligner_changes').insert(rows);
              }
            }
          }
          seedResults.aligners = 'upper + lower active';
        }

        // Pending invoice for DEMO-INV
        const invPid = ids['DEMO-INV'];
        if (invPid) {
          const { data: existingInv } = await admin.from('invoices')
            .select('id').eq('patient_id', invPid).eq('status', 'sent').maybeSingle();
          if (!existingInv) {
            await admin.from('invoices').insert({
              patient_id: invPid, patient_name: 'Demo Patient (Invoice)', user_id: accountsId,
              primary_user_id: accountsId, amount_usd: 450, balance_due: 450,
              status: 'sent', currency_local: 'USD',
              items: [{ description: 'Aligner setup fee', qty: 1, unit_price: 450, total: 450 }],
            } as never);
          }
          seedResults.invoice = 'pending';
        }

        // Unsigned consent for DEMO-CONS
        const consPid = ids['DEMO-CONS'];
        if (consPid) {
          const { data: tmpl } = await admin.from('consent_templates').select('id, body_html').limit(1).maybeSingle();
          if (tmpl?.id) {
            const { data: existingC } = await admin.from('patient_consents')
              .select('id').eq('patient_id', consPid).eq('status', 'draft').maybeSingle();
            if (!existingC) {
              await admin.from('patient_consents').insert({
                patient_id: consPid, template_id: tmpl.id,
                generated_html: tmpl.body_html || '<p>Demo consent — please review and sign.</p>',
                status: 'draft',
              });
            }
            seedResults.consent = 'unsigned draft';
          }
        }

        // Force re-link: triggers fire on UPDATE of contact_email so above already auto-linked.
        // Belt-and-braces: explicit upsert into user_assignments for patient.demo
        const patientUserId = userIds[PATIENT_EMAIL];
        if (patientUserId) {
          for (const pid of Object.values(ids)) {
            await admin.from('user_assignments').upsert({
              user_id: patientUserId, assignment_type: 'patient', assignment_value: pid, is_primary: true,
            }, { onConflict: 'user_id,assignment_type,assignment_value' });
          }
          seedResults.linkage = 'patient assignments confirmed';
        }
      }
    } catch (e) {
      seedResults.error = e instanceof Error ? e.message : String(e);
    }

    return new Response(JSON.stringify({ password: DEMO_PASSWORD, results, seedResults }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (e) {
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : String(e) }), {
      status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
