import { useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { ArrowRight, ArrowLeft, AlertTriangle, Loader2 } from 'lucide-react';

interface StageTransitionDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  fromStage: string;
  toStage: string;
  direction: 'forward' | 'backward';
  jobDisplayId: string;
  onConfirm: (comment: string) => Promise<void>;
}

export default function StageTransitionDialog({
  open, onOpenChange, fromStage, toStage, direction, jobDisplayId, onConfirm,
}: StageTransitionDialogProps) {
  const [comment, setComment] = useState('');
  const [loading, setLoading] = useState(false);
  const isBackward = direction === 'backward';
  const minChars = isBackward ? 10 : 5;

  const handleConfirm = async () => {
    if (comment.trim().length < minChars) return;
    setLoading(true);
    try {
      await onConfirm(comment.trim());
      setComment('');
      onOpenChange(false);
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) setComment(''); onOpenChange(v); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className={`flex items-center gap-2 ${isBackward ? 'text-destructive' : ''}`}>
            {isBackward && <AlertTriangle className="w-5 h-5" />}
            {isBackward ? 'Send Back — Critical Action' : 'Move Forward'}
          </DialogTitle>
          <DialogDescription>
            {isBackward
              ? `You are sending job ${jobDisplayId} backward in the pipeline. This requires a reason.`
              : `Moving job ${jobDisplayId} to the next stage.`
            }
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          {/* Stage indicator */}
          <div className={`flex items-center justify-center gap-3 p-3 rounded-lg border ${isBackward ? 'border-destructive/30 bg-destructive/5' : 'border-border bg-muted/20'}`}>
            <Badge variant="outline" className="text-xs">{fromStage.replace(/_/g, ' ')}</Badge>
            {isBackward ? <ArrowLeft className="w-4 h-4 text-destructive" /> : <ArrowRight className="w-4 h-4 text-primary" />}
            <Badge variant={isBackward ? 'destructive' : 'default'} className="text-xs">{toStage.replace(/_/g, ' ')}</Badge>
          </div>

          {/* Comment field */}
          <div className="space-y-2">
            <Label className="text-sm font-medium">
              {isBackward ? 'Reason for sending back *' : 'Comment *'}
            </Label>
            <Textarea
              value={comment}
              onChange={e => setComment(e.target.value)}
              placeholder={isBackward ? 'Explain why this job needs to go back (min 10 chars)...' : 'Add a note for this transition (min 5 chars)...'}
              rows={3}
              autoFocus
            />
            <p className="text-[10px] text-muted-foreground">
              {comment.trim().length}/{minChars} min characters
            </p>
          </div>
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button
            variant={isBackward ? 'destructive' : 'default'}
            onClick={handleConfirm}
            disabled={loading || comment.trim().length < minChars}
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin mr-1" /> : null}
            {isBackward ? 'Confirm Send Back' : 'Confirm Move'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
