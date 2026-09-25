/**
 * ProcedureTaskButton — turns a procedure into a piece of follow-up work on the
 * same project.
 *
 * It writes an ordinary project task (public.tasks), so the existing rules apply
 * unchanged: the person creating it must be able to see the project, and so must
 * anyone it is pointed at. Nothing here widens access; when the database refuses,
 * the refusal is shown as-is because the remedy is project access, not a louder
 * button.
 */
import { useEffect, useState } from 'react';
import { ListPlus, Loader2 } from 'lucide-react';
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
import { AssigneeOption, formatAssigneeLabel, loadAssignableProfiles } from '@/lib/assignee-options';
import { insertTask } from '@/services/patients';

interface Props {
  patientId: string;
  procedureName: string;
  className?: string;
  onCreated?: () => void;
}

export default function ProcedureTaskButton({ patientId, procedureName, className, onCreated }: Props) {
  const { user } = useAuth();
  const { isAdmin } = useRole();

  const [open, setOpen] = useState(false);
  const [people, setPeople] = useState<AssigneeOption[]>([]);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [assignee, setAssignee] = useState('');
  const [due, setDue] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setTitle(`Follow up: ${procedureName}`);
    loadAssignableProfiles(user?.id, isAdmin).then(setPeople).catch(() => setPeople([]));
  }, [open, user?.id, isAdmin, procedureName]);

  const submit = async () => {
    if (!user || !title.trim()) return;
    setSaving(true);
    const { data, error } = await insertTask({
      patient_id: patientId,
      title: title.trim(),
      description: description.trim() || '',
      assigned_to: assignee || null,
      due_date: due || null,
      status: 'pending',
      created_by: user.id,
    } as never);
    setSaving(false);
    if (error) { toast.error(`Could not create the task: ${error.message}`); return; }
    if (!data) {
      toast.error('The task was not created. Either you or that person cannot see this project.');
      return;
    }
    toast.success(assignee ? 'Task created and assigned' : 'Task created');
    setOpen(false);
    setDescription(''); setAssignee(''); setDue('');
    onCreated?.();
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="ghost" size="sm" className={className} title="Create follow-up work for this procedure">
          <ListPlus className="w-3 h-3" />
          <span className="ml-1 text-xs">Create task</span>
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Follow-up work</DialogTitle>
          <DialogDescription>
            This is added to the project's work list. Pointing it at someone does not give
            them access — they must already be able to see this project.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1">
            <Label className="text-xs">What needs doing</Label>
            <Input value={title} onChange={(e) => setTitle(e.target.value)} className="h-9" />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">For whom (optional)</Label>
            <SearchableSelect
              value={assignee}
              onValueChange={setAssignee}
              placeholder="Leave open for the team"
              searchPlaceholder="Search people…"
              options={people.map((p) => ({ value: p.user_id, label: formatAssigneeLabel(p) }))}
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Due by (optional)</Label>
            <Input type="date" value={due} onChange={(e) => setDue(e.target.value)} className="h-9" />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Details (optional)</Label>
            <Textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={3} />
          </div>
        </div>
        <DialogFooter className="flex-col gap-2 sm:flex-row">
          <Button variant="ghost" onClick={() => setOpen(false)} disabled={saving}>Cancel</Button>
          <Button onClick={submit} disabled={saving || !title.trim()}>
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Create task'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
