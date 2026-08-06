/**
 * JobStatusWidget — quick handoff to the production job entry / pipeline.
 */
import { useNavigate } from '@/lib/router-compat';
import { Button } from '@/components/ui/button';
import type { WidgetProps } from '@/lib/intent-registry';

export default function JobStatusWidget({ entities, onDone }: WidgetProps) {
  const navigate = useNavigate();
  const jobId = entities?.job_id as string | undefined;
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">
        {jobId ? `Open job ${jobId} in the production pipeline.` : 'Open the production pipeline to update statuses.'}
      </p>
      <div className="flex justify-end gap-2">
        <Button variant="outline" onClick={onDone}>Cancel</Button>
        <Button onClick={() => { navigate(jobId ? `/production/${jobId}` : '/production?view=kanban'); onDone?.(); }}>
          Open production
        </Button>
      </div>
    </div>
  );
}
