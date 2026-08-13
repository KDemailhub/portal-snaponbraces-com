/**
 * Atomic member provisioning (step 6).
 *
 * Order is invite-first, commit-last:
 *   a. provision_invite  — creates/resolves the invite row (own transaction).
 *      This is the idempotency key: one live invite per email per org, so
 *      calling twice can never produce two people. It also runs the
 *      zero-access pre-check, BEFORE any login exists, so a refusal never
 *      leaves an orphan auth user behind.
 *   b. auth user — created or looked up by email. A failure here leaves the
 *      invite `pending` and nothing else written: safely retryable.
 *   c. provision_commit — ONE transaction: profile + global role +
 *      user_assignment + entity_users membership + invite -> completed, with a
 *      final effective-access assertion. Zero access raises, which rolls back
 *      every write in that transaction.
 */
import { z } from 'zod';
import type { SupabaseClient } from '@supabase/supabase-js';

const ProvisionSchema = z.object({
  org_id: z.string().uuid(),
  email: z.string().email(),
  display_name: z.string().optional(),
  global_role: z.string().default('user'),
  org_role: z.enum(['owner', 'admin', 'member', 'viewer']).default('member'),
  assignment_type: z.string().nullable().optional(),
  assignment_value: z.string().nullable().optional(),
  assignment_entity_id: z.string().uuid().nullable().optional(),
  password: z.string().min(8).optional(),
});
export type ProvisionInput = z.infer<typeof ProvisionSchema>;

const FinishSchema = z.object({ invite_id: z.string().uuid() });
export type FinishInput = z.infer<typeof FinishSchema>;

export function validateProvision(d: unknown): ProvisionInput {
  const parsed = ProvisionSchema.safeParse(d);
  if (!parsed.success) throw new Error(JSON.stringify(parsed.error.flatten().fieldErrors));
  return parsed.data;
}
export function validateFinish(d: unknown): FinishInput {
  const parsed = FinishSchema.safeParse(d);
  if (!parsed.success) throw new Error(JSON.stringify(parsed.error.flatten().fieldErrors));
  return parsed.data;
}

type Invite = {
  id: string; org_id: string; email: string; display_name: string | null;
  status: string; auth_user_id: string | null; org_role: string; global_role: string;
};

function randomPassword() {
  return `Aa1!${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
}

/** Find an existing login by email, or create one. Never creates a duplicate. */
async function resolveAuthUser(email: string, displayName: string | null, password?: string) {
  const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
  const target = email.toLowerCase();

  for (let page = 1; page <= 10; page++) {
    const { data, error } = await supabaseAdmin.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw new Error(`Could not look up existing logins: ${error.message}`);
    const hit = data.users.find((u) => (u.email || '').toLowerCase() === target);
    if (hit) return { id: hit.id, created: false };
    if (data.users.length < 200) break;
  }

  const { data: created, error: createErr } = await supabaseAdmin.auth.admin.createUser({
    email,
    password: password || randomPassword(),
    email_confirm: true,
    user_metadata: { display_name: displayName || email },
  });
  if (createErr || !created?.user) {
    throw new Error(createErr?.message || 'Failed to create the login');
  }
  return { id: created.user.id, created: true };
}

async function completeInvite(db: SupabaseClient<any>, invite: Invite, password?: string) {
  let authUserId: string;
  try {
    const resolved = await resolveAuthUser(invite.email, invite.display_name, password);
    authUserId = resolved.id;
  } catch (e: any) {
    // Invite stays `pending`; nothing else written. The reconciler will show it.
    await db.rpc('provision_record_error', { _invite: invite.id, _error: e?.message ?? String(e) });
    throw e;
  }

  await db.rpc('provision_attach_auth_user', { _invite: invite.id, _auth_user: authUserId });

  const { data, error } = await db.rpc('provision_commit', { _invite: invite.id, _auth_user: authUserId });
  if (error) {
    await db.rpc('provision_record_error', { _invite: invite.id, _error: error.message });
    throw new Error(error.message);
  }
  return { ...(data as Record<string, unknown>), invite_id: invite.id, email: invite.email };
}

export async function handleProvisionOrgMember(
  data: ProvisionInput,
  context: { supabase: SupabaseClient<any>; userId: string },
) {
  const db = context.supabase;

  // (a) invite — idempotency key + zero-access pre-check
  const { data: inviteRow, error: inviteErr } = await db.rpc('provision_invite', {
    _org: data.org_id,
    _email: data.email,
    _display_name: data.display_name ?? null,
    _global_role: data.global_role,
    _org_role: data.org_role,
    _assignment_type: data.assignment_type ?? null,
    _assignment_value: data.assignment_value ?? null,
    _assignment_entity_id: data.assignment_entity_id ?? null,
  });
  if (inviteErr) throw new Error(inviteErr.message);

  const invite = inviteRow as unknown as Invite;

  if (invite.status === 'completed') {
    return { ok: true, idempotent: true, invite_id: invite.id, user_id: invite.auth_user_id, email: invite.email };
  }
  if (invite.status === 'awaiting_approval') {
    return {
      ok: false,
      awaiting_approval: true,
      invite_id: invite.id,
      message: 'This invitation grants elevated rights and is waiting for platform-admin approval.',
    };
  }

  // (b) + (c)
  return { ok: true, idempotent: false, ...(await completeInvite(db, invite, data.password)) };
}

/** Reconciler action: finish a stalled invite. */
export async function handleFinishProvisioning(
  data: FinishInput,
  context: { supabase: SupabaseClient<any>; userId: string },
) {
  const db = context.supabase;
  const { data: rows, error } = await db
    .from('member_invites')
    .select('id, org_id, email, display_name, status, auth_user_id, org_role, global_role')
    .eq('id', data.invite_id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!rows) throw new Error('Invite not found');
  const invite = rows as unknown as Invite;
  if (invite.status === 'completed') {
    return { ok: true, idempotent: true, invite_id: invite.id, user_id: invite.auth_user_id };
  }
  return { ok: true, idempotent: false, ...(await completeInvite(db, invite)) };
}