import { z } from 'zod';
import { supabaseAdmin } from '@/integrations/supabase/client.server';
import { handleSendTransactionalEmail } from '@/lib/send-transactional-email.server';
import { checkRateLimit, RateLimitError } from '@/lib/rate-limit.server';

const VALID_ROLES = ['admin', 'user', 'lab', 'clinic', 'doctor', 'customer_agent', 'coordinator', 'accounts', 'sales', 'production', 'dispatch', 'designer', 'receptionist', 'patient'];

const BodySchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
  display_name: z.string().optional(),
  password_hint: z.string().nullable().optional(),
  role: z.string().optional().default('user'),
  assignments: z.array(
    z.object({
      type: z.string(),
      value: z.string(),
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
  const { data: callerRole } = await supabaseAdmin
    .from('user_roles')
    .select('role')
    .eq('user_id', callerId)
    .single();

  if (!callerRole || callerRole.role !== 'admin') {
    throw new Error('Only admins can create users');
  }

  const rl = await checkRateLimit(supabaseAdmin, callerId, 'create-user', 10, 60);
  if (!rl.ok) throw new RateLimitError(rl);

  const { email, password, display_name, password_hint, role, assignments } = data;

  const effectiveRole = VALID_ROLES.includes(role!) ? role! : 'user';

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

  await supabaseAdmin.from('user_roles').insert({ user_id: userId, role: effectiveRole });

  await supabaseAdmin.from('profiles').upsert({
    user_id: userId,
    display_name: display_name || email,
    email: email,
    password_hint: password_hint || null,
  }, { onConflict: 'user_id' });

  if (assignments && assignments.length > 0) {
    const rows = assignments.map((a) => ({
      user_id: userId,
      assignment_type: a.type,
      assignment_value: a.value,
      assigned_by: callerId,
      expires_at: a.expires_at || null,
      is_primary: a.is_primary || false,
    }));
    await supabaseAdmin.from('user_assignments').insert(rows);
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
        link: '/admin/team',
        is_read: false,
      });
    }
  } catch (_e) { /* notifications are best-effort */ }

  return { success: true, user_id: userId, role: effectiveRole };
}
