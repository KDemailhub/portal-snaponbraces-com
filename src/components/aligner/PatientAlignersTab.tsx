/**
 * PatientAlignersTab — embedded view of AlignerManageWidget for the patient workbench.
 * Provides one entry point per active treatment (per arch) with an inline "Start new" dialog
 * that mounts AlignerStartWidget directly so the user never loses workbench context.
 */
import { useState, useCallback } from 'react';
import { Button } from '@/components/ui/button';
import { Plus } from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import AlignerManageWidget from '@/components/hub/AlignerManageWidget';
import AlignerStartWidget from '@/components/hub/AlignerStartWidget';
import AlignerLotsTracker from '@/components/aligner/AlignerLotsTracker';
import AlignerOverdueBadge from '@/components/aligner/AlignerOverdueBadge';
import PatientContextStrip from '@/components/PatientContextStrip';
import { useEffect } from 'react';
import { listActiveTreatments, type AlignerTreatment } from '@/services/aligner';

export default function PatientAlignersTab({ patientId, patientName, canManage, phaseName, planName, planId }: {
  patientId: string;
  patientName: string;
  canManage: boolean;
  phaseName?: string | null;
  planName?: string | null;
  planId?: string | null;
}) {
  const [openStart, setOpenStart] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [treatments, setTreatments] = useState<AlignerTreatment[]>([]);

  const handleDone = useCallback(() => {
    setOpenStart(false);
    setRefreshKey((k) => k + 1);
  }, []);

  useEffect(() => {
    listActiveTreatments(patientId).then(setTreatments).catch(() => setTreatments([]));
  }, [patientId, refreshKey]);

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
        {canManage && (
          <Button size="sm" variant="outline" onClick={() => setOpenStart(true)}>
            <Plus className="h-4 w-4 mr-1" /> Start new arch
          </Button>
        )}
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
