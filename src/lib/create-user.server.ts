import { z } from 'zod';
import { supabaseAdmin } from '@/integrations/supabase/client.server';
import { handleSendTransactionalEmail } from '@/lib/send-transactional-email.server';
import { checkRateLimit, RateLimitError } from '@/lib/rate-limit.server';
import { notificationLink } from '@/lib/notification-links';

const VALID_ROLES = ['admin', 'user', 'lab', 'clinic', 'doctor', 'customer_agent', 'coordinator', 'accounts', 'sales', 'production', 'dispatch', 'designer', 'receptionist', 'patient'] as const;

const BodySchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
  display_name: z.string().optional(),
  // An unrecognised role must be refused outright. Silently coercing it to
  // 'user' used to hand out a real (if narrow) grant set to a typo.
  role: z.enum(VALID_ROLES).optional().default('user'),
  assignments: z.array(
    z.object({
      type: z.string(),
      value: z.string(),
      // The record this attachment points at. Name-only attachments are what
      // let people be linked to nothing at all, so carry the id when we have it.
      entity_id: z.string().uuid().nullable().optional(),
      expires_at: z.string().nullable().optional(),
      is_primary: z.boolean().optional(),
    })
  ).optional(),

});

export type CreateUserInput = z.infer<typeof BodySchema>;

export function validateCreateUser(data: unknown): CreateUserInput {
  const parsed = BodySchema.safeParse(data);
  if (!parsed.success) {
    throw new Error(JSON.stringify(parsed.error.flatten().fieldErrors));
  }
  return parsed.data;
}

export async function handleCreateUser(data: CreateUserInput, context: { userId: string }) {
  const callerId = context.userId;

  // Check caller is admin
  const { data: callerRole, error: roleLookupError } = await supabaseAdmin
    .from('user_roles')
    .select('role')
    .eq('user_id', callerId)
    .eq('role', 'admin')
    .limit(1)
    .maybeSingle();

  if (roleLookupError || callerRole?.role !== 'admin') {
    throw new Error('Only admins can create users');
  }

  const rl = await checkRateLimit(supabaseAdmin, callerId, 'create-user', 10, 60);
  if (!rl.ok) throw new RateLimitError(rl);

  const { email, password, display_name, role, assignments } = data;

  // Validated by the schema; no silent fallback.
  const effectiveRole = role;

  const { data: newUser, error: createErr } = await supabaseAdmin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { display_name: display_name || email },
  });

  if (createErr || !newUser.user) {
    throw new Error(createErr?.message || 'Failed to create user');
  }

  const userId = newUser.user.id;

  // Any failure after the auth user exists must not leave an orphan login:
  // a login with no role row is now denied everything by has_permission, so it
  // would be an invisible half-provisioned account. Roll the auth user back.
  try {
    const { error: roleErr } = await supabaseAdmin
      .from('user_roles')
      .insert({ user_id: userId, role: effectiveRole });
    if (roleErr) throw new Error(`role assignment failed: ${roleErr.message}`);

    const { error: profileErr } = await supabaseAdmin.from('profiles').upsert({
      user_id: userId,
      display_name: display_name || email,
      email: email,
    }, { onConflict: 'user_id' });
    if (profileErr) throw new Error(`profile creation failed: ${profileErr.message}`);

    if (assignments && assignments.length > 0) {
      const rows = assignments.map((a) => ({
        user_id: userId,
        assignment_type: a.type,
        assignment_value: a.value,
        assignment_entity_id: a.entity_id ?? null,
        assigned_by: callerId,
        expires_at: a.expires_at || null,
        is_primary: a.is_primary || false,
      }));
      const { error: assignErr } = await supabaseAdmin.from('user_assignments').insert(rows);
      if (assignErr) throw new Error(`assignment creation failed: ${assignErr.message}`);
    }

  } catch (err) {
    await supabaseAdmin.auth.admin.deleteUser(userId).catch(() => { /* best effort */ });
    await supabaseAdmin.from('user_roles').delete().eq('user_id', userId);
    await supabaseAdmin.from('user_assignments').delete().eq('user_id', userId);
    throw err instanceof Error ? err : new Error('Failed to create user');
  }

  try {
    await handleSendTransactionalEmail({
      templateName: 'welcome-user',
      recipientEmail: email,
      idempotencyKey: `welcome-${userId}`,
      templateData: { display_name: display_name || email, email },
    });
    await supabaseAdmin.from('notifications').insert({
      user_id: userId,
      title: 'Welcome to Snapon Braces Portal',
      body: `Your account was created with role: ${effectiveRole}. Sign in to get started.`,
      link: '/',
      is_read: false,
    });
    const { data: admins } = await supabaseAdmin.from('user_roles').select('user_id').eq('role', 'admin');
    for (const a of (admins || [])) {
      if (a.user_id === userId) continue;
      await supabaseAdmin.from('notifications').insert({
        user_id: a.user_id,
        title: 'New user created',
        body: `${display_name || email} was added as ${effectiveRole}.`,
        link: notificationLink('team'),
        is_read: false,
      });
    }
  } catch (_e) { /* notifications are best-effort */ }

  // Same rule as the guided flow, applied here as a WARNING rather than a
  // refusal: this is the direct/repair path, so the account is created, but the
  // caller is told plainly that the person will not be able to see anything.
  let zeroAccess = false;
  let visibleProjects: number | null = null;
  try {
    const { data: n } = await supabaseAdmin.rpc('svc_visible_project_count' as never, { _user: userId } as never);
    visibleProjects = typeof n === 'number' ? n : null;
    zeroAccess = visibleProjects === 0;
  } catch { /* the warning is best-effort; never fail a completed creation */ }

  return {
    success: true,
    user_id: userId,
    role: effectiveRole,
    visible_projects: visibleProjects,
    zero_access: zeroAccess,
    warning: zeroAccess
      ? `${email} was created, but this attachment grants access to 0 projects — they will sign in and see nothing until a project exists under the record they are linked to.`
      : null,
  };

}
