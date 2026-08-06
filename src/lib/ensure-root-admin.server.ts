import { supabaseAdmin } from '@/integrations/supabase/client.server';

export async function handleEnsureRootAdmin(_data: unknown, _context: { userId: string }) {
  const ROOT_EMAIL = (process.env['ROOT_ADMIN_EMAIL'] ?? 'inkd@kdx.8shield.net').trim().toLowerCase();
  const ROOT_PASSWORD = process.env['ROOT_ADMIN_PASSWORD'] ?? '';

  const supabase = supabaseAdmin;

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

  return { ok: true, user_id: userId, email: ROOT_EMAIL };
}
