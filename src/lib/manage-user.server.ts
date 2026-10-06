import { z } from 'zod';
import { supabaseAdmin } from '@/integrations/supabase/client.server';
import { handleSendTransactionalEmail } from '@/lib/send-transactional-email.server';
import { checkRateLimit, RateLimitError } from '@/lib/rate-limit.server';
import { notificationLink } from '@/lib/notification-links';

export const INTERNAL_ROLES = ['admin', 'coordinator', 'designer', 'production', 'dispatch', 'accounts', 'sales', 'customer_agent'];
const VALID_ROLES = ['admin', 'user', 'lab', 'clinic', 'doctor', 'customer_agent', 'coordinator', 'accounts', 'sales', 'production', 'dispatch', 'designer'];

const BodySchema = z.object({
  action: z.enum(['update_user', 'change_password', 'delete_user', 'change_role', 'restore_user', 'purge_user', 'add_role', 'remove_role', 'get_roles']),
  user_id: z.string().uuid().optional(),
  archive_id: z.string().uuid().optional(),
  display_name: z.string().optional(),
  new_password: z.string().min(6).optional(),
  new_role: z.string().optional(),
  country: z.string().nullable().optional(),
  timezone: z.string().nullable().optional(),
});

export type ManageUserInput = z.infer<typeof BodySchema>;

export function validateManageUser(data: unknown): ManageUserInput {
  const parsed = BodySchema.safeParse(data);
  if (!parsed.success) {
    throw new Error(JSON.stringify(parsed.error.flatten().fieldErrors));
  }
  if (parsed.data.action !== 'restore_user' && !parsed.data.user_id) {
    throw new Error('user_id required');
  }
  return parsed.data;
}

