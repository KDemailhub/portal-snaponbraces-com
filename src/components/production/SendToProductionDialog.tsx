/**
 * SendToProductionDialog — confirms handoff from an approved plan to production.
 * For aligner-type plans, captures distinct upper/lower aligner counts so the
 * production job and downstream aligner tracking stay accurate.
 */
import { useState } from 'react';
import { useNavigate } from '@/lib/router-compat';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Factory, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { sendPlanToProduction, emitDomainEvent } from '@/lib/production-jobs';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  planId: string;
  phaseId: string | null;
  patientId: string;
  planName: string;
  createdBy: string;
  /** If true, show upper/lower aligner inputs */
  isAlignerPlan?: boolean;
  defaultUpper?: number;
  defaultLower?: number;
}

export default function SendToProductionDialog({
  open, onOpenChange, planId, phaseId, patientId, planName, createdBy,
  isAlignerPlan = false, defaultUpper = 14, defaultLower = 14,
}: Props) {
  const navigate = useNavigate();
  const [upper, setUpper] = useState<number>(defaultUpper);
  const [lower, setLower] = useState<number>(defaultLower);
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleConfirm = async () => {
    setSubmitting(true);
    try {
      const arch = isAlignerPlan
        ? (upper > 0 && lower > 0 ? 'both' : upper > 0 ? 'upper' : 'lower')
        : 'both';
      const res = await sendPlanToProduction({
        planId, phaseId, patientId,
        jobType: planName,
        clinicalNotes: notes || null,
        archScope: arch,
        upperAlignerCount: isAlignerPlan ? upper : null,
        lowerAlignerCount: isAlignerPlan ? lower : null,
        createdBy,
      });
      if (res.created) {
        toast.success('Production job created');
        await emitDomainEvent('production_job.created', 'production_job', res.jobId, patientId, {
          plan_id: planId, phase_id: phaseId,
          upper_aligner_count: isAlignerPlan ? upper : null,
          lower_aligner_count: isAlignerPlan ? lower : null,
        });
      } else {
        toast.info('Production job already exists for this plan');
      }
      onOpenChange(false);
      navigate(`/production/job/${res.jobId}`);
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'Failed to send to production');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Factory className="w-4 h-4" /> Send to production
          </DialogTitle>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <div className="text-xs text-muted-foreground">
            Plan: <span className="font-medium text-foreground">{planName}</span>
          </div>
          {isAlignerPlan && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label className="text-xs">Upper aligners</Label>
                <Input type="number" min={0} max={99} value={upper}
                  onChange={e => setUpper(parseInt(e.target.value) || 0)} className="mt-1 h-9" />
              </div>
              <div>
                <Label className="text-xs">Lower aligners</Label>
                <Input type="number" min={0} max={99} value={lower}
                  onChange={e => setLower(parseInt(e.target.value) || 0)} className="mt-1 h-9" />
              </div>
            </div>
          )}
          <div>
            <Label className="text-xs">Notes for production team (optional)</Label>
            <Textarea rows={3} value={notes} onChange={e => setNotes(e.target.value)}
              placeholder="Material preference, due date hints, attachments..." className="mt-1" />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={submitting}>Cancel</Button>
          <Button onClick={handleConfirm} disabled={submitting}>
            {submitting ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : <Factory className="w-4 h-4 mr-1" />}
            Send to production
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
