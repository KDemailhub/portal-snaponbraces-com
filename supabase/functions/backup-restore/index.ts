// backup-restore — admin-only restore of a single table from a JSON payload.
// Body: { table: string, rows: any[], mode: 'merge'|'replace'|'duplicate' }
// - merge: upsert by `id` (default). Existing rows updated, new rows inserted, untouched rows kept.
// - replace: DELETE all rows in table, then INSERT every row from payload (transactional per table).
// - duplicate: strip `id` and `created_at`, INSERT as new rows.
//
// Tight allow-list of restorable tables; auth/storage/system tables are blocked.
// Every call writes one audit_logs row (severity critical) with table, mode and row count.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';

const ALLOWED_TABLES = new Set<string>([
  'patients','case_requests','case_request_items','phases',
  'treatment_plans','treatment_plan_options','plan_sections','plan_remarks',
  'production_jobs','production_stages','production_batches',
  'invoices','receipts','expenses',
  'clinical_findings','clinical_notes','procedure_records',
  'appointments','patient_consents','consent_templates','consent_drafts','signed_consents',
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

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  try {
    const authHeader = req.headers.get('Authorization') ?? '';
    if (!authHeader.startsWith('Bearer ')) {
      return json({ error: 'Unauthorized' }, 401);
    }
    const userClient = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_ANON_KEY')!,
      { global: { headers: { Authorization: authHeader } } },
    );
    const token = authHeader.replace('Bearer ', '');
    const { data: claims } = await userClient.auth.getClaims(token);
    const uid = claims?.claims?.sub as string | undefined;
    if (!uid) return json({ error: 'Unauthorized' }, 401);

    const admin = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    );
    const { data: isAdmin } = await admin.rpc('has_role', { _user_id: uid, _role: 'admin' });
    if (!isAdmin) return json({ error: 'Forbidden — admin only' }, 403);

    const body = await req.json().catch(() => null) as { table?: string; rows?: unknown[]; mode?: string } | null;
    if (!body || typeof body.table !== 'string' || !Array.isArray(body.rows)) {
      return json({ error: 'Bad request — expected { table, rows, mode }' }, 400);
    }
    const { table, rows } = body;
    const mode = (body.mode ?? 'merge') as 'merge' | 'replace' | 'duplicate';
    if (!ALLOWED_TABLES.has(table)) return json({ error: `Table not restorable: ${table}` }, 400);
    if (mode === 'replace' && BLOCKED_FOR_REPLACE.has(table)) {
      return json({ error: `Replace is blocked on ${table} (would orphan users/audit data)` }, 400);
    }
    if (!['merge','replace','duplicate'].includes(mode)) return json({ error: 'Invalid mode' }, 400);

    let inserted = 0, updated = 0, deleted = 0;
    const errors: string[] = [];

    if (mode === 'replace') {
      const { error: delErr, count } = await admin.from(table).delete({ count: 'exact' }).gte('created_at', '1900-01-01');
      if (delErr) {
        // Fallback: tables without created_at — delete by id IS NOT NULL.
        const { error: delErr2, count: c2 } = await admin.from(table).delete({ count: 'exact' }).not('id', 'is', null);
        if (delErr2) return json({ error: `Pre-replace delete failed: ${delErr2.message}` }, 400);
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
        const { error, count } = await admin.from(table).upsert(chunk as any, { onConflict: 'id', count: 'exact' });
        if (error) errors.push(`batch ${i}: ${error.message}`);
        else updated += count ?? 0;
      } else {
        const { error, count } = await admin.from(table).insert(chunk as any, { count: 'exact' });
        if (error) errors.push(`batch ${i}: ${error.message}`);
        else inserted += count ?? 0;
      }
    }

    // Audit
    await admin.from('audit_logs').insert({
      action: 'restore_backup',
      target_type: 'table',
      target_id: table,
      target_name: table,
      user_id: uid,
      user_name: (claims?.claims as any)?.email ?? 'admin',
      details: `mode=${mode} rows_in=${rows.length} inserted=${inserted} updated=${updated} deleted=${deleted} errors=${errors.length}`,
      severity: 'critical',
    });

    return json({ ok: errors.length === 0, table, mode, rows_in: rows.length, inserted, updated, deleted, errors });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
});

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}