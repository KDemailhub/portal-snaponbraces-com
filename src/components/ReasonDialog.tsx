/**
 * ReasonDialog — shared confirmation dialog used by every module to capture
 * a mandatory comment before performing a state transition (pause/cancel/void/etc).
 * The reason is forwarded to logStateChange() so it appears in the patient timeline,
 * audit log, and team notifications atomically.
 */
import { forwardRef, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  /** Quick-pick reasons shown as chips above the textarea */
  presetReasons?: string[];
  confirmLabel?: string;
  destructive?: boolean;
  /** Async callback receives the trimmed, validated reason. */
  onConfirm: (reason: string) => Promise<void> | void;
}

/**
 * forwardRef wrapper silences the "Function components cannot be given refs"
 * warning emitted when Radix Dialog machinery forwards an internal ref through
 * the tree. The ref is intentionally accepted-and-ignored — Radix Dialog Root
 * does not require a DOM ref for behavior.
 */
const ReasonDialog = forwardRef<HTMLDivElement, Props>(function ReasonDialog({
  open, onOpenChange, title, description, presetReasons,
  confirmLabel = 'Confirm', destructive, onConfirm,
}, _ref) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    const trimmed = reason.trim();
    if (trimmed.length < 3) {
      toast.error('Please enter a reason (3+ characters)');
      return;
    }
    setBusy(true);
    try {
      await onConfirm(trimmed);
      setReason('');
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!busy) onOpenChange(v); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        <div className="space-y-3">
          {presetReasons && presetReasons.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {presetReasons.map((r) => (
                <button
                  key={r} type="button"
                  onClick={() => setReason((cur) => cur ? `${cur} · ${r}` : r)}
                  className="text-xs px-2 py-1 rounded-md border border-border bg-muted/50 hover:bg-muted transition-colors"
                >
                  {r}
                </button>
              ))}
            </div>
          )}
          <div>
            <Label htmlFor="reason-text" className="text-xs">Reason (required, visible in timeline)</Label>
            <Textarea
              id="reason-text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Describe why this change is being made…"
              rows={4}
              autoFocus
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>Cancel</Button>
          <Button
            variant={destructive ? 'destructive' : 'default'}
            onClick={submit}
            disabled={busy || reason.trim().length < 3}
          >
            {busy && <Loader2 className="h-4 w-4 mr-1 animate-spin" />}
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
});

export default ReasonDialog;
