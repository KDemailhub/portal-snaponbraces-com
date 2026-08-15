/**
 * Client entry points for view-as. Every rule (admin only, never another
 * platform admin, never yourself, one open session per admin, read-only unless
 * writes were opted into at start) is enforced in the database functions —
 * these wrappers only carry the call.
 */
import { supabase } from '@/integrations/supabase/client';

export type StartResult = {
  ok: boolean;
  session_id: string;
  target_user_id: string;
  target_role: string;
  target_display_name: string;
  writes_enabled: boolean;
};

export async function startViewAs(targetUserId: string, allowWrites = false): Promise<StartResult> {
  const { data, error } = await supabase.rpc('impersonation_start', {
    _target_user_id: targetUserId,
    _allow_writes: allowWrites,
  } as never);
  if (error) throw new Error(error.message);
  return data as unknown as StartResult;
}

export async function endViewAs(sessionId: string | null, reason = 'exited'): Promise<void> {
  const { error } = await supabase.rpc('impersonation_end', {
    _session_id: sessionId,
    _reason: reason,
  } as never);
  if (error) throw new Error(error.message);
}

/** Records an action performed while viewing as someone; both identities land on the row. */
export async function logViewAsAction(input: {
  sessionId: string;
  action: string;
  targetType: string;
  targetId: string;
  targetName?: string | null;
  details?: string | null;
  isWrite?: boolean;
}): Promise<void> {
  const { error } = await supabase.rpc('log_impersonated_action', {
    _session_id: input.sessionId,
    _action: input.action,
    _target_type: input.targetType,
    _target_id: input.targetId,
    _target_name: input.targetName ?? null,
    _details: input.details ?? null,
    _is_write: input.isWrite ?? false,
  } as never);
  if (error) throw new Error(error.message);
}
