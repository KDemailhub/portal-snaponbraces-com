/**
 * logStateChange — single entrypoint for any module's state transition.
 * Calls the SECURITY DEFINER `log_state_change` RPC which atomically writes:
 *   1. A `communications` row in the patient timeline (so the rationale shows in chat)
 *   2. An `audit_logs` row for compliance
 *   3. A `notifications` row per recipient (team fan-out)
 *
 * UI contract: ALWAYS pair with <ReasonDialog> for any user-initiated transition
 * that meaningfully changes downstream behaviour (pause/cancel/void/reassign).
 */
import { supabase } from '@/integrations/supabase/client';

export type StateChangeEntity =
  | 'aligner_treatment'
  | 'production_job'
  | 'appointment'
  | 'invoice'
  | 'consent'
  | 'inventory_item'
  | 'asset'
  | 'treatment_plan'
  | 'case_request'
  | 'clinical_finding'
  | 'phase';

export interface LogStateChangeInput {
  entity_type: StateChangeEntity;
  entity_id: string;
  patient_id?: string | null;
  action: string;
  reason: string;
  old_value?: string | null;
  new_value?: string | null;
  recipients?: string[];
  link?: string | null;
}

export async function logStateChange(input: LogStateChangeInput): Promise<void> {
  const { error } = await supabase.rpc('log_state_change', {
    _entity_type: input.entity_type,
    _entity_id: input.entity_id,
    _patient_id: input.patient_id ?? null,
    _action: input.action,
    _reason: input.reason,
    _old_value: input.old_value ?? null,
    _new_value: input.new_value ?? null,
    _recipients: (input.recipients ?? []).filter((x): x is string => !!x),
    _link: input.link ?? null,
  } as never);
  if (error) throw error;
}
