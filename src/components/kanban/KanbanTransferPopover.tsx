/**
 * KanbanTransferPopover — small `▸` action on each kanban card to either
 * Move (advance status) or Copy (record a derived-from link to a sibling
 * card across modules). The Move target list is supplied by the host board;
 * Copy is a free-form picker handled separately by the host (we just emit
 * the link via linkCards).
 */
import { useState } from 'react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ChevronRight, ArrowRight, Copy, History } from 'lucide-react';
import { toast } from 'sonner';
import { moveCard, EntityKind } from '@/lib/kanban-transfer';
import { Separator } from '@/components/ui/separator';

interface Column { id: string; title: string }

interface Props {
  kind: EntityKind;
  id: string;
  patientId?: string | null;
  currentStatus: string;
  columns: Column[];
  /** Status ids that always require a reason regardless of direction. */
  criticalStatuses?: string[];
  onMoved?: (next: string) => void;
  onOpenHistory?: () => void;
  onCopyClick?: () => void;
  disabled?: boolean;
}

export default function KanbanTransferPopover({
  kind, id, patientId, currentStatus, columns, criticalStatuses, onMoved, onOpenHistory, onCopyClick, disabled,
}: Props) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  const isCritical = (toStatus: string) => {
    const idxFrom = columns.findIndex(c => c.id === currentStatus);
    const idxTo = columns.findIndex(c => c.id === toStatus);
    const backward = idxFrom >= 0 && idxTo >= 0 && idxTo < idxFrom;
    return backward || (criticalStatuses || []).includes(toStatus);
  };

  const handleMove = async (toStatus: string) => {
    if (isCritical(toStatus) && reason.trim().length < 3) {
      toast.error('Reason required (3+ chars) for backward / critical moves');
      return;
    }
    setBusy(true);
    try {
      await moveCard({ kind, id, patientId, fromStatus: currentStatus, toStatus, reason: reason || undefined });
      toast.success(`Moved to ${columns.find(c => c.id === toStatus)?.title || toStatus}`);
      onMoved?.(toStatus);
      setOpen(false);
      setReason('');
    } catch (e: any) {
      toast.error(e.message || 'Move failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild onClick={(e) => e.stopPropagation()}>
        <Button
          variant="ghost"
          size="icon"
          className="h-6 w-6 shrink-0"
          aria-label="Transfer card"
          disabled={disabled}
        >
          <ChevronRight className="w-3.5 h-3.5" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-64 p-2" onClick={(e) => e.stopPropagation()}>
        <div className="text-[11px] font-semibold text-muted-foreground uppercase px-1 mb-1">Move to</div>
        <div className="flex flex-col gap-0.5">
          {columns.filter(c => c.id !== currentStatus).map(c => {
            const critical = isCritical(c.id);
            return (
              <Button
                key={c.id}
                variant="ghost"
                size="sm"
                className={`justify-start h-7 text-xs ${critical ? 'text-destructive' : ''}`}
                disabled={busy}
                onClick={() => handleMove(c.id)}
              >
                <ArrowRight className="w-3 h-3 mr-1.5" /> {c.title}
                {critical && <span className="ml-auto text-[9px] uppercase">reason*</span>}
              </Button>
            );
          })}
        </div>
        <Input
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="Reason (required for backward / critical)"
          className="mt-2 h-7 text-xs"
        />
        <Separator className="my-2" />
        <div className="flex flex-col gap-0.5">
          {onCopyClick && (
            <Button variant="ghost" size="sm" className="justify-start h-7 text-xs" onClick={() => { onCopyClick(); setOpen(false); }}>
              <Copy className="w-3 h-3 mr-1.5" /> Copy / link to another card
            </Button>
          )}
          {onOpenHistory && (
            <Button variant="ghost" size="sm" className="justify-start h-7 text-xs" onClick={() => { onOpenHistory(); setOpen(false); }}>
              <History className="w-3 h-3 mr-1.5" /> Show card history
            </Button>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
