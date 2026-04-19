// Seeds demo users for each role with pre-set password "Demo@2024!"
// Idempotent: skips users that already exist; ensures role+display name regardless.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

interface DemoUser {
  email: string;
  display_name: string;
  role: string;
}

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

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  try {
    const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
    const SERVICE_ROLE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const admin = createClient(SUPABASE_URL, SERVICE_ROLE, { auth: { autoRefreshToken: false, persistSession: false } });

    // Verify caller is admin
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

    for (const u of DEMO_USERS) {
      try {
        // Check if user exists by listing (admin API doesn't expose direct getByEmail)
        const { data: list } = await admin.auth.admin.listUsers({ page: 1, perPage: 200 });
        const existing = list?.users?.find((x) => (x.email || '').toLowerCase() === u.email.toLowerCase());

        let userId: string;
        let status: 'created' | 'updated';
        if (existing) {
          userId = existing.id;
          // Reset password & confirm email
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

        // Ensure profile row
        await admin.from('profiles').upsert({ user_id: userId, display_name: u.display_name, email: u.email }, { onConflict: 'user_id' });

        // Ensure role
        await admin.from('user_roles').upsert({ user_id: userId, role: u.role }, { onConflict: 'user_id,role' });

        results.push({ email: u.email, status });
      } catch (e) {
        results.push({ email: u.email, status: 'error', error: e instanceof Error ? e.message : String(e) });
      }
    }

    return new Response(JSON.stringify({ password: DEMO_PASSWORD, results }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (e) {
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : String(e) }), {
      status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
