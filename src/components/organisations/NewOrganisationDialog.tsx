/**
 * New organisation — platform-admin only.
 *
 * Writes through public.create_organisation, which refuses non-admin callers,
 * writes an EXPLICIT module set for the chosen kind (a new organisation never
 * inherits the default tenant's modules) and appoints the nominated person as
 * that organisation's owner. The org owner may then invite members and viewers
 * into their own organisation; elevated roles still need platform approval.
 */
import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { SubmitButton } from '@/components/ui/submit-button';
import { useSubmitGuard } from '@/lib/submit-guard';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Plus } from 'lucide-react';
import { useNameCollision } from '@/lib/name-collision';
import NameCollisionNotice from '@/components/workspace/NameCollisionNotice';

type Person = { user_id: string; email: string | null; display_name: string | null };

export function NewOrganisationDialog({ onCreated }: { onCreated?: (orgId?: string) => void }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [kind, setKind] = useState('clinic');
  const [ownerId, setOwnerId] = useState('');
  const [people, setPeople] = useState<Person[]>([]);
  const { busy, run } = useSubmitGuard();
  // Warns when a record or another organisation already carries this name.
  const { matches } = useNameCollision(name);

  useEffect(() => {
    if (!open) return;
    supabase
      .from('profiles')
      .select('user_id, email, display_name')
      .order('display_name')
      .limit(500)
      .then(({ data }) => setPeople((data as Person[]) ?? []));
  }, [open]);

  /**
   * Close and reset ONLY on success. A refused create (duplicate name, caller
   * not a platform admin) keeps the dialog open with what was typed still in
   * it, shows the database's own words, and re-enables the button — the guard's
   * `finally` does that for every outcome, including a thrown failure.
   */
  const submit = () =>
    run(async () => {
      try {
        const { data, error } = await supabase.rpc('create_organisation', {
          _name: name,
          _kind: kind,
          ...(ownerId ? { _owner_user_id: ownerId } : {}),
        });
        if (error) {
          toast.error(error.message);
          return;
        }
        const created = data as { id?: string; name?: string } | null;
        toast.success(`Organisation "${created?.name ?? name}" created — next: name its owner`);
        setOpen(false);
        setName('');
        setOwnerId('');
        onCreated?.(created?.id);
      } catch (e) {
        toast.error(e instanceof Error ? e.message : 'Could not create the organisation — nothing was saved.');
      }
    });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" className="gap-1">
          <Plus className="h-4 w-4" /> New organisation
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New organisation</DialogTitle>
          <DialogDescription>
            A conservative module set is switched on for the kind you pick. The organisation owner can then invite
            members and viewers into it.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="org-name">Name</Label>
            <Input id="org-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Elite Dental Care" />
          </div>

          <NameCollisionNotice matches={matches} />

          <div className="space-y-1.5">
            <Label>Kind</Label>
            <Select value={kind} onValueChange={setKind}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {/* "Clinic + Lab" removed: the database only stores platform/clinic/lab/company,
                    so that choice could never save. Company/distributor awaits a database fix. */}
                <SelectItem value="clinic">Clinic (treats patients)</SelectItem>
                <SelectItem value="lab">Lab (makes or plans aligners, sells to clinics)</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label>Organisation owner</Label>
            <SearchableSelect
              value={ownerId}
              onValueChange={setOwnerId}
              placeholder="Choose a person (optional)"
              searchPlaceholder="Search people…"
              options={people.map((p) => ({ value: p.user_id, label: p.display_name || p.email || p.user_id, keywords: p.email ?? '' }))}
            />
            <p className="text-xs text-muted-foreground">
              Leave empty to create the organisation without an owner — nobody but a platform admin will be able to
              invite people into it until an owner is appointed.
            </p>
          </div>
        </div>

        {/* Before you finish — plain language, same shape as Add a person. */}
        {name.trim() && (
          <div className="rounded-md border bg-muted/40 p-3 text-xs space-y-1">
            <p className="font-medium text-foreground">Before you finish</p>
            <p>
              You are creating an <span className="font-medium">organisation</span> called “{name.trim()}”
              {kind === 'clinic_lab' ? ' (clinic + lab)' : kind === 'lab' ? ' (lab)' : ' (clinic)'} — a separate
              workspace that can have its own people.
            </p>
            <p>
              {ownerId
                ? `${people.find((p) => p.user_id === ownerId)?.display_name
                    || people.find((p) => p.user_id === ownerId)?.email
                    || 'The selected person'} will be its owner and can invite people into it.`
                : 'No owner yet — until you name one, only a platform admin can add people to it.'}
            </p>
            <p>
              This is not a clinic, lab or doctor record, and it does not give anyone access to cases on its own.
              Cases follow the record a person is linked to.
            </p>
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
          <SubmitButton busy={busy} disabled={!name.trim()} onClick={submit}>Create this organisation</SubmitButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
