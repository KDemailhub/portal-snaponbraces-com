// Idempotent: ensures inkd@kdx.8shield.net has the 'admin' role.
// Creates the user only if they don't exist. NEVER updates an existing user
// (updating via admin API invalidates active sessions → causes 403 right after login).
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

// Configurable via secret. Falls back to the original hardcoded address only if
// the secret is not set, so existing deployments keep working during the rollout.
const ROOT_EMAIL = (Deno.env.get('ROOT_ADMIN_EMAIL') ?? 'inkd@kdx.8shield.net').trim().toLowerCase();
// Password is only used when CREATING the user for the first time.
// If the user already exists, this value is never read or applied
// (we never update existing users — that would invalidate sessions).
const ROOT_PASSWORD = Deno.env.get('ROOT_ADMIN_PASSWORD') ?? '';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsHeaders });

  try {
    // Require an authenticated caller so this bootstrap endpoint can't be
    // probed anonymously. Any signed-in user is fine — the function is
    // idempotent and only grants admin to the hardcoded ROOT_EMAIL.
    const auth = req.headers.get('Authorization');
    if (!auth?.startsWith('Bearer ')) {
      return new Response(JSON.stringify({ ok: false, error: 'unauthorized' }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 401,
      });
    }
    const authClient = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_ANON_KEY')!,
      { global: { headers: { Authorization: auth } } }
    );
    const { data: uRes } = await authClient.auth.getUser();
    if (!uRes?.user) {
      return new Response(JSON.stringify({ ok: false, error: 'unauthorized' }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 401,
      });
    }

    const supabase = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
      { auth: { autoRefreshToken: false, persistSession: false } }
    );

    let userId: string | null = null;
    const { data: list, error: listErr } = await supabase.auth.admin.listUsers({ page: 1, perPage: 1000 });
    if (listErr) throw listErr;
    const existing = list.users.find((u) => u.email?.toLowerCase() === ROOT_EMAIL.toLowerCase());

    if (existing) {
      userId = existing.id;
      // DO NOT update — would invalidate the caller's session.
    } else {
      if (!ROOT_PASSWORD) {
        throw new Error('ROOT_ADMIN_PASSWORD secret is not configured; cannot create root admin');
      }
      const { data: created, error: createErr } = await supabase.auth.admin.createUser({
        email: ROOT_EMAIL,
        password: ROOT_PASSWORD,
        email_confirm: true,
        user_metadata: { display_name: 'Inkd Admin' },
      });
      if (createErr) throw createErr;
      userId = created.user!.id;
    }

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
