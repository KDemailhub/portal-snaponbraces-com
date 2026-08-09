import { Stage, StageId } from '@/lib/careflow-stages';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Sparkles, ArrowRight } from 'lucide-react';
import { useNavigate } from '@/lib/router-compat';

interface Props {
  patientId: string;
  stages: Stage[];
  currentStageId: StageId;
}

interface Suggestion {
  title: string;
  description: string;
  cta: string;
  href: string;
}

function suggest(patientId: string, stages: Stage[], current: StageId): Suggestion | null {
  const get = (id: StageId) => stages.find((s) => s.id === id);
  const rx = get('rx'), approval = get('approval'), estimate = get('estimate'), payment = get('payment'),
    consent = get('consent'), records = get('records'), diagnosis = get('diagnosis'), consult = get('consult');

  if (consult?.status !== 'done' && consult?.status !== 'current') {
    return { title: 'Book a consult', description: 'Schedule the first appointment to begin the case.', cta: 'Open calendar', href: '/appointments' };
  }
  if (records?.status === 'pending') {
    return { title: 'Upload photos & scans', description: 'Attach intraoral photos, X-rays or STL files.', cta: 'Add records', href: `/case-submission` };
  }
  if (diagnosis?.status === 'pending') {
    return { title: 'Capture clinical findings', description: 'Use voice or manual entry to record diagnosis.', cta: 'Add findings', href: `/clinical-notes/${patientId}` };
  }
  if (estimate?.status === 'pending') {
    return { title: 'Generate estimate', description: 'Create a draft invoice from the treatment plan.', cta: 'New invoice', href: '/billing/new' };
  }
  if (consent?.status === 'pending' || consent?.status === 'current') {
    return { title: 'Send consent for signature', description: 'Patient must sign before proceeding.', cta: 'Open consents', href: '/consent-forms' };
  }
  if (payment?.status === 'pending' || payment?.status === 'current') {
    return { title: 'Collect payment', description: 'Send payment link or record a receipt.', cta: 'Open billing', href: '/billing' };
  }
  if (approval?.status === 'current') {
    return { title: 'Finalize the plan', description: 'Plan is awaiting approval to release to lab.', cta: 'Review plan', href: `/patient/${patientId}` };
  }
  if (rx?.status === 'pending' && approval?.status === 'done') {
    return { title: 'Send Rx to lab', description: 'Create a production job from this case.', cta: 'New production job', href: '/production/new' };
  }
  if (current === 'manufacturing') {
    return { title: 'Track manufacturing', description: 'Monitor stages, QC and ship date.', cta: 'Open production', href: '/production' };
  }
  if (current === 'insertion') {
    return { title: 'Schedule insertion', description: 'Book the delivery & fit appointment.', cta: 'Open calendar', href: '/appointments' };
  }
  if (current === 'review' || current === 'retention') {
    return { title: 'Schedule review', description: 'Book a follow-up to confirm outcomes.', cta: 'Open calendar', href: '/appointments' };
  }
  return null;
}

export default function SmartNextStep({ patientId, stages, currentStageId }: Props) {
  const navigate = useNavigate();
  const s = suggest(patientId, stages, currentStageId);
  if (!s) return null;
  return (
    <Card className="border-primary/40 bg-primary/5">
      <CardContent className="p-4 flex items-start gap-3">
        <div className="rounded-full bg-primary/15 p-2"><Sparkles className="h-4 w-4 text-primary" /></div>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold">{s.title}</p>
          <p className="text-xs text-muted-foreground mt-0.5">{s.description}</p>
        </div>
        <Button size="sm" onClick={() => navigate(s.href)} className="gap-1.5 shrink-0">
          {s.cta} <ArrowRight className="h-3.5 w-3.5" />
        </Button>
      </CardContent>
    </Card>
  );
}
