/**
 * Resolves a relational chip target to a real, reachable route.
 *
 * Five entity types have no page of their own — findings, remarks, work orders,
 * plan options and production jobs live *inside* a parent record. Their chips
 * used to point at static URLs built from their own id, which either 404'd or
 * landed on a page that ignored them. Each one now resolves its parent id from
 * the database and deep-links to the parent with a focus query param.
 *
 * Every helper falls back to the static route so a failed lookup degrades to the
 * old behaviour instead of a dead click.
 */
import { supabase } from '@/integrations/supabase/client';
import type { EntityType } from '@/hooks/useRelationalNav';
import { ENTITY_ROUTES } from '@/components/RelationalChip';

/** Query param used by the parent page to scroll to / highlight the child row. */
export const FOCUS_PARAM: Partial<Record<EntityType, string>> = {
  finding: 'finding',
  remark: 'remark',
  treatment_option: 'option',
  workorder: 'workorder',
  production_job: 'job',
};

async function parentPatient(table: 'clinical_findings' | 'treatment_plan_options', id: string) {
  const { data } = await supabase.from(table).select('patient_id').eq('id', id).maybeSingle();
  return (data as { patient_id: string | null } | null)?.patient_id ?? null;
}

export async function resolveEntityHref(type: EntityType, id: string): Promise<string | null> {
  const fallback = ENTITY_ROUTES[type]?.(id) ?? null;
  try {
    switch (type) {
      case 'finding': {
        const patientId = await parentPatient('clinical_findings', id);
        return patientId ? `/clinical-notes/${patientId}?finding=${id}` : fallback;
      }
      case 'treatment_option': {
        const patientId = await parentPatient('treatment_plan_options', id);
        return patientId ? `/patient/${patientId}?tab=clinical&option=${id}` : fallback;
      }
      case 'remark': {
        const { data } = await supabase.from('plan_remarks').select('plan_id').eq('id', id).maybeSingle();
        const planId = (data as { plan_id: string | null } | null)?.plan_id;
        return planId ? `/plan/${planId}?remark=${id}` : fallback;
      }
      case 'production_job': {
        const { data } = await supabase.from('production_jobs').select('id').eq('id', id).maybeSingle();
        return data ? `/production/job/${id}` : fallback;
      }
      case 'workorder': {
        const { data } = await supabase.from('case_requests').select('id').eq('id', id).maybeSingle();
        return data ? `/work-order/${id}` : fallback;
      }
      default:
        return fallback;
    }
  } catch {
    return fallback;
  }
}
