// Idempotent: ensures inkd@kdx.8shield.net exists with the canonical password
// and has the 'admin' role. Safe to call repeatedly; no-ops if already correct.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const ROOT_EMAIL = 'inkd@kdx.8shield.net';
const ROOT_PASSWORD = 'Inkd@Admin2024!';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsHeaders });

  try {
    const supabase = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
      { auth: { autoRefreshToken: false, persistSession: false } }
    );

    // 1. Find or create user
    let userId: string | null = null;
    const { data: list, error: listErr } = await supabase.auth.admin.listUsers({ page: 1, perPage: 1000 });
    if (listErr) throw listErr;
    const existing = list.users.find((u) => u.email?.toLowerCase() === ROOT_EMAIL.toLowerCase());

    if (existing) {
      userId = existing.id;
      // Reset password + confirm email
      const { error: updErr } = await supabase.auth.admin.updateUserById(userId, {
        password: ROOT_PASSWORD,
        email_confirm: true,
      });
      if (updErr) throw updErr;
    } else {
      const { data: created, error: createErr } = await supabase.auth.admin.createUser({
        email: ROOT_EMAIL,
        password: ROOT_PASSWORD,
        email_confirm: true,
        user_metadata: { display_name: 'Inkd Admin' },
      });
      if (createErr) throw createErr;
      userId = created.user!.id;
    }

    // 2. Ensure admin role row
    const { error: roleErr } = await supabase
      .from('user_roles')
      .upsert({ user_id: userId, role: 'admin' }, { onConflict: 'user_id,role' });
    if (roleErr) throw roleErr;

    return new Response(
      JSON.stringify({ ok: true, user_id: userId, email: ROOT_EMAIL }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 200 }
    );
  } catch (e) {
    return new Response(
      JSON.stringify({ ok: false, error: (e as Error).message }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 500 }
    );
  }
});
