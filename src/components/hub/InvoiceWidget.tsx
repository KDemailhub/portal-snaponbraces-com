/**
 * InvoiceWidget — quick handoff into /billing/new with any entity prefill.
 */
import { useNavigate } from '@/lib/router-compat';
import { Button } from '@/components/ui/button';
import type { WidgetProps } from '@/lib/intent-registry';

export default function InvoiceWidget({ entities, onDone }: WidgetProps) {
  const navigate = useNavigate();
  const patient = entities?.patient_name as string | undefined;
  const amount = entities?.amount as string | undefined;
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">
        Draft invoice {patient ? `for ${patient}` : ''}{amount ? ` (~${amount})` : ''}. Continue in the full billing form.
      </p>
      <div className="flex justify-end gap-2">
        <Button variant="outline" onClick={onDone}>Cancel</Button>
        <Button onClick={() => { navigate('/billing/new', { state: { prefill: entities } }); onDone?.(); }}>
          Open invoice form
        </Button>
      </div>
    </div>
  );
}
