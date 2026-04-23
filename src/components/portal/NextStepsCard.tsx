/**
 * NextStepsCard — patient-facing actionable prompts derived from current state.
 * Surfaces up to 4 cards: nearest unconfirmed/upcoming appointment, unsigned
 * consent, unpaid invoice, overdue aligner change.
 */
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Calendar, ClipboardCheck, Receipt, Smile, ArrowRight } from 'lucide-react';
import { format, parseISO, isAfter } from 'date-fns';

interface AlignerDue {
  treatment_id: string;
  aligner_number: number;
  due_date: string;
}

export interface NextStepsProps {
  appointments: Array<{ id: string; appointment_date: string; start_time: string; status: string; type: string; checked_in_at: string | null }>;
  consents: Array<{ id: string; status: string; template_name?: string }>;
  invoices: Array<{ id: string; status: string; balance_due: number | null; invoice_number: string | null; display_id: string | null }>;
  alignerDue?: AlignerDue | null;
  onNavigateTab: (tab: 'appointments' | 'consents' | 'invoices' | 'aligners') => void;
  onConfirmAligner?: (treatmentId: string, alignerNumber: number) => void;
  onReschedule?: (appointmentId: string) => void;
}

export default function NextStepsCard({
  appointments, consents, invoices, alignerDue,
  onNavigateTab, onConfirmAligner, onReschedule,
}: NextStepsProps) {
  const now = new Date();

  const nextAppt = appointments
    .filter((a) => ['pending_confirmation', 'scheduled', 'confirmed'].includes(a.status) && !a.checked_in_at)
    .filter((a) => {
      try { return isAfter(parseISO(`${a.appointment_date}T${a.start_time}`), now); } catch { return false; }
    })
    .sort((a, b) => `${a.appointment_date}T${a.start_time}`.localeCompare(`${b.appointment_date}T${b.start_time}`))[0];

  const unsigned = consents.find((c) => c.status === 'draft');
  const unpaid = invoices.find((i) => (i.balance_due ?? 0) > 0 && i.status !== 'draft');

  const items: Array<{ key: string; icon: typeof Calendar; title: string; body: string; cta: string; onClick: () => void; tone: string }> = [];

  if (alignerDue) {
    items.push({
      key: 'aligner',
      icon: Smile,
      title: `Time to switch to aligner #${alignerDue.aligner_number}`,
      body: `Due ${format(parseISO(alignerDue.due_date), 'dd MMM yyyy')}`,
      cta: 'I switched',
      onClick: () => onConfirmAligner
        ? onConfirmAligner(alignerDue.treatment_id, alignerDue.aligner_number)
        : onNavigateTab('aligners'),
      tone: 'border-amber-500/40 bg-amber-500/5',
    });
  }

  if (nextAppt) {
    const isPending = nextAppt.status === 'pending_confirmation';
    items.push({
      key: 'appt',
      icon: Calendar,
      title: isPending ? 'Appointment awaiting confirmation' : 'Upcoming appointment',
      body: `${format(parseISO(nextAppt.appointment_date), 'dd MMM yyyy')} at ${nextAppt.start_time?.substring(0,5)} • ${nextAppt.type}`,
      cta: onReschedule ? 'Reschedule' : 'View',
      onClick: () => onReschedule ? onReschedule(nextAppt.id) : onNavigateTab('appointments'),
      tone: 'border-primary/40 bg-primary/5',
    });
  }

  if (unsigned) {
    items.push({
      key: 'consent',
      icon: ClipboardCheck,
      title: 'Consent form to sign',
      body: unsigned.template_name || 'Please review and sign your consent form.',
      cta: 'Sign now',
      onClick: () => onNavigateTab('consents'),
      tone: 'border-blue-500/40 bg-blue-500/5',
    });
  }

  if (unpaid) {
    items.push({
      key: 'invoice',
      icon: Receipt,
      title: 'Outstanding payment',
      body: `${unpaid.invoice_number || unpaid.display_id || 'Invoice'} — balance ₹${(unpaid.balance_due || 0).toLocaleString()}`,
      cta: 'View invoice',
      onClick: () => onNavigateTab('invoices'),
      tone: 'border-destructive/40 bg-destructive/5',
    });
  }

  if (items.length === 0) return null;

  return (
    <div className="space-y-2">
      <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Next steps</p>
      <div className="grid gap-2 md:grid-cols-2">
        {items.slice(0, 4).map((it) => {
          const Icon = it.icon;
          return (
            <Card key={it.key} className={it.tone}>
              <CardContent className="p-3 flex items-start gap-3">
                <div className="w-8 h-8 rounded-md bg-background flex items-center justify-center shrink-0">
                  <Icon className="w-4 h-4 text-foreground" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium">{it.title}</p>
                  <p className="text-xs text-muted-foreground mt-0.5">{it.body}</p>
                </div>
                <Button size="sm" className="h-8 text-xs gap-1 shrink-0" onClick={it.onClick}>
                  {it.cta} <ArrowRight className="w-3 h-3" />
                </Button>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
