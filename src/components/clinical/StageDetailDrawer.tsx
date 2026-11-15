/**
 * StageDetailDrawer — opens when a CareFlow stage chip is clicked.
 * Shows the underlying entities that drove the stage status, with deep links.
 */
import { useEffect, useState } from 'react';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { ExternalLink } from 'lucide-react';
import { Link } from '@/lib/router-compat';
import { supabase } from '@/integrations/supabase/client';
import type { StageId } from '@/lib/careflow-stages';
import { format } from 'date-fns';
import { ReadFailure } from '@/components/ui/read-failure';
import { readErrorMessage } from '@/lib/read-error';
import { openAttachment } from '@/lib/attachment-download';

interface Props {
  patientId: string;
  stage: { id: StageId; label: string; status: string; meta?: string } | null;
  onClose: () => void;
}

interface Row { title: string; subtitle?: string; href?: string; status?: string }

const fmt = (d?: string | null) => (d ? format(new Date(d), 'dd/MM/yyyy HH:mm') : '');

async function loadStageRows(stage: StageId, patientId: string): Promise<{ rows: Row[]; openHref?: string }> {
  switch (stage) {
    case 'inquiry': {
      const { data, error } = await supabase.from('case_requests')
        .select('id, status, created_at, converted_at, request_type')
        .eq('patient_id', patientId).order('created_at', { ascending: false }).limit(50);
      if (error) throw error;
      return {
        openHref: '/case-requests',
        rows: (data || []).map((r) => ({
          title: r.request_type || 'Case Request',
          subtitle: `Created ${fmt(r.created_at)}${r.converted_at ? ` · Converted ${fmt(r.converted_at)}` : ''}`,
          status: r.status || undefined,
          href: `/case-requests?id=${r.id}`,
        })),
      };
    }
    case 'consult':
    case 'review':
    case 'recall': {
      const { data, error } = await supabase.from('appointments')
        .select('id, type, status, appointment_date, notes')
        .eq('patient_id', patientId).eq('is_deleted', false)
        .order('appointment_date', { ascending: false }).limit(50);
      const filt = (data || []).filter((a) => {
        const t = (a.type || '').toLowerCase();
        if (stage === 'review') return t.includes('review');
        if (stage === 'recall') return t.includes('recall');
        return !t.includes('review') && !t.includes('recall');
      });
      if (error) throw error;
      return {
        openHref: `/appointments?patient=${patientId}`,
        rows: filt.map((a) => ({
          title: a.type || 'Appointment',
          subtitle: fmt(a.appointment_date),
          status: a.status || undefined,
        })),
      };
    }
    case 'records': {
      const { data, error } = await supabase.from('assets')
        .select('id, original_name, category, created_at, file_url')
        .eq('related_id', patientId).eq('is_deleted', false)
        .order('created_at', { ascending: false }).limit(20);
      if (error) throw error;
      return {
        openHref: `/patient/${patientId}?tab=records`,
        rows: (data || []).map((a) => ({
          title: a.original_name || a.category || 'Asset',
          subtitle: `${a.category || 'file'} · ${fmt(a.created_at)}`,
          href: a.file_url || undefined,
        })),
      };
    }
    case 'diagnosis': {
      const { data, error } = await supabase.from('clinical_findings')
        .select('id, finding_description, severity, tooth_numbers, status, created_at')
        .eq('patient_id', patientId).eq('is_deleted', false)
        .order('created_at', { ascending: false }).limit(50);
      if (error) throw error;
      return {
        openHref: `/patient/${patientId}?tab=clinical`,
        rows: (data || []).map((f) => ({
          title: f.finding_description || 'Finding',
          subtitle: `Teeth ${(f.tooth_numbers || []).join(', ') || '—'} · ${fmt(f.created_at)}`,
          status: f.severity || f.status || undefined,
        })),
      };
    }
    case 'consent': {
      const { data, error } = await supabase.from('patient_consents')
        .select('id, status, signed_at, created_at')
        .eq('patient_id', patientId).eq('is_deleted', false)
        .order('created_at', { ascending: false }).limit(50);
      if (error) throw error;
      return {
        openHref: `/patient/${patientId}?tab=consents`,
        rows: (data || []).map((c) => ({
          title: 'Consent',
          subtitle: c.signed_at ? `Signed ${fmt(c.signed_at)}` : `Pending · ${fmt(c.created_at)}`,
          status: c.status || undefined,
        })),
      };
    }
    case 'estimate':
    case 'payment': {
      const { data, error } = await supabase.from('invoices')
        .select('id, invoice_number, status, amount_usd, balance_due, created_at')
        .eq('patient_id', patientId).eq('is_deleted', false)
        .order('created_at', { ascending: false }).limit(50);
      if (error) throw error;
      return {
        openHref: `/billing?patient=${patientId}`,
        rows: (data || []).map((i) => ({
          title: `Invoice ${i.invoice_number || i.id.slice(0, 6)}`,
          subtitle: `Total $${Number(i.amount_usd || 0).toFixed(0)} · Balance $${Number(i.balance_due || 0).toFixed(0)} · ${fmt(i.created_at)}`,
          status: i.status || undefined,
          href: `/billing?invoice=${i.id}`,
        })),
      };
    }
    case 'rx':
    case 'design':
    case 'manufacturing': {
      const { data, error } = await supabase.from('production_jobs')
        .select('id, job_type, status, current_stage, expected_ship_date, actual_ship_date, created_at')
        .eq('patient_id', patientId).eq('is_deleted', false)
        .order('created_at', { ascending: false }).limit(50);
      if (error) throw error;
      return {
        openHref: `/production?patient=${patientId}`,
        rows: (data || []).map((j) => ({
          title: `${j.job_type || 'Job'} · ${j.current_stage || j.status}`,
          subtitle: `Created ${fmt(j.created_at)}${j.expected_ship_date ? ` · Ship ${fmt(j.expected_ship_date)}` : ''}`,
          status: j.status || undefined,
          href: `/production/${j.id}`,
        })),
      };
    }
    case 'approval': {
      const { data, error } = await supabase.from('treatment_plans')
        .select('id, plan_name, status, is_finalized, created_at, phase_id, phases!inner(patient_id)')
        .eq('phases.patient_id', patientId).eq('is_deleted', false)
        .order('created_at', { ascending: false }).limit(50);
      if (error) throw error;
      return {
        openHref: `/patient/${patientId}?tab=plans`,
        rows: (data || []).map((p: any) => ({
          title: p.plan_name || 'Treatment Plan',
          subtitle: `${p.is_finalized ? 'Finalized' : 'Draft'} · ${fmt(p.created_at)}`,
          status: p.status || undefined,
          href: `/treatment-plan/${p.id}`,
        })),
      };
    }
    case 'insertion':
    case 'refinement':
    case 'retention': {
      const { data, error } = await supabase.from('procedure_records')
        .select('id, procedure_name, procedure_code, status, fee, completed_at, created_at')
        .eq('patient_id', patientId).eq('is_deleted', false)
        .order('created_at', { ascending: false }).limit(50);
      if (error) throw error;
      return {
        openHref: `/patient/${patientId}?tab=execution`,
        rows: (data || []).map((p) => ({
          title: p.procedure_name || p.procedure_code || 'Procedure',
          subtitle: `${p.status} · $${Number(p.fee || 0).toFixed(0)} · ${fmt(p.completed_at || p.created_at)}`,
          status: p.status || undefined,
        })),
      };
    }
    default:
      return { rows: [] };
  }
}

