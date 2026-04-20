/**
 * PatientAlignersTab — embedded view of AlignerManageWidget for the patient workbench.
 * Provides one entry point per active treatment (per arch) with a "Start new" button
 * that hands off to the Command Hub if no active treatment exists.
 */
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Plus } from 'lucide-react';
import AlignerManageWidget from '@/components/hub/AlignerManageWidget';

export default function PatientAlignersTab({ patientId, patientName, canManage }: {
  patientId: string;
  patientName: string;
  canManage: boolean;
}) {
  const navigate = useNavigate();

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div>
          <h2 className="text-lg font-semibold">Aligner tracking</h2>
          <p className="text-xs text-muted-foreground">
            Upper and lower arches are tracked independently. Confirm, backtrack, or fast-track each stage with notes and attachments.
          </p>
        </div>
        {canManage && (
          <Button size="sm" variant="outline"
            onClick={() => navigate(`/command?intent=start_aligner_treatment&patient_id=${patientId}&patient_name=${encodeURIComponent(patientName)}`)}>
            <Plus className="h-4 w-4 mr-1" /> Start new arch
          </Button>
        )}
      </div>
      <AlignerManageWidget entities={{ patient_id: patientId }} />
    </div>
  );
}
