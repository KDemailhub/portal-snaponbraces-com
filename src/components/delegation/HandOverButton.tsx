/**
 * HandOverButton — the single control for handing a piece of work to a person.
 *
 * Used for a task, a plan or a phase. It writes ONE kind of record
 * (public.delegations), so there is never a second "assignee" column to keep in
 * step. The database refuses the hand-over when the receiver cannot already see
 * the project; that refusal is shown to the user word for word, because the
 * remedy is to give them project access first — not to widen it silently here.
 */
import { useEffect, useState } from 'react';
import { Send, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter, DialogTrigger,
} from '@/components/ui/dialog';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { toast } from 'sonner';
import { useAuth } from '@/hooks/useAuth';
import { useRole } from '@/hooks/useRole';
import { usePermissions } from '@/hooks/usePermissions';
import { AssigneeOption, formatAssigneeLabel, loadAssignableProfiles } from '@/lib/assignee-options';
import { createDelegation, type DelegationEntity } from '@/lib/delegation';

interface Props {
  entityType: DelegationEntity;
  entityId: string;
  patientId: string;
  /** What the receiver will see named in their notification. */
  subject: string;
  className?: string;
  size?: 'sm' | 'icon' | 'default';
  onDone?: () => void;
}

export default function HandOverButton({
  entityType, entityId, patientId, subject, className, size = 'sm', onDone,
}: Props) {
  const { user } = useAuth();
  const { isAdmin } = useRole();
  const { can } = usePermissions();
  const allowed = isAdmin || can('delegation', 'assign');

  const [open, setOpen] = useState(false);
  const [people, setPeople] = useState<AssigneeOption[]>([]);
  const [assignee, setAssignee] = useState('');
  const [note, setNote] = useState('');
  const [due, setDue] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    loadAssignableProfiles(user?.id, isAdmin).then(setPeople).catch(() => setPeople([]));
  }, [open, user?.id, isAdmin]);

  if (!allowed) return null;

  const submit = async () => {
    if (!user || !assignee) return;
    setSaving(true);
    const { error } = await createDelegation({
      entityType,
      entityId,
      patientId,
      assignedBy: user.id,
      assignedTo: assignee,
      note: note.trim() || null,
      dueAt: due ? new Date(`${due}T09:00:00`).toISOString() : null,
      subject,
    });
    setSaving(false);
    if (error) {
      toast.error(error);
      return;
    }
    toast.success('Handed over — they have been told');
    setOpen(false);
    setAssignee(''); setNote(''); setDue('');
    onDone?.();
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="ghost" size={size} className={className} title="Hand this work to someone">
          <Send className="w-3 h-3" />
          {size !== 'icon' && <span className="ml-1 text-xs">Hand over</span>}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Hand over: {subject}</DialogTitle>
          <DialogDescription>
            They are told straight away and it appears on their plate. This does not give
            anyone access — the person must already be able to see this project.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1">
            <Label className="text-xs">Hand to</Label>
            <SearchableSelect
              value={assignee}
              onValueChange={setAssignee}
              placeholder="Choose a person"
              searchPlaceholder="Search people…"
              options={people.map((p) => ({ value: p.user_id, label: formatAssigneeLabel(p) }))}
            />
            {people.length === 0 && (
              <p className="text-xs text-muted-foreground">
                No one is set up to receive work yet. Add people in Workspace Setup first.
              </p>
            )}
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Due by (optional)</Label>
            <Input type="date" value={due} onChange={(e) => setDue(e.target.value)} className="h-9" />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Note (optional)</Label>
            <Textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3}
                      placeholder="What exactly do you need from them?" />
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
          <Button onClick={submit} disabled={!assignee || saving}>
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Hand over'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
