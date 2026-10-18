import { supabaseAdmin } from '@/integrations/supabase/client.server';

/**
 * Readiness test world (admin only, idempotent). Every login uses the
 * @kdx.test domain and every organisation starts with "ZZ Test" so the
 * teardown checklist can find them. Internal staff hold global roles only:
 * the client-org guard forbids internal roles inside clinic/lab organisations.
 */
const PASSWORD = 'ZzTest@2026!';

type Member = { email: string; name: string; roles: string[]; org?: 'clinic' | 'distributor'; orgRole?: string };

const MEMBERS: Member[] = [
  { email: 'owner.clinic@kdx.test', name: 'ZZ Clinic Owner', roles: ['clinic'], org: 'clinic', orgRole: 'owner' },
  { email: 'doctor.clinic@kdx.test', name: 'ZZ Dr Test', roles: ['doctor'], org: 'clinic', orgRole: 'member' },
  { email: 'reception.clinic@kdx.test', name: 'ZZ Reception', roles: ['receptionist'], org: 'clinic', orgRole: 'member' },
  { email: 'owner.dist@kdx.test', name: 'ZZ Distributor Owner', roles: ['clinic'], org: 'distributor', orgRole: 'owner' },
  { email: 'front.dist@kdx.test', name: 'ZZ Distributor Front Desk', roles: ['receptionist'], org: 'distributor', orgRole: 'member' },
  { email: 'coordinator@kdx.test', name: 'ZZ Coordinator', roles: ['coordinator'] },
  { email: 'designer@kdx.test', name: 'ZZ Designer', roles: ['designer'] },
  { email: 'production@kdx.test', name: 'ZZ Production', roles: ['production'] },
  { email: 'dispatch@kdx.test', name: 'ZZ Dispatch', roles: ['dispatch'] },
  { email: 'accounts@kdx.test', name: 'ZZ Accounts', roles: ['accounts'] },
  { email: 'sales@kdx.test', name: 'ZZ Sales', roles: ['sales'] },
  { email: 'agent@kdx.test', name: 'ZZ Customer Agent', roles: ['customer_agent'] },
  { email: 'user@kdx.test', name: 'ZZ Default User', roles: ['user'] },
];

const CLINIC_MODULES = ['appointments', 'assets', 'case_planning', 'aligner_tracking', 'clinical', 'communications',
  'finance', 'invoicing', 'inventory', 'kanban', 'presets', 'sharing', 'storefront', 'terminology', 'kiosk', 'knowledge'];
const DIST_MODULES = ['communications', 'storefront', 'invoicing', 'assets', 'terminology'];

export async function handleSeedTestWorld(_d: unknown, context: { userId: string; supabase: any }) {
  const admin = supabaseAdmin;
  const { data: isAdmin, error: roleErr } = await context.supabase
    .from('user_roles').select('role').eq('user_id', context.userId).eq('role', 'admin').maybeSingle();
  if (roleErr || !isAdmin) throw new Error('Forbidden — admin only');

  const orgs: Record<string, string> = {};
  for (const [key, name, kind, mods, prefix] of [
    ['clinic', 'ZZ Test Clinic', 'clinic', CLINIC_MODULES, 'ZZC'],
    ['distributor', 'ZZ Test Distributor', 'company', DIST_MODULES, 'ZZD'],
  ] as const) {
    const { data: existing } = await admin.from('organisations').select('id').eq('name', name).maybeSingle();
    if (existing) { orgs[key] = existing.id; continue; }
    const { data, error } = await context.supabase.rpc('create_organisation_guided', {
      _name: name, _kind: kind, _modules: mods as unknown as string[], _owner_user_id: null,
      _default_currency: 'USD', _legal_name: `${name} Ltd (TEST)`, _billing_address: 'Test address, Dar es Salaam',
      _tax_identifier: null, _invoice_prefix: prefix,
    });
    if (error) throw new Error(`${name}: ${error.message}`);
    orgs[key] = (data as any).id;
  }

  const { data: list } = await admin.auth.admin.listUsers({ page: 1, perPage: 500 });
  const results: Array<{ email: string; status: string; error?: string }> = [];
  for (const m of MEMBERS) {
    try {
      let uid = list?.users?.find((u) => (u.email || '').toLowerCase() === m.email)?.id;
      if (uid) {
        await admin.auth.admin.updateUserById(uid, { password: PASSWORD, email_confirm: true });
      } else {
        const { data, error } = await admin.auth.admin.createUser({
          email: m.email, password: PASSWORD, email_confirm: true, user_metadata: { display_name: m.name },
        });
        if (error || !data.user) throw error || new Error('create failed');
        uid = data.user.id;
      }
      await admin.from('profiles').upsert({ user_id: uid, display_name: m.name, email: m.email }, { onConflict: 'user_id' });
      if (m.org) {
        const { data: has } = await admin.from('entity_users').select('id').eq('org_id', orgs[m.org]).eq('user_id', uid).maybeSingle();
        if (!has) {
          const { error } = await admin.from('entity_users').insert(
            { org_id: orgs[m.org], user_id: uid, role: m.orgRole, is_primary: m.orgRole === 'owner' });
          if (error) throw new Error(error.message);
        }
      }
      for (const r of m.roles) {
        const { error } = await admin.from('user_roles').upsert({ user_id: uid, role: r } as any, { onConflict: 'user_id,role' });
        if (error) throw new Error(error.message);
      }
      results.push({ email: m.email, status: 'ok' });
    } catch (e) {
      results.push({ email: m.email, status: 'error', error: e instanceof Error ? e.message : JSON.stringify(e) });
    }
  }
  return { orgs, results };
}
