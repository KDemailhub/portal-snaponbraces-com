/**
 * catalogue-dependencies — "where used" lookup for Catalogue rows.
 *
 * Used before deleting a preset / inventory item / consent template to warn
 * the admin about historical references (invoices, plans, production jobs,
 * clinical findings, etc.). If anything references the row we offer Archive
 * (soft delete) rather than a hard delete that would break audit trails.
 */
import { supabase } from '@/integrations/supabase/client';
import type { CatalogKind } from '@/lib/catalog-xlsx';

export interface DependencyHit {
  /** Human label for the consuming surface, e.g. "Invoices · 3". */
  label: string;
  count: number;
  /** Deep-link the admin can follow to inspect. Optional. */
  to?: string;
}

export interface DependencyReport {
  hits: DependencyHit[];
  total: number;
}

const empty: DependencyReport = { hits: [], total: 0 };

/**
 * Count references to a catalogue row across the rest of the app.
 * Best-effort; missing tables return zero rather than throwing so the dialog
 * still opens with a "no references found" result.
 */
export async function whereUsed(kind: CatalogKind, rowId: string): Promise<DependencyReport> {
  if (!rowId) return empty;
  const sb: any = supabase;
  const hits: DependencyHit[] = [];
  const safeCount = async (label: string, p: Promise<any>) => {
    try {
      const { count, error } = await p;
      if (error) return;
      if ((count ?? 0) > 0) hits.push({ label: `${label} · ${count}`, count: count ?? 0 });
    } catch { /* table missing or perms — ignore */ }
  };

  // Procedures, services, fees, taxes, discounts can all show up on invoice line items.
  if (['procedure', 'service', 'fee', 'tax', 'discount'].includes(kind)) {
    await safeCount(
      'Invoice lines',
      sb.from('invoices').select('id', { count: 'exact', head: true }).eq('is_deleted', false).contains('line_items', [{ preset_id: rowId }]),
    );
  }

  // Procedures power procedure_records + production_jobs.
  if (kind === 'procedure') {
    await safeCount('Procedure records', sb.from('procedure_records').select('id', { count: 'exact', head: true }).eq('preset_id', rowId));
    await safeCount('Production jobs', sb.from('production_jobs').select('id', { count: 'exact', head: true }).eq('procedure_preset_id', rowId));
  }

  // ICD-10 → clinical findings.
  if (kind === 'icd10') {
    await safeCount('Clinical findings', sb.from('clinical_findings').select('id', { count: 'exact', head: true }).eq('is_deleted', false).eq('code_id', rowId));
  }

  // Inventory items → BOM lines (procedures), inventory_transactions, vendor_orders.
  if (kind === 'item') {
    await safeCount('Stock transactions', sb.from('inventory_transactions').select('id', { count: 'exact', head: true }).eq('inventory_item_id', rowId));
    // BOM references live inside presets.mappings.bom — counted client-side.
    try {
      const { data } = await sb.from('presets').select('id,mappings').eq('type', 'procedure').eq('is_deleted', false).limit(5000);
      const used = (data || []).filter((p: any) => Array.isArray(p.mappings?.bom) && p.mappings.bom.some((l: any) => l.inventory_item_id === rowId)).length;
      if (used > 0) hits.push({ label: `Procedure BOM · ${used}`, count: used });
    } catch { /* ignore */ }
  }

  // Consent templates → patient consents + signed consents.
  if (kind === 'consent') {
    await safeCount('Patient consents', sb.from('patient_consents').select('id', { count: 'exact', head: true }).eq('template_id', rowId));
    await safeCount('Signed consents', sb.from('signed_consents').select('id', { count: 'exact', head: true }).eq('template_id', rowId));
  }

  // Expense items → expenses.
  if (kind === 'expense_item') {
    await safeCount('Expenses', sb.from('expenses').select('id', { count: 'exact', head: true }).eq('is_deleted', false).eq('expense_item_preset_id', rowId));
  }

  const total = hits.reduce((s, h) => s + h.count, 0);
  return { hits, total };
}