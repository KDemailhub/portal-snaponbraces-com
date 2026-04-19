/**
 * Production Service (Bimodal Agentic — M1)
 * Wrapper scaffold for production_jobs writes. Currently exposes
 * a read helper used by the (future) Command Center capacity heatmap.
 */
import { supabase } from '@/integrations/supabase/client';

export async function getActiveJobsByAssignee() {
  const { data } = await supabase
    .from('production_jobs')
    .select('id, assigned_designer, assigned_technician, status, priority, expected_ship_date')
    .eq('is_deleted', false)
    .neq('status', 'completed')
    .neq('status', 'cancelled');
  return data ?? [];
}
