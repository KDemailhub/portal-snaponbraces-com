/**
 * RequestProductionFromReport — clinic/doctor CTA shown on a finalized report/plan.
 * Gated by `production.approve.report` permission. On click, creates a
 * case_request + journey_step and notifies all admins. Admin can then choose
 * in-house or outsource via the unified LotsTracker.
 */
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { toast } from '@/hooks/use-toast';
import { CheckCircle2 } from 'lucide-react';
import { requestProductionFromReport, createDeviceLot } from '@/services/device-lots';
import Can from '@/components/Can';

interface Props {
  patientId: string;
  planId?: string;
  /** Default device hint (e.g. plan name "Crown 22") */
  defaultDeviceType?: string;
  /** Optional render override; default = primary button */
  className?: string;
}

export default function RequestProductionFromReport({ patientId, planId, defaultDeviceType, className }: Props) {
  const [open, setOpen] = useState(false);
  const [deviceType, setDeviceType] = useState(defaultDeviceType || 'crown');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async () => {
    if (!deviceType.trim()) {
      toast({ title: 'Device type required', variant: 'destructive' });
      return;
    }
    setSubmitting(true);
    try {
      // Create both: a case_request (for admin journey/inbox) and a device_lot
      // (so the admin can immediately decide in-house/outsource on the patient page).
      await requestProductionFromReport({
        patient_id: patientId,
        plan_id: planId,
        device_type: deviceType.trim(),
        notes: notes || undefined,
      });
      await createDeviceLot({
        patient_id: patientId,
        device_type: deviceType.trim(),
        approval_required: true,
        notes: notes || `Approved from report${planId ? ` (plan ${planId.slice(0, 8)})` : ''}`,
      });
      toast({
        title: 'Production requested',
        description: 'Admin has been notified to start fabrication.',
      });
      setOpen(false);
      setNotes('');
    } catch (e: any) {
      toast({ title: 'Failed', description: e.message, variant: 'destructive' });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Can module="production" action="approve" resource="report">
      <Button
        size="sm"
        className={className}
        onClick={() => setOpen(true)}
      >
        <CheckCircle2 className="h-4 w-4 mr-1" />
        Approve & request production
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Request production</DialogTitle>
            <DialogDescription>
              Approve this report and notify the admin to start fabrication. They
              will choose in-house or outsource and keep you informed.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div>
              <Label className="text-xs">Device type *</Label>
              <Input
                value={deviceType}
                onChange={(e) => setDeviceType(e.target.value)}
                placeholder="e.g. crown, retainer, splint"
              />
            </div>
            <div>
              <Label className="text-xs">Notes for admin</Label>
              <Textarea
                rows={3}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Special instructions, urgency, shade, etc."
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setOpen(false)} disabled={submitting}>Cancel</Button>
            <Button onClick={handleSubmit} disabled={submitting}>
              {submitting ? 'Submitting…' : 'Submit request'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Can>
  );
}
