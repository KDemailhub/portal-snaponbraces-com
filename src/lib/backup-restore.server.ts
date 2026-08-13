import { supabaseAdmin } from '@/integrations/supabase/client.server';

const ALLOWED_TABLES = new Set<string>([
  'patients','case_requests','case_request_items','phases',
  'treatment_plans','treatment_plan_options','plan_sections','plan_remarks',
  'production_jobs','production_stages','production_batches',
  'invoices','receipts','expenses',
  'clinical_findings','clinical_notes','procedure_records',
  'appointments','patient_consents','consent_templates','signed_consents',
  'aligner_treatments','aligner_changes','aligner_lots','aligner_progress_photos',
  'communications','notifications','tasks','quick_captures',
  'inventory_items','inventory_transactions',
  'presets','custom_roles','permissions','role_permissions','user_permission_overrides',
  'settings_entities','tools','tool_assignments','visual_guides','report_presets',
  'kb_documents','kb_chunks','kb_tags',
  'entity_links','journeys','journey_steps',
  'branding_settings','app_settings','app_feature_flags',
  'dental_history','medical_history','patient_notes',
  'availability_blocks','personal_blocks','booking_links','booking_link_settings',
  'device_lots','vendor_orders','shipments','notification_templates','email_templates',
]);

const BLOCKED_FOR_REPLACE = new Set<string>([
  'profiles','user_roles','audit_logs','edit_history','assets',
]);

const BATCH = 500;

export interface BackupRestoreInput {
  table: string;
  rows: unknown[];
  mode?: 'merge' | 'replace' | 'duplicate';
}

export function validateBackupRestore(data: unknown): BackupRestoreInput {
  const body = data as { table?: unknown; rows?: unknown; mode?: unknown } | null;
  if (!body || typeof body.table !== 'string' || !Array.isArray(body.rows)) {
    throw new Error('Bad request — expected { table, rows, mode }');
  }
  const mode = (body.mode ?? 'merge') as string;
  if (!['merge', 'replace', 'duplicate'].includes(mode)) throw new Error('Invalid mode');
  return { table: body.table, rows: body.rows, mode: mode as 'merge' | 'replace' | 'duplicate' };
}

export async function handleBackupRestore(input: BackupRestoreInput, context: { userId: string; claims: any }) {
  const admin = supabaseAdmin;
  const uid = context.userId;

  const { data: isAdmin } = await admin.rpc('has_role', { _user_id: uid, _role: 'admin' });
  if (!isAdmin) throw new Error('Forbidden — admin only');

  const { table, rows } = input;
  const mode = input.mode ?? 'merge';
  if (!ALLOWED_TABLES.has(table)) throw new Error(`Table not restorable: ${table}`);
  if (mode === 'replace' && BLOCKED_FOR_REPLACE.has(table)) {
    throw new Error(`Replace is blocked on ${table} (would orphan users/audit data)`);
  }

  let inserted = 0, updated = 0, deleted = 0;
  const errors: string[] = [];

  const tbl = admin.from(table as never);

  if (mode === 'replace') {
    const { error: delErr, count } = await (admin.from(table as never) as any).delete({ count: 'exact' }).gte('created_at', '1900-01-01');
    if (delErr) {
      const { error: delErr2, count: c2 } = await (admin.from(table as never) as any).delete({ count: 'exact' }).not('id', 'is', null);
      if (delErr2) throw new Error(`Pre-replace delete failed: ${delErr2.message}`);
      deleted = c2 ?? 0;
    } else {
      deleted = count ?? 0;
    }
  }

  const prepared = mode === 'duplicate'
    ? rows.map(r => { const c = { ...(r as any) }; delete c.id; delete c.created_at; return c; })
    : rows;

  for (let i = 0; i < prepared.length; i += BATCH) {
    const chunk = prepared.slice(i, i + BATCH);
    if (mode === 'merge') {
      const { error, count } = await (admin.from(table as never) as any).upsert(chunk as any, { onConflict: 'id', count: 'exact' });
      if (error) errors.push(`batch ${i}: ${error.message}`);
      else updated += count ?? 0;
    } else {
      const { error, count } = await (admin.from(table as never) as any).insert(chunk as any, { count: 'exact' });
      if (error) errors.push(`batch ${i}: ${error.message}`);
      else inserted += count ?? 0;
    }
  }

  await admin.from('audit_logs').insert({
    action: 'restore_backup',
    target_type: 'table',
    target_id: table,
    target_name: table,
    user_id: uid,
    user_name: (context.claims as any)?.email ?? 'admin',
    details: `mode=${mode} rows_in=${rows.length} inserted=${inserted} updated=${updated} deleted=${deleted} errors=${errors.length}`,
    severity: 'critical',
  });

  return { ok: errors.length === 0, table, mode, rows_in: rows.length, inserted, updated, deleted, errors };
}

