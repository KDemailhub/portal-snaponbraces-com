/**
 * seed-clinical-catalog — admin-only edge function that performs a
 * hard-replace of the ICD-10 and CDT procedure presets using the new
 * specialty-coloured catalog bundled with the function.
 *
 * Idempotent: every call deletes the existing icd10/procedure presets
 * and reseeds. Safe to re-run after pricing edits.
 */
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0';
import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';
import catalog from './catalog.json' with { type: 'json' };

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const ANON = Deno.env.get('SUPABASE_ANON_KEY')!;

interface Row {
  code: string;
  name: string;
  specialty_group: string;
  notes: string | null;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  try {
    const authHeader = req.headers.get('Authorization') || '';
    if (!authHeader.startsWith('Bearer ')) {
      return json({ error: 'unauthorized' }, 401);
    }
    const userClient = createClient(SUPABASE_URL, ANON, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: { user }, error: ue } = await userClient.auth.getUser();
    if (ue || !user) return json({ error: 'unauthorized' }, 401);

    const { data: roleRow } = await userClient.from('user_roles').select('role').eq('user_id', user.id).maybeSingle();
    if (roleRow?.role !== 'admin') return json({ error: 'forbidden' }, 403);

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);

    // 1. Hard delete existing catalog presets
    const { error: delErr } = await admin
      .from('presets')
      .delete()
      .or('type.in.(icd10,procedure),category.in.(icd10,procedure)');
    if (delErr) return json({ error: 'delete_failed', detail: delErr.message }, 500);

    // 2. Seed ICD-10 findings
    const icdRows = (catalog.icd10 as Row[]).map((r) => ({
      name: r.name,
      code: r.code,
      type: 'icd10',
      category: 'icd10',
      specialty_group: r.specialty_group,
      description: r.notes,
      active: true,
      is_deleted: false,
    }));

    // 3. Seed CDT procedures
    const cdtRows = (catalog.cdt as (Row & { extra?: string | null })[]).map((r) => ({
      name: r.name,
      code: r.code,
      type: 'procedure',
      category: 'procedure',
      specialty_group: r.specialty_group,
      description: r.notes,
      active: true,
      is_deleted: false,
    }));

    // Insert in batches of 200 to stay under request limits
    const chunk = <T,>(arr: T[], n: number) => Array.from({ length: Math.ceil(arr.length / n) }, (_, i) => arr.slice(i * n, (i + 1) * n));
    let inserted = 0;
    for (const c of [...chunk(icdRows, 200), ...chunk(cdtRows, 200)]) {
      const { error } = await admin.from('presets').insert(c as never);
      if (error) return json({ error: 'insert_failed', detail: error.message, inserted }, 500);
      inserted += c.length;
    }

    return json({
      ok: true,
      icd10_count: icdRows.length,
      cdt_count: cdtRows.length,
      total_inserted: inserted,
    });
  } catch (e) {
    return json({ error: 'internal', detail: String(e) }, 500);
  }
});

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}