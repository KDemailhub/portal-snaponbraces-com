/**
 * impersonate-start — server-verified impersonation gate.
 *
 * Confirms the caller has the admin role server-side, validates the target
 * user exists, writes an audit_logs row, and returns the target user's
 * canonical role so the client cannot self-promote by passing a role string.
 *
 * Without this, useImpersonation was pure client state and any code path
 * that set `impersonatedRole = 'admin'` made usePermissions return [*].
 */
// deno-lint-ignore-file no-explicit-any
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';
import { z } from 'https://esm.sh/zod@3.23.8';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const ANON = Deno.env.get('SUPABASE_ANON_KEY')!;

const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), { status: s, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

const BodySchema = z.object({
  target_user_id: z.string().uuid(),
});

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  try {
    const auth = req.headers.get('Authorization') || '';
    if (!auth.startsWith('Bearer ')) return json({ error: 'Unauthorized' }, 401);
    const userClient = createClient(SUPABASE_URL, ANON, { global: { headers: { Authorization: auth } } });
    const { data: u } = await userClient.auth.getUser();
    if (!u?.user) return json({ error: 'Unauthorized' }, 401);

    const raw = await req.json().catch(() => ({}));
    const parsed = BodySchema.safeParse(raw);
    if (!parsed.success) return json({ error: 'Bad request', detail: parsed.error.flatten().fieldErrors }, 400);
    const { target_user_id } = parsed.data;

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);

    // Caller must be admin — verified server-side, never trusted from client.
    const { data: callerRoles } = await admin.from('user_roles').select('role').eq('user_id', u.user.id);
    const isAdmin = (callerRoles || []).some((r: any) => r.role === 'admin');
    if (!isAdmin) return json({ error: 'Forbidden — admin only' }, 403);

    // Resolve the target user's canonical role + display name.
    const [{ data: targetRoleRow }, { data: targetProfile }] = await Promise.all([
      admin.from('user_roles').select('role').eq('user_id', target_user_id).maybeSingle(),
      admin.from('profiles').select('user_id, display_name').eq('user_id', target_user_id).maybeSingle(),
    ]);
    if (!targetProfile) return json({ error: 'Target user not found' }, 404);
    const targetRole = (targetRoleRow?.role as string) || 'user';

    // Audit trail — best-effort, never blocks impersonation start.
    try {
      await admin.from('audit_logs').insert({
        action: 'impersonation_started',
        target_type: 'user',
        target_id: target_user_id,
        target_name: targetProfile.display_name || target_user_id,
        user_id: u.user.id,
        user_name: u.user.email || u.user.id,
        details: `Admin started impersonating ${targetProfile.display_name || target_user_id} (role=${targetRole})`,
      });
    } catch { /* ignore audit failures */ }

    return json({
      ok: true,
      target_user_id,
      target_role: targetRole,
      target_display_name: targetProfile.display_name || 'Unknown',
    });
  } catch (e) {
    return json({ error: (e as Error).message }, 500);
  }
});