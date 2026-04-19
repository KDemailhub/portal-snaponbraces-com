/**
 * Agent Service (Bimodal Agentic — M1)
 * Wraps creation/completion of agent_runs and ties them to audit_logs.
 * Every autonomous (non-user-initiated) action should flow through here
 * so we maintain a single traceable timeline.
 */
import { supabase } from '@/integrations/supabase/client';

export type AgentIntent =
  | 'conflict_check'
  | 'kb_ingest'
  | 'kb_query'
  | 'pulse_monitor'
  | 'auto_invoice_draft'
  | 'view_projection'
  | 'next_best_action';

export async function startAgentRun(params: {
  intent: AgentIntent;
  role_context?: string;
  input_ref?: Record<string, unknown>;
}): Promise<string | null> {
  try {
    const { data: auth } = await supabase.auth.getUser();
    const { data, error } = await supabase
      .from('agent_runs')
      .insert({
        intent: params.intent,
        role_context: params.role_context ?? null,
        input_ref: (params.input_ref ?? {}) as never,
        status: 'pending',
        created_by: auth.user?.id ?? null,
      })
      .select('id')
      .single();
    if (error) throw error;
    return data?.id ?? null;
  } catch (e) {
    console.warn('[agent] startAgentRun failed', e);
    return null;
  }
}

export async function completeAgentRun(
  runId: string | null,
  params: { status: 'success' | 'failed' | 'no_op'; output_ref?: Record<string, unknown>; error?: string }
): Promise<void> {
  if (!runId) return;
  try {
    await supabase
      .from('agent_runs')
      .update({
        status: params.status,
        output_ref: (params.output_ref ?? {}) as never,
        error: params.error ?? null,
        completed_at: new Date().toISOString(),
      })
      .eq('id', runId);
  } catch (e) {
    console.warn('[agent] completeAgentRun failed', e);
  }
}
