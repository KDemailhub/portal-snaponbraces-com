import { createClient } from '@supabase/supabase-js';
import { handleProvisionOrgMember } from '@/lib/provision-org-member.server';

const URL = process.env.SUPABASE_URL!;
const SR = process.env.SUPABASE_SERVICE_ROLE_KEY!;
const ANON = process.env.SUPABASE_PUBLISHABLE_KEY || process.env.VITE_SUPABASE_PUBLISHABLE_KEY!;
const admin = createClient(URL, SR, { auth: { persistSession: false } });

const ORG = '10b658b5-b4b9-45a2-9ea4-979e9a953675';
const ENTITY = '4f13fab4-3783-42eb-aff7-f5eaacdca994';
const DRIVER = 'proof.driver@inkd-test.local';
const TESTER = 'proof.tester@inkd-test.local';
const NOACCESS = 'proof.noaccess@inkd-test.local';
const PW = 'Aa1!provisionproof2026';

async function findUser(email: string) {
  for (let page = 1; page <= 10; page++) {
    const { data } = await admin.auth.admin.listUsers({ page, perPage: 200 });
    const hit = data?.users.find(u => (u.email||'').toLowerCase() === email);
    if (hit) return hit;
    if (!data || data.users.length < 200) return null;
  }
  return null;
}

async function main() {
  // driver = platform admin caller
  let d = await findUser(DRIVER);
  if (!d) {
    const { data, error } = await admin.auth.admin.createUser({ email: DRIVER, password: PW, email_confirm: true });
    if (error) throw error; d = data.user!;
  }
  await admin.from('user_roles').upsert({ user_id: d.id, role: 'admin' }, { onConflict: 'user_id,role' });
  console.log('driver', d.id);

  const anonC = createClient(URL, ANON, { auth: { persistSession: false } });
  const { data: sess, error: sErr } = await anonC.auth.signInWithPassword({ email: DRIVER, password: PW });
  if (sErr) throw sErr;
  const token = sess.session!.access_token;
  const userClient = createClient(URL, ANON, {
    auth: { persistSession: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });

  console.log('\n=== A. provision test person WITH assignment ===');
  try {
    const r = await handleProvisionOrgMember({
      org_id: ORG, email: TESTER, display_name: 'Proof Tester',
      global_role: 'user', org_role: 'member',
      assignment_type: 'clinic', assignment_value: 'The Esthetic Zone', assignment_entity_id: ENTITY,
      password: PW,
    } as any, { supabase: userClient as any, userId: d.id });
    console.log(JSON.stringify(r, null, 2));
  } catch (e: any) { console.log('FAILED:', e.message); }

  console.log('\n=== B. idempotency: same email again ===');
  try {
    const r2 = await handleProvisionOrgMember({
      org_id: ORG, email: TESTER, display_name: 'Proof Tester',
      global_role: 'user', org_role: 'member',
      assignment_type: 'clinic', assignment_value: 'The Esthetic Zone', assignment_entity_id: ENTITY,
    } as any, { supabase: userClient as any, userId: d.id });
    console.log(JSON.stringify(r2, null, 2));
  } catch (e: any) { console.log('FAILED:', e.message); }

  console.log('\n=== C. zero-access guard: no assignment ===');
  try {
    const r3 = await handleProvisionOrgMember({
      org_id: ORG, email: NOACCESS, display_name: 'No Access',
      global_role: 'user', org_role: 'member',
    } as any, { supabase: userClient as any, userId: d.id });
    console.log('UNEXPECTED SUCCESS', JSON.stringify(r3));
  } catch (e: any) { console.log('refused as expected:', e.message); }
  console.log('orphan login for noaccess?', !!(await findUser(NOACCESS)));

  const t = await findUser(TESTER);
  console.log('\ntester auth id:', t?.id);
}
main().then(()=>process.exit(0)).catch(e=>{console.error(e);process.exit(1)});