export async function handleManageUser(data: ManageUserInput, context: { userId: string }) {
  const callerId = context.userId;

  // A person may hold several roles; look for the admin one specifically.
  const { data: callerAdmin } = await supabaseAdmin
    .from('user_roles')
    .select('role')
    .eq('user_id', callerId)
    .eq('role', 'admin')
    .limit(1);

  if (!callerAdmin?.length) {
    throw new Error('Only admins can manage users');
  }

  const rl = await checkRateLimit(supabaseAdmin, callerId, 'manage-user', 30, 60);
  if (!rl.ok) throw new RateLimitError(rl);

  const { action, user_id, archive_id, display_name, new_password, new_role, country, timezone } = data;
  const adminClient = supabaseAdmin;

  switch (action) {
    case 'update_user': {
      if (display_name !== undefined) {
        await adminClient.from('profiles').update({ display_name }).eq('user_id', user_id!);
        await adminClient.auth.admin.updateUserById(user_id!, {
          user_metadata: { display_name },
        });
      }
      if (country !== undefined) {
        await adminClient.from('profiles').update({ country }).eq('user_id', user_id!);
      }
      if (timezone !== undefined && timezone) {
        await adminClient.from('profiles').update({ timezone }).eq('user_id', user_id!);
      }
      return { success: true };
    }

    case 'change_password': {
      if (!new_password) {
        throw new Error('new_password required');
      }
      const { error: pwErr } = await adminClient.auth.admin.updateUserById(user_id!, {
        password: new_password,
      });
      if (pwErr) throw new Error(pwErr.message);
      return { success: true };
    }

    case 'get_roles': {
      const [{ data: roles }, { data: mem }] = await Promise.all([
        adminClient.from('user_roles').select('role').eq('user_id', user_id!).limit(20),
        adminClient.from('entity_users').select('org_id, organisations!inner(kind, archived_at)')
          .eq('user_id', user_id!).is('removed_at', null).limit(50),
      ]);
      const clientOrg = (mem ?? []).some((m: any) => {
        const o = Array.isArray(m.organisations) ? m.organisations[0] : m.organisations;
        return o && !o.archived_at && ['clinic', 'lab'].includes(o.kind);
      });
      return { success: true, roles: (roles ?? []).map((r) => r.role as string), client_member: clientOrg };
    }

    case 'add_role': {
      if (!new_role || !VALID_ROLES.includes(new_role)) throw new Error('Invalid role');
      const { error } = await adminClient.from('user_roles').insert({ user_id: user_id!, role: new_role as never });
      if (error && !/duplicate/i.test(error.message)) throw new Error(error.message);
      await notifyRoleChange(adminClient, user_id!, `Role added: ${new_role}.`);
      return { success: true };
    }

    case 'remove_role': {
      if (!new_role) throw new Error('Invalid role');
      if (user_id === callerId && new_role === 'admin') throw new Error('You cannot remove your own admin role');
      const { data: current } = await adminClient.from('user_roles').select('role').eq('user_id', user_id!).limit(20);
      if ((current ?? []).length <= 1) throw new Error('A person must keep at least one role. Add the new role first, then remove this one.');
      const { error } = await adminClient.from('user_roles').delete().eq('user_id', user_id!).eq('role', new_role as never);
      if (error) throw new Error(error.message);
      await notifyRoleChange(adminClient, user_id!, `Role removed: ${new_role}.`);
      return { success: true };
    }

    case 'change_role': {
      // Replace the whole set with exactly one role. Insert first so a refusal
      // (e.g. internal role on a client member) leaves the old roles intact.
      if (!new_role || !VALID_ROLES.includes(new_role)) {
        throw new Error('Invalid role');
      }
      const { error: insErr } = await adminClient.from('user_roles').insert({ user_id: user_id!, role: new_role as never });
      if (insErr && !/duplicate/i.test(insErr.message)) throw new Error(insErr.message);
      const { error: roleErr } = await adminClient
        .from('user_roles')
        .delete()
        .eq('user_id', user_id!)
        .neq('role', new_role as never);
      if (roleErr) throw new Error(roleErr.message);

      try {
        const { data: target } = await adminClient.from('profiles').select('display_name, email').eq('user_id', user_id!).maybeSingle();
        await adminClient.from('notifications').insert({
          user_id: user_id!,
          title: 'Your role was updated',
          body: `Your role has been changed to ${new_role}.`,
          link: '/',
          is_read: false,
        });
        if (target?.email) {
          await handleSendTransactionalEmail({
            templateName: 'welcome-user',
            recipientEmail: target.email,
            idempotencyKey: `role-${user_id}-${new_role}-${Date.now()}`,
            templateData: { display_name: target.display_name || target.email, email: target.email },
          });
        }
        const { data: admins } = await adminClient.from('user_roles').select('user_id').eq('role', 'admin');
        for (const a of (admins || [])) {
          if (a.user_id === user_id) continue;
          await adminClient.from('notifications').insert({
            user_id: a.user_id,
            title: 'User role changed',
            body: `${target?.display_name || target?.email || user_id} is now ${new_role}.`,
            link: notificationLink('team'),
            is_read: false,
          });
        }
      } catch (_e) { /* best-effort */ }

      return { success: true, role: new_role };
    }

    case 'delete_user': {
      if (user_id === callerId) {
        throw new Error('Cannot delete yourself');
      }
      const [{ data: profile }, { data: roles }, { data: assignments }, { data: authUser }, { data: caller }] = await Promise.all([
        adminClient.from('profiles').select('*').eq('user_id', user_id!).maybeSingle(),
        adminClient.from('user_roles').select('*').eq('user_id', user_id!).limit(20),
        adminClient.from('user_assignments').select('*').eq('user_id', user_id!).limit(1000),
        adminClient.auth.admin.getUserById(user_id!),
        adminClient.from('profiles').select('display_name').eq('user_id', callerId).maybeSingle(),
      ]);
      // A person may hold several roles; keep all of them in the archive.
      const role = (roles ?? [])[0] ?? null;
      await adminClient.from('user_archives').insert({
        user_id: user_id!,
        email: authUser?.user?.email ?? null,
        display_name: profile?.display_name ?? null,
        role: role?.role ?? null,
        snapshot: { profile, role, roles: roles ?? [], assignments, user_metadata: authUser?.user?.user_metadata ?? {} },
        archived_by: callerId,
        archived_by_name: caller?.display_name ?? null,
      });
      await adminClient.from('user_assignments').delete().eq('user_id', user_id!);
      await adminClient.from('user_roles').delete().eq('user_id', user_id!);
      await adminClient.from('profiles').delete().eq('user_id', user_id!);
      const { error: banErr } = await adminClient.auth.admin.updateUserById(user_id!, {
        ban_duration: `${100 * 365 * 24}h`,
      } as never);
      if (banErr) throw new Error(banErr.message);
      return { success: true };
    }

    case 'restore_user': {
      if (!archive_id) throw new Error('archive_id required');
      const { data: arch, error: archErr } = await adminClient
        .from('user_archives').select('*').eq('id', archive_id).is('restored_at', null).maybeSingle();
      if (archErr || !arch) throw new Error('Archive not found');
      const snap = (arch.snapshot || {}) as Record<string, any>;
      const uid = arch.user_id;
      await adminClient.auth.admin.updateUserById(uid, { ban_duration: 'none' } as never);
      if (snap.profile) {
        await adminClient.from('profiles').upsert({ ...snap.profile });
      } else {
        await adminClient.from('profiles').upsert({ user_id: uid, display_name: arch.display_name });
      }
      if (Array.isArray(snap.roles) && snap.roles.length) {
        await adminClient.from('user_roles').upsert(snap.roles);
      } else if (snap.role) {
        await adminClient.from('user_roles').upsert({ ...snap.role });
      } else if (arch.role) {
        await adminClient.from('user_roles').insert({ user_id: uid, role: arch.role });
      }
      if (Array.isArray(snap.assignments) && snap.assignments.length) {
        await adminClient.from('user_assignments').upsert(snap.assignments);
      }
      await adminClient.from('user_archives').update({
        restored_at: new Date().toISOString(),
        restored_by: callerId,
      }).eq('id', archive_id);
      return { success: true, user_id: uid };
    }

    case 'purge_user': {
      if (!archive_id) throw new Error('archive_id required');
      const { data: arch } = await adminClient
        .from('user_archives').select('user_id').eq('id', archive_id).maybeSingle();
      if (arch?.user_id) {
        await adminClient.auth.admin.deleteUser(arch.user_id);
      }
      await adminClient.from('user_archives').delete().eq('id', archive_id);
      return { success: true };
    }

    default:
      throw new Error('Unknown action');
  }
}

async function notifyRoleChange(adminClient: typeof supabaseAdmin, userId: string, body: string) {
  try {
    await adminClient.from('notifications').insert({
      user_id: userId, title: 'Your roles were updated', body, link: '/', is_read: false,
    });
  } catch { /* best-effort */ }
}
