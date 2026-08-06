/**
 * LogFindingWidget — placeholder projection that hands off to the full clinical-notes
 * page for the supplied patient (or prompts to pick one).
 */
import { useNavigate } from '@/lib/router-compat';
import { Button } from '@/components/ui/button';
import type { WidgetProps } from '@/lib/intent-registry';

export default function LogFindingWidget({ entities, onDone }: WidgetProps) {
  const navigate = useNavigate();
  const patientId = entities?.patient_id as string | undefined;
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">
        Open the clinical notes editor{patientId ? ' for the selected patient' : ''} to log findings with the full panel.
      </p>
      <div className="flex justify-end gap-2">
        <Button variant="outline" onClick={onDone}>Cancel</Button>
        <Button onClick={() => { navigate(patientId ? `/clinical-notes/${patientId}` : '/'); onDone?.(); }}>
          Open clinical notes
        </Button>
      </div>
    </div>
  );
}
