/**
 * CreateInvoiceFromJobButton — handoff from a production job into the invoice
 * editor. Pulls patient + plan + job context onto /billing/new so relational
 * chips and prefill line items are populated. Reuses the same Billing surface
 * to avoid divergent invoice creation paths.
 */
import { useEffect, useState } from 'react';
import { useNavigate } from '@/lib/router-compat';
import { Button } from '@/components/ui/button';
import { CreditCard, Loader2 } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';

interface Props {
  jobId: string;
  patientId: string | null;
  patientName?: string | null;
  planId?: string | null;
  phaseId?: string | null;
  jobType?: string | null;
  upperAlignerCount?: number | null;
  lowerAlignerCount?: number | null;
}

export default function CreateInvoiceFromJobButton({
  jobId, patientId, patientName, planId, phaseId, jobType,
  upperAlignerCount, lowerAlignerCount,
}: Props) {
  const navigate = useNavigate();
  const [checking, setChecking] = useState(false);
  const [existingInvoiceId, setExistingInvoiceId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!patientId) return;
      // Best-effort lookup of an existing invoice already linked to this job
      // (via entity_links). If found we offer "Open invoice" instead of creating dupes.
      try {
        const { data } = await supabase
          .from('entity_links')
          .select('to_id')
          .eq('from_kind', 'production_job')
          .eq('from_id', jobId)
          .eq('to_kind', 'invoice')
          .limit(1)
          .maybeSingle();
        if (!cancelled && (data as any)?.to_id) setExistingInvoiceId((data as any).to_id);
      } catch { /* table optional */ }
    })();
    return () => { cancelled = true; };
  }, [jobId, patientId]);

  const handleClick = async () => {
    if (!patientId) {
      toast.error('Job is not linked to a patient');
      return;
    }
    if (existingInvoiceId) {
      navigate(`/billing/${existingInvoiceId}`);
      return;
    }
    setChecking(true);
    try {
      const params = new URLSearchParams();
      params.set('patientId', patientId);
      if (patientName) params.set('patientName', patientName);
      if (phaseId) params.set('phaseId', phaseId);
      if (planId) params.set('planId', planId);
      params.set('sourceJobId', jobId);

      // Build a simple prefill payload describing job lines.
      const lines: Array<{ name: string; qty: number; unit_price?: number }> = [];
      const baseName = (jobType || 'Production') + ' job';
      if (upperAlignerCount && upperAlignerCount > 0) {
        lines.push({ name: `${baseName} — upper aligner`, qty: upperAlignerCount });
      }
      if (lowerAlignerCount && lowerAlignerCount > 0) {
        lines.push({ name: `${baseName} — lower aligner`, qty: lowerAlignerCount });
      }
      if (lines.length === 0) {
        lines.push({ name: baseName, qty: 1 });
      }
      params.set('prefill', encodeURIComponent(JSON.stringify({ lines })));
      navigate(`/billing/new?${params.toString()}`);
    } finally {
      setChecking(false);
    }
  };

  return (
    <Button
      variant="outline"
      size="sm"
      onClick={handleClick}
      disabled={checking || !patientId}
      className="text-emerald-700 border-emerald-200 hover:bg-emerald-50 dark:hover:bg-emerald-900/20"
    >
      {checking ? <Loader2 className="w-3 h-3 mr-1 animate-spin" /> : <CreditCard className="w-3 h-3 mr-1" />}
      {existingInvoiceId ? 'Open invoice' : 'Create invoice'}
    </Button>
  );
}
