import { supabase } from '@/integrations/supabase/client';

export interface PracticeRow { procedures: number; fees_total: number }
export interface DoctorRow extends PracticeRow { doctor: string; billed: number; unbilled: number; commission_earned: number }
export interface ServiceRow extends PracticeRow { service: string; code: string | null }
export interface TrendRow extends PracticeRow { month: string }
export interface PracticeAnalytics {
  scope: 'organisation' | 'own';
  org_id: string;
  org_name: string | null;
  currency: string | null;
  range_days: number;
  totals: { procedures: number; fees_total: number; billed: number; unbilled: number; commission_earned: number };
  by_doctor: DoctorRow[];
  by_service: ServiceRow[];
  trend: TrendRow[];
}

/** Scope (whole clinic vs own performance) is decided by the database, never here. */
export async function loadPracticeAnalytics(orgId: string, rangeDays: number): Promise<PracticeAnalytics> {
  const { data, error } = await (supabase as any).rpc('practice_analytics', { _org: orgId, _range_days: rangeDays });
  if (error) throw error;
  return data as PracticeAnalytics;
}

export async function listMyOrganisations(isAdmin: boolean): Promise<{ id: string; name: string }[]> {
  if (isAdmin) {
    const { data, error } = await supabase.from('organisations').select('id, name, is_internal').is('archived_at', null).order('name').limit(1000);
    if (error) throw error;
    return (data || []).filter((o: any) => !o.is_internal).map((o: any) => ({ id: o.id, name: o.name }));
  }
  const { data, error } = await (supabase as any).rpc('my_org_roles');
  if (error) throw error;
  return ((data || []) as { org_id: string; org_name: string }[]).map((r) => ({ id: r.org_id, name: r.org_name }));
}
