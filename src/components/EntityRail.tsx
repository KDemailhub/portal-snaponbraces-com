/**
 * EntityRail — one shared rail listing every entity linked to a project.
 *
 * Everything hangs off `patient_id` (the universal project key), so this is a
 * single set of scoped reads. RLS decides visibility: rows the current user may
 * not read simply do not come back, so nothing extra needs gating here.
 *
 * Navigation reuses RelationalChip, so a rail row behaves exactly like the same
 * entity's chip on a list page.
 */
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import SideRailDrawer from '@/components/SideRailDrawer';
import { RelationalChip } from '@/components/RelationalChip';
import { Link } from '@/lib/router-compat';
import { Loader2, Link2 } from 'lucide-react';
import type { EntityType } from '@/hooks/useRelationalNav';

interface RailItem {
  group: string;
  id: string;
  label: string;
  /** Chip-navigable entity types reuse RelationalChip; others use `to`. */
  type?: EntityType;
  to?: string;
}

async function railItems(patientId: string): Promise<RailItem[]> {
  const out: RailItem[] = [];
  const push = (group: string, rows: any[] | null | undefined, map: (r: any) => Omit<RailItem, 'group'>) => {
    for (const r of rows ?? []) out.push({ ...map(r), group });
  };

  const [phases, jobs, lots, shipments, invoices, consents, appts, cases, tasks] = await Promise.all([
    supabase.from('phases').select('id, phase_name, status').eq('patient_id', patientId).eq('is_deleted', false).limit(25),
    supabase.from('production_jobs').select('id, display_id, job_type, status').eq('patient_id', patientId).eq('is_deleted', false).limit(25),
    supabase.from('device_lots').select('id, device_type, status').eq('patient_id', patientId).limit(25),
    supabase.from('shipments').select('id, tracking_number, status').eq('patient_id', patientId).eq('is_deleted', false).limit(25),
    supabase.from('invoices').select('id, invoice_number, display_id, type, status').eq('patient_id', patientId).eq('is_deleted', false).limit(40),
    supabase.from('signed_consents').select('id, template_name, signed_at').eq('patient_id', patientId).limit(25),
    supabase.from('appointments').select('id, appointment_date, start_time, status').eq('patient_id', patientId).eq('is_deleted', false).order('appointment_date', { ascending: false }).limit(15),
    supabase.from('case_requests').select('id, display_id, request_type, status').eq('patient_id', patientId).eq('is_deleted', false).limit(25),
    supabase.from('tasks').select('id, title, status').eq('patient_id', patientId).limit(25),
  ]);

  push('Phases', phases.data, (r) => ({ id: r.id, label: r.phase_name || 'Phase', to: `/phase/${r.id}` }));
  push('Cases', cases.data, (r) => ({ id: r.id, label: r.display_id || r.request_type || 'Case request', to: `/work-order/${r.id}` }));

  // Plans hang off phases, so resolve them from the patient's phase ids.
  const phaseIds = (phases.data ?? []).map((p: any) => p.id);
  if (phaseIds.length) {
    const { data: plans } = await supabase
      .from('treatment_plans')
      .select('id, plan_name, status')
      .in('phase_id', phaseIds)
      .eq('is_deleted', false)
      .limit(40);
    push('Plans', plans, (r) => ({ id: r.id, label: r.plan_name || 'Plan', type: 'plan' as EntityType }));
  }

  push('Production', jobs.data, (r) => ({ id: r.id, label: r.display_id || r.job_type || 'Job', type: 'production_job' }));
  push('Lots', lots.data, (r) => ({ id: r.id, label: `${r.device_type ?? 'Lot'} — ${r.status ?? ''}`.trim(), to: `/aligner-lots?lot=${r.id}` }));
  push('Shipments', shipments.data, (r) => ({ id: r.id, label: r.tracking_number || `Shipment (${r.status ?? '—'})`, to: `/dispatch?shipment=${r.id}` }));
  push('Billing', invoices.data, (r) => ({
    id: r.id,
    label: r.invoice_number || r.display_id || (r.type === 'estimate' ? 'Estimate' : 'Invoice'),
    type: r.type === 'estimate' ? 'estimate' : 'invoice',
  }));
  push('Consents', consents.data, (r) => ({ id: r.id, label: r.template_name || 'Consent', to: `/consents?signed=${r.id}` }));
  push('Tasks', tasks.data, (r) => ({ id: r.id, label: r.title || 'Task', to: `/inbox` }));
  push('Appointments', appts.data, (r) => ({
    id: r.id,
    label: `${r.appointment_date ?? ''} ${r.start_time ?? ''}`.trim() || 'Appointment',
    to: `/visit/${r.id}`,
  }));

  // Receipts are reached through their invoice, so resolve them from the
  // patient's invoice ids rather than a patient column that does not exist.
  const invoiceIds = (invoices.data ?? []).map((i: any) => i.id);
  if (invoiceIds.length) {
    const { data: recs } = await supabase
      .from('receipts')
      .select('id, amount, payment_date, invoice_id')
      .in('invoice_id', invoiceIds)
      .eq('is_deleted', false)
      .limit(40);
    push('Receipts', recs, (r) => ({ id: r.id, label: `${r.payment_date ?? ''} — ${r.amount ?? 0}`, to: `/receipts?receipt=${r.id}` }));
  }

  return out;
}

export default function EntityRail({ patientId, label = 'Linked' }: { patientId: string | null | undefined; label?: string }) {
  const { data, isLoading } = useQuery({
    queryKey: ['entity-rail', patientId],
    enabled: !!patientId,
    staleTime: 30_000,
    queryFn: () => railItems(patientId as string),
  });

  if (!patientId) return null;

  const groups = (data ?? []).reduce<Record<string, RailItem[]>>((acc, item) => {
    (acc[item.group] ??= []).push(item);
    return acc;
  }, {});

  return (
    <SideRailDrawer label={label} icon={<Link2 className="w-3.5 h-3.5" />} inlineOnDesktop={false}>
      <div className="space-y-4">
        {isLoading && (
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading links…
          </div>
        )}
        {!isLoading && Object.keys(groups).length === 0 && (
          <p className="text-xs text-muted-foreground">Nothing linked to this project yet.</p>
        )}
        {Object.entries(groups).map(([group, items]) => (
          <section key={group} className="space-y-1.5">
            <h3 className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">{group}</h3>
            <div className="flex flex-wrap gap-1.5">
              {items.map((it) =>
                it.type ? (
                  <RelationalChip key={it.id} type={it.type} id={it.id} label={it.label} />
                ) : (
                  <Link
                    key={it.id}
                    to={it.to!}
                    className="text-[11px] rounded-md border px-2 py-1 hover:bg-muted/60 transition"
                  >
                    {it.label}
                  </Link>
                ),
              )}
            </div>
          </section>
        ))}
      </div>
    </SideRailDrawer>
  );
}