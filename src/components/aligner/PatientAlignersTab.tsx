/**
 * PatientAlignersTab — embedded view of AlignerManageWidget for the patient workbench.
 * Provides one entry point per active treatment (per arch) with an inline "Start new" dialog
 * that mounts AlignerStartWidget directly so the user never loses workbench context.
 *
 * Includes a "Share status to companion" action that posts a snapshot of the
 * current active arch(es) to patient_companion_records so the patient/companion
 * sees the latest stage on the public portal.
 */
import { useState, useCallback, useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { Plus, Share2 } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import AlignerManageWidget from '@/components/hub/AlignerManageWidget';
import AlignerStartWidget from '@/components/hub/AlignerStartWidget';
import AlignerLotsTracker from '@/components/aligner/AlignerLotsTracker';
import AlignerOverdueBadge from '@/components/aligner/AlignerOverdueBadge';
import PatientContextStrip from '@/components/PatientContextStrip';
import { listActiveTreatments, type AlignerTreatment } from '@/services/aligner';

export default function PatientAlignersTab({ patientId, patientName, canManage, phaseName, planName, planId }: {
  patientId: string;
  patientName: string;
  canManage: boolean;
  phaseName?: string | null;
  planName?: string | null;
  planId?: string | null;
}) {
  const { user } = useAuth();
  const [openStart, setOpenStart] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [treatments, setTreatments] = useState<AlignerTreatment[]>([]);

  const handleDone = useCallback(() => {
    setOpenStart(false);
    setRefreshKey((k) => k + 1);
  }, []);

  useEffect(() => {
    listActiveTreatments(patientId).then(setTreatments).catch(() => setTreatments([]));
  }, [patientId, refreshKey]);

  const shareStatusToCompanion = useCallback(async () => {
    if (!user || !treatments.length) {
      toast.error('No active treatment to share');
      return;
    }
    setSharing(true);
    try {
      const summary = treatments.map((t: any) => {
        const current = t.current_aligner_number ?? t.current_aligner ?? '?';
        const total = t.total_aligners ?? '?';
        return `${(t.arch || '').toString().toUpperCase()}: stage ${current} of ${total}`;
      }).join(' · ');
      const { error } = await supabase.from('patient_companion_records').insert({
        patient_id: patientId,
        // Pin to DD/MM/YYYY policy (en-GB) — `toLocaleDateString()` without a
        // locale leaks M/D/YYYY on en-US browsers.
        title: `Aligner update — ${new Date().toLocaleDateString('en-GB')}`,
        description: summary,
        shared_by: user.id,
      });
      if (error) throw error;
      toast.success('Status shared to companion portal');
    } catch (err: any) {
      toast.error(err.message || 'Failed to share');
    } finally {
      setSharing(false);
    }
  }, [user, treatments, patientId]);

  return (
    <div className="space-y-4">
      <PatientContextStrip
        patientId={patientId}
        patientName={patientName}
        phaseName={phaseName}
        planName={planName}
        planId={planId}
      />
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div>
          <h2 className="text-lg font-semibold flex items-center gap-2">
            Aligner tracking
            <AlignerOverdueBadge patientId={patientId} />
          </h2>
          <p className="text-xs text-muted-foreground">
            Upper and lower arches are tracked independently. Confirm, backtrack, or fast-track each stage with notes and attachments.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {canManage && treatments.length > 0 && (
            <Button size="sm" variant="ghost" onClick={shareStatusToCompanion} disabled={sharing} title="Share current stage to companion portal">
              <Share2 className="h-4 w-4 mr-1" /> {sharing ? 'Sharing…' : 'Share to companion'}
            </Button>
          )}
          {canManage && (
            <Button size="sm" variant="outline" onClick={() => setOpenStart(true)}>
              <Plus className="h-4 w-4 mr-1" /> Start new arch
            </Button>
          )}
        </div>
      </div>

      <AlignerManageWidget key={refreshKey} entities={{ patient_id: patientId }} />

      {treatments.map((t) => (
        <AlignerLotsTracker key={t.id} treatmentId={t.id} arch={t.arch} canManage={canManage} />
      ))}

      <Dialog open={openStart} onOpenChange={setOpenStart}>
        <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Start aligner treatment · {patientName}</DialogTitle>
            <DialogDescription>Configure arch counts, intervals and team for a new aligner series. Upper and lower can be tracked independently.</DialogDescription>
          </DialogHeader>
          <AlignerStartWidget
            entities={{ patient_id: patientId, patient_name: patientName }}
            onDone={handleDone}
          />
        </DialogContent>
      </Dialog>
    </div>
  );
}