// ============================================================
// Transactional restore (v2)
// ------------------------------------------------------------
// The batched, per-table path above is retained for legacy callers only.
// The v2 path delegates the entire restore to public.restore_transactional,
// a PL/pgSQL function whose body runs inside ONE transaction: if any table
// fails, every write — including replace-mode deletes — is rolled back.
// It also refuses to run when the export's manifest schema_version does not
// match the live database, and supports a dry run that writes nothing.
//
// NOT COVERED: storage objects (asset binaries) are never exported or
// restored by this machinery. Only database rows are protected.
// ============================================================

export interface RestoreTxnInput {
  payload: Record<string, unknown[]>;
  mode: 'merge' | 'replace' | 'duplicate';
  dryRun: boolean;
  schemaVersion: string | null;
}

export function validateRestoreTxn(data: unknown): RestoreTxnInput {
  const b = data as Partial<RestoreTxnInput> | null;
  if (!b || typeof b.payload !== 'object' || b.payload === null || Array.isArray(b.payload)) {
    throw new Error('Bad request — expected { payload, mode, dryRun, schemaVersion }');
  }
  const mode = (b.mode ?? 'merge') as string;
  if (!['merge', 'replace', 'duplicate'].includes(mode)) throw new Error('Invalid mode');
  for (const [k, v] of Object.entries(b.payload)) {
    if (!Array.isArray(v)) throw new Error(`Payload for ${k} is not an array of rows`);
  }
  return {
    payload: b.payload as Record<string, unknown[]>,
    mode: mode as RestoreTxnInput['mode'],
    dryRun: b.dryRun !== false,
    schemaVersion: typeof b.schemaVersion === 'string' ? b.schemaVersion : null,
  };
}

export async function handleRestoreTxn(input: RestoreTxnInput, context: { userId: string; claims: any }) {
  const admin = supabaseAdmin;
  const { data: isAdmin } = await admin.rpc('has_role', { _user_id: context.userId, _role: 'admin' });
  if (!isAdmin) throw new Error('Forbidden — admin only');

  const { data, error } = await (admin.rpc as any)('restore_transactional', {
    _payload: input.payload,
    _mode: input.mode,
    _dry_run: input.dryRun,
    _manifest_schema_version: input.schemaVersion,
  });
  if (error) throw new Error(error.message);
  return data as {
    ok: boolean; dry_run: boolean; mode: string; schema_version: string; atomic: boolean;
    covers_storage_objects: boolean;
    report: Array<{ table: string; rows_in: number; existing: number; insert: number; update: number; delete: number }>;
  };
}

export async function handleBackupManifest(_data: unknown, context: { userId: string; claims: any }) {
  const admin = supabaseAdmin;
  const { data: isAdmin } = await admin.rpc('has_role', { _user_id: context.userId, _role: 'admin' });
  if (!isAdmin) throw new Error('Forbidden — admin only');
  const { data, error } = await (admin.rpc as any)('backup_manifest', { _tables: null });
  if (error) throw new Error(error.message);
  return data as {
    generated_at: string; schema_version: string; format_version: string;
    tables: Array<{ table: string; rows: number; checksum: string }>;
    covers_storage_objects: boolean;
  };
}
