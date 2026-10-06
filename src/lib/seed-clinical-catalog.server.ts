/**
 * seed-clinical-catalog — admin-only hard-replace of the ICD-10 and CDT
 * procedure presets using the bundled specialty-coloured catalog.
 * Idempotent: every call deletes the existing icd10/procedure presets and
 * reseeds. Safe to re-run after pricing edits.
 * Ported from supabase/functions/seed-clinical-catalog/index.ts.
 */
import { supabaseAdmin } from '@/integrations/supabase/client.server';
import catalogRaw from '@/lib/seed-clinical-catalog.catalog.json';

interface Row {
  code: string;
  name: string;
  specialty_group: string;
  notes: string | null;
}

interface Catalog {
  icd10: Row[];
  cdt: (Row & { extra?: string | null })[];
}

const catalog = catalogRaw as unknown as Catalog;

function chunk<T>(arr: T[], n: number): T[][] {
  return Array.from({ length: Math.ceil(arr.length / n) }, (_, i) => arr.slice(i * n, (i + 1) * n));
}

export async function handleSeedClinicalCatalog(context: { userId: string }) {
  const admin = supabaseAdmin;

  const { data: roleRow, error: roleLookupError } = await admin
    .from('user_roles')
    .select('role')
    .eq('user_id', context.userId)
    .eq('role', 'admin')
    .limit(1)
    .maybeSingle();
  if (roleLookupError || roleRow?.role !== 'admin') throw new Error('forbidden');

  const { error: delErr } = await admin
    .from('presets')
    .delete()
    .or('type.in.(icd10,procedure),category.in.(icd10,procedure)');
  if (delErr) throw new Error(`delete_failed: ${delErr.message}`);

  const icdRows = catalog.icd10.map((r) => ({
    name: r.name,
    code: r.code,
    type: 'icd10',
    category: 'icd10',
    specialty_group: r.specialty_group,
    description: r.notes,
    active: true,
    is_deleted: false,
  }));

  const cdtRows = catalog.cdt.map((r) => ({
    name: r.name,
    code: r.code,
    type: 'procedure',
    category: 'procedure',
    specialty_group: r.specialty_group,
    description: r.notes,
    active: true,
    is_deleted: false,
  }));

  let inserted = 0;
  for (const c of [...chunk(icdRows, 200), ...chunk(cdtRows, 200)]) {
    const { error } = await admin.from('presets').insert(c as never);
    if (error) throw new Error(`insert_failed: ${error.message} (inserted=${inserted})`);
    inserted += c.length;
  }

  return {
    ok: true,
    icd10_count: icdRows.length,
    cdt_count: cdtRows.length,
    total_inserted: inserted,
  };
}
