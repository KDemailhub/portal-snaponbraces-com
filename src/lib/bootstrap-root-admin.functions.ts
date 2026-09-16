import { createServerFn } from '@tanstack/react-start';

/**
 * First-run bootstrap: creates the root admin account when the project has
 * NO admin at all (e.g. a freshly remixed backend). Self-gating — as soon as
 * one admin row exists this becomes a no-op, so it is safe to leave callable
 * without a session (there is no session to have on a brand-new project).
 */
export const bootstrapRootAdmin = createServerFn({ method: 'POST' }).handler(async () => {
  const { supabaseAdmin } = await import('@/integrations/supabase/client.server');

  const { count, error: countErr } = await supabaseAdmin
    .from('user_roles')
    .select('user_id', { count: 'exact', head: true })
    .eq('role', 'admin');
  if (countErr) return { created: false, reason: 'check_failed' as const };
  if ((count ?? 0) > 0) return { created: false, reason: 'admin_exists' as const };

  const email = (process.env['ROOT_ADMIN_EMAIL'] ?? 'inkd@kdx.8shield.net').trim().toLowerCase();
  const password = process.env['ROOT_ADMIN_PASSWORD'] ?? '';
  if (!password) return { created: false, reason: 'no_password_configured' as const };

  const { data: list } = await supabaseAdmin.auth.admin.listUsers({ page: 1, perPage: 1000 });
  let userId = list?.users.find((u) => u.email?.toLowerCase() === email)?.id ?? null;

  if (!userId) {
    const { data: created, error: createErr } = await supabaseAdmin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { display_name: 'Inkd Admin' },
    });
    if (createErr || !created?.user) return { created: false, reason: 'create_failed' as const };
    userId = created.user.id;
  }

  const { error: roleErr } = await supabaseAdmin
    .from('user_roles')
    .upsert({ user_id: userId, role: 'admin' }, { onConflict: 'user_id,role' });
  if (roleErr) return { created: false, reason: 'role_failed' as const };

  return { created: true, reason: 'bootstrapped' as const };
});