export default function StageDetailDrawer({ patientId, stage, onClose }: Props) {
  const [rows, setRows] = useState<Row[]>([]);
  const [openHref, setOpenHref] = useState<string | undefined>();
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!stage) return;
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    loadStageRows(stage.id, patientId)
      .then((r) => {
        if (cancelled) return;
        setRows(r.rows);
        setOpenHref(r.openHref);
        setLoading(false);
      })
      .catch((err) => {
        // A refused or failed read must not read as "no records yet".
        if (cancelled) return;
        setRows([]);
        setLoadError(readErrorMessage(err));
        setLoading(false);
      });
    return () => { cancelled = true; };
  }, [stage, patientId, reloadKey]);

  return (
    <Sheet open={!!stage} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full sm:max-w-md overflow-y-auto">
        {stage && (
          <>
            <SheetHeader>
              <SheetTitle className="flex items-center gap-2 capitalize">
                {stage.label}
                <Badge variant="outline" className="capitalize">{stage.status}</Badge>
              </SheetTitle>
              <SheetDescription>
                {stage.meta || 'Underlying entities for this care-pathway stage.'}
              </SheetDescription>
            </SheetHeader>
            <div className="mt-4 space-y-2">
              {loading && <p className="text-xs text-muted-foreground py-4 text-center">Loading…</p>}
              {!loading && loadError && (
                <ReadFailure
                  what="this stage"
                  detail={loadError}
                  onRetry={() => setReloadKey((k) => k + 1)}
                />
              )}
              {!loading && !loadError && rows.length === 0 && (
                <p className="text-xs text-muted-foreground py-4 text-center">No records yet for this stage.</p>
              )}
              {rows.map((r, i) => (
                <div key={i} className="border rounded-md px-3 py-2 text-sm flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium truncate">{r.title}</p>
                    {r.subtitle && <p className="text-xs text-muted-foreground">{r.subtitle}</p>}
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {r.status && <Badge variant="secondary" className="text-[10px] capitalize">{r.status}</Badge>}
                    {r.href && (r.href.startsWith('/') ? (
                      <Button asChild size="icon" variant="ghost" className="h-7 w-7">
                        <Link to={r.href} onClick={onClose}><ExternalLink className="w-3.5 h-3.5" /></Link>
                      </Button>
                    ) : (
                      <Button size="icon" variant="ghost" className="h-7 w-7" title="Open file" onClick={() => void openAttachment(r.href!)}>
                        <ExternalLink className="w-3.5 h-3.5" />
                      </Button>
                    ))}
                  </div>
                </div>
              ))}
              {openHref && (
                <Button asChild variant="outline" className="w-full mt-3">
                  <Link to={openHref} onClick={onClose}>Open details →</Link>
                </Button>
              )}
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
