/**
 * AssignmentEditorDialog — edit ONE person's access in the place where its
 * consequence is visible.
 *
 * Two rules this screen exists to keep:
 *   1. The "projects granted" number is recomputed live from the same function
 *      the row-level rules use (assignment_grant_preview), so nobody saves
 *      blind.
 *   2. If the result grants ZERO projects, the refusal happens at the keystroke:
 *      the database raises ZERO_GRANT and the user must confirm "Save anyway?".
 *
 * Type/record matching is enforced in the database too — a clinic assignment
 * cannot point at a doctor record — the picker merely never offers the mismatch.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Loader2, TriangleAlert } from 'lucide-react';
import { toast } from 'sonner';
import { useSubmitGuard } from '@/lib/submit-guard';
import { SubmitButton } from '@/components/ui/submit-button';

const ASSIGNMENT_TYPES = ['clinic', 'lab', 'company', 'doctor', 'vendor'] as const;
type AType = (typeof ASSIGNMENT_TYPES)[number];

type Entity = { id: string; entity_name: string; entity_type: string };

export type AssignmentDraft = {
  assignment_id?: string | null;
  user_id: string;
  person_label: string;
  assignment_type?: string | null;
  assignment_entity_id?: string | null;
  expires_at?: string | null;
  is_primary?: boolean | null;
};

export default function AssignmentEditorDialog({
  orgId, draft, people = [], onClose, onSaved,
}: {
  orgId: string;
  draft: AssignmentDraft | null;
  /** Offered when adding a new assignment, so the person is chosen here too. */
  people?: Array<{ user_id: string; label: string }>;
  onClose: () => void;
  onSaved: (info: { projects_before: number; projects_after: number }) => void;
}) {
  const open = draft !== null;
  const [entities, setEntities] = useState<Entity[]>([]);
  const [type, setType] = useState<AType>('clinic');
  const [entityId, setEntityId] = useState('');
  const [expires, setExpires] = useState('');
  const [preview, setPreview] = useState<number | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [confirmZero, setConfirmZero] = useState(false);
  const [userId, setUserId] = useState('');
  const { busy, stage, run } = useSubmitGuard();

  useEffect(() => {
    if (!draft) return;
    setType((ASSIGNMENT_TYPES as readonly string[]).includes(draft.assignment_type ?? '') ? (draft.assignment_type as AType) : 'clinic');
    setEntityId(draft.assignment_entity_id ?? '');
    setExpires(draft.expires_at ? draft.expires_at.slice(0, 10) : '');
    setPreview(null);
    setConfirmZero(false);
    setUserId(draft.user_id);
  }, [draft]);

  useEffect(() => {
    if (!open) return;
    void (async () => {
      const { data } = await supabase
        .from('settings_entities')
        .select('id, entity_name, entity_type')
        .neq('is_deleted', true)
        .order('entity_name')
        .limit(500);
      setEntities((data as Entity[]) ?? []);
    })();
  }, [open]);

  const options = useMemo(
    () => entities.filter((e) => (e.entity_type || '').toLowerCase() === type),
    [entities, type],
  );

  // Live recompute: the whole point of editing access in context.
  const refresh = useCallback(async () => {
    if (!draft) return;
    setPreviewing(true);
    const { data, error } = await supabase.rpc('assignment_grant_preview', {
      _user: userId || draft.user_id,
      _type: entityId ? type : null,
      _value: entities.find((e) => e.id === entityId)?.entity_name ?? null,
      _entity_id: entityId || null,
    } as never);
    setPreviewing(false);
    if (error) { setPreview(null); return; }
    setPreview((data as number) ?? 0);
    setConfirmZero(false);
  }, [draft, entityId, type, entities, userId]);

  useEffect(() => { void refresh(); }, [refresh]);

  const save = () =>
    run(async () => {
      if (!draft) return;
      const { data, error } = await supabase.rpc('set_user_assignment', {
        _user: userId || draft.user_id,
        _type: type,
        _value: entities.find((e) => e.id === entityId)?.entity_name ?? null,
        _entity_id: entityId || null,
        _expires: expires ? new Date(`${expires}T23:59:59`).toISOString() : null,
        _is_primary: draft.is_primary ?? false,
        _assignment_id: draft.assignment_id ?? null,
        _reason: 'Edited in Organisation → Access',
        _allow_zero: confirmZero,
      } as never);
      if (error) {
        if (error.message.includes('ZERO_GRANT')) {
          setConfirmZero(true);
          toast.warning('This assignment grants access to 0 projects. Press Save anyway to continue.');
          return;
        }
        toast.error(error.message);
        return;
      }
      const res = data as { projects_before: number; projects_after: number };
      toast.success(`Saved — projects visible: ${res.projects_before} → ${res.projects_after}`);
      onSaved(res);
      onClose();
    });

  if (!draft) return null;

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{draft.assignment_id ? 'Edit assignment' : 'Add assignment'}</DialogTitle>
          <DialogDescription>{draft.person_label} — what this person is attached to decides which projects they see.</DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          {!draft.assignment_id && people.length > 0 && (
            <div className="space-y-1.5">
              <Label>Person</Label>
              <Select value={userId} onValueChange={setUserId}>
                <SelectTrigger><SelectValue placeholder="Pick a person" /></SelectTrigger>
                <SelectContent className="max-h-64">
                  {people.map((p) => <SelectItem key={p.user_id} value={p.user_id}>{p.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>Type</Label>
              <Select value={type} onValueChange={(v) => { setType(v as AType); setEntityId(''); }}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {ASSIGNMENT_TYPES.map((t) => <SelectItem key={t} value={t} className="capitalize">{t}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Expires (optional)</Label>
              <Input type="date" value={expires} onChange={(e) => setExpires(e.target.value)} />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label>{type} record</Label>
            <Select value={entityId} onValueChange={setEntityId}>
              <SelectTrigger><SelectValue placeholder={`Pick a ${type}`} /></SelectTrigger>
              <SelectContent className="max-h-64">
                {options.length === 0
                  ? <div className="px-3 py-2 text-sm text-muted-foreground">No {type} records exist yet</div>
                  : options.map((e) => <SelectItem key={e.id} value={e.id}>{e.entity_name}</SelectItem>)}
              </SelectContent>
            </Select>
            <p className="text-[11px] text-muted-foreground">Only {type} records are offered — a {type} assignment cannot point at another kind of record.</p>
          </div>

          <div className="flex items-center gap-2 text-sm">
            <span className="text-muted-foreground">Projects granted by this assignment:</span>
            {previewing
              ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
              : preview === null ? <span>—</span>
              : preview === 0
                ? <Badge variant="destructive" className="gap-1"><TriangleAlert className="h-3 w-3" />0</Badge>
                : <Badge variant="secondary">{preview}</Badge>}
          </div>

          {preview === 0 && entityId && (
            <Alert variant="destructive">
              <AlertDescription className="text-xs">
                This assignment grants access to 0 projects. Nothing is linked to that record yet, so this person will sign in and see nothing.
              </AlertDescription>
            </Alert>
          )}
          {confirmZero && (
            <Alert>
              <AlertDescription className="text-xs">Save anyway? The zero-project result will be recorded in the activity log.</AlertDescription>
            </Alert>
          )}
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <SubmitButton busy={busy} stage={stage} disabled={!entityId} onClick={save}>
            {confirmZero ? 'Save anyway' : 'Save assignment'}
          </SubmitButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
