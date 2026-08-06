import { z } from 'zod';
import { supabaseAdmin } from '@/integrations/supabase/client.server';

const BodySchema = z.object({
  target_user_id: z.string().uuid(),
});

export type ImpersonateStartInput = z.infer<typeof BodySchema>;

export function validateImpersonateStart(data: unknown): ImpersonateStartInput {
  const parsed = BodySchema.safeParse(data);
  if (!parsed.success) throw new Error(JSON.stringify(parsed.error.flatten().fieldErrors));
  return parsed.data;
}

export async function handleImpersonateStart(data: ImpersonateStartInput, context: { userId: string; claims: any }) {
  const admin = supabaseAdmin;
  const { target_user_id } = data;

  const { data: callerRoles } = await admin.from('user_roles').select('role').eq('user_id', context.userId);
  const isAdmin = (callerRoles || []).some((r: any) => r.role === 'admin');
  if (!isAdmin) throw new Error('Forbidden — admin only');

  const [{ data: targetRoleRow }, { data: targetProfile }] = await Promise.all([
    admin.from('user_roles').select('role').eq('user_id', target_user_id).maybeSingle(),
    admin.from('profiles').select('user_id, display_name').eq('user_id', target_user_id).maybeSingle(),
  ]);
  if (!targetProfile) throw new Error('Target user not found');
  const targetRole = (targetRoleRow?.role as string) || 'user';

  try {
    await admin.from('audit_logs').insert({
      action: 'impersonation_started',
      target_type: 'user',
      target_id: target_user_id,
      target_name: targetProfile.display_name || target_user_id,
      user_id: context.userId,
      user_name: context.claims?.email || context.userId,
      details: `Admin started impersonating ${targetProfile.display_name || target_user_id} (role=${targetRole})`,
    });
  } catch { /* ignore audit failures */ }

  return {
    ok: true,
    target_user_id,
    target_role: targetRole,
    target_display_name: targetProfile.display_name || 'Unknown',
  };
}
