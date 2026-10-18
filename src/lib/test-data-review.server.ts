import type { SupabaseClient } from '@supabase/supabase-js';

export type TestDataCandidate = { table: string; id: string; state: string; reason: string };
const J1_PROJECT = 'd4036ccf-29f9-401a-9649-a7c52ea5498f';
const J1_REQUEST = 'eebf7889-0b43-4f9f-8d5a-cced8ebcab2b';

// Discovery only: never deletion authority. No clinical content or tokens returned.
export async function readTestDataCandidates(client: SupabaseClient, userId: string) {
  const { data: admin, error: roleError } = await client.rpc('has_role', { _user_id: userId, _role: 'admin' });
  if (roleError || admin !== true) throw new Error('Administrator access required');
  const queries = [
    ['patients', client.from('patients').select('id,archived_at').limit(101).or(`id.eq.${J1_PROJECT},patient_id_label.eq.DEMO-E2E-001,patient_name.ilike.ZZ E2E%,patient_name.ilike.ZZ TEST%,patient_name.ilike.DEMO%`)],
    ['case_requests', client.from('case_requests').select('id,status,is_deleted').or(`id.eq.${J1_REQUEST},display_id.ilike.DEMO%,request_name.ilike.ZZ E2E%,request_name.ilike.ZZ TEST%`)],
    ['invoices', client.from('invoices').select('id,status,is_deleted').or('invoice_number.eq.INV-2026-0036,invoice_number.ilike.TEST-%,invoice_number.ilike.DEMO-%')],
    ['production_jobs', client.from('production_jobs').select('id,status,is_deleted').or(`patient_id.eq.${J1_PROJECT},display_id.ilike.DEMO%,display_id.ilike.TEST-%`)],
    ['appointments', client.from('appointments').select('id,status,is_deleted').eq('patient_id', J1_PROJECT)],
    ['settings_entities', client.from('settings_entities').select('id,is_deleted').or('entity_code.ilike.DEMO%,entity_name.ilike.ZZ TEST%,entity_name.ilike.ZZ E2E%,entity_name.ilike.[DEMO]%')],
    ['organisations', client.from('organisations').select('id,archived_at').or('slug.eq.demo-dental-group,name.ilike.ZZ TEST%,name.ilike.ZZ E2E%')],
  ] as const;
  const rows: TestDataCandidate[] = [];
  const cappedTables: string[] = [];
  async function collect(table: string, query: typeof queries[number][1], reason: string) {
    const { data, error } = await query.order('id').limit(101);
    if (error) throw new Error(`Test-record check failed for ${table}`);
    if ((data?.length ?? 0) > 100) cappedTables.push(table);
    for (const row of (data ?? []).slice(0, 100)) {
      const archived = 'archived_at' in row && Boolean(row.archived_at);
      const deleted = 'is_deleted' in row && row.is_deleted === true;
      const status = 'status' in row && typeof row.status === 'string' ? row.status : 'active';
      rows.push({ table, id: row.id, state: archived ? 'archived' : deleted ? 'soft-deleted' : status, reason });
    }
  }
  await Promise.all(queries.map(([table, query]) => collect(table, query, 'Known fixture ID or test marker')));
  const projectIds = [...new Set([J1_PROJECT, ...rows.filter(r => r.table === 'patients').map(r => r.id)])];
  await collect('phases', client.from('phases').select('id,is_deleted').limit(101).in('patient_id', projectIds), 'Child of test-project candidate');
  const phaseIds = rows.filter(r => r.table === 'phases').map(r => r.id);
  if (phaseIds.length > 0) await collect('treatment_plans', client.from('treatment_plans').select('id,status,is_deleted').limit(101).in('phase_id', phaseIds), 'Child of test-phase candidate');
  rows.sort((a, b) => a.table.localeCompare(b.table) || a.id.localeCompare(b.id));
  return { checkedAt: new Date().toISOString(), rows, cappedTables, scope: 'Known J1 project and DEMO/TEST/ZZ markers in projects, requests, bills, jobs, J1 appointments, entities, organisations, phases and plans' };
}