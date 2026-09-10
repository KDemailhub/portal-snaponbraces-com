/**
 * InlineEntityCreate — admin-only "+ New" affordance for the
 * settings_entities directory. Used inside CaseSubmission so admins can
 * add a missing Doctor / Clinic / Lab / Company without leaving the form.
 *
 * Calls onCreated(name) after a successful insert so the caller can both
 * select the new value and refresh its local list.
 */
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Plus } from 'lucide-react';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from '@/components/ui/dialog';
import { supabase } from '@/integrations/supabase/client';
import { useRole } from '@/hooks/useRole';
import { toast } from 'sonner';
import { useNameCollision } from '@/lib/name-collision';
import NameCollisionNotice from '@/components/workspace/NameCollisionNotice';

interface Props {
  entityType: 'doctor' | 'clinic' | 'lab' | 'company';
  onCreated: (name: string) => void;
}

const LABELS: Record<Props['entityType'], string> = {
  doctor: 'Doctor', clinic: 'Clinic', lab: 'Lab', company: 'Company',
};

export default function InlineEntityCreate({ entityType, onCreated }: Props) {
  const { isAdmin } = useRole();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [city, setCity] = useState('');
  const [saving, setSaving] = useState(false);
  const { matches } = useNameCollision(name);

  if (!isAdmin) return null;

  const submit = async () => {
    const trimmed = name.trim();
    if (!trimmed) { toast.error('Name is required'); return; }
    setSaving(true);
    const { error } = await supabase.from('settings_entities').insert({
      entity_name: trimmed, entity_type: entityType,
      email: email.trim() || null,
      phone: phone.trim() || null,
      city: city.trim() || null,
    });
    setSaving(false);
    if (error) { toast.error(`Failed: ${error.message}`); return; }
    toast.success(`${LABELS[entityType]} added`);
    onCreated(trimmed);
    setOpen(false);
    setName(''); setEmail(''); setPhone(''); setCity('');
  };

  return (
    <>
      <Button
        type="button" variant="ghost" size="sm"
        className="h-7 text-[10px] text-primary gap-1 px-2"
        onClick={() => setOpen(true)}
      >
        <Plus className="w-3 h-3" /> New {LABELS[entityType]}
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader><DialogTitle>Add {LABELS[entityType]}</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <Label className="text-xs">Name *</Label>
              <Input value={name} onChange={e => setName(e.target.value)} autoFocus
                placeholder={`e.g. ${entityType === 'doctor' ? 'Dr. Sharma' : entityType === 'clinic' ? 'Smile Dental' : entityType === 'lab' ? 'Acme Lab' : 'Acme Pvt Ltd'}`} />
            </div>
            <NameCollisionNotice matches={matches} />
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <Label className="text-xs">Email</Label>
                <Input value={email} onChange={e => setEmail(e.target.value)} type="email" />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Phone</Label>
                <Input value={phone} onChange={e => setPhone(e.target.value)} />
              </div>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">City</Label>
              <Input value={city} onChange={e => setCity(e.target.value)} />
            </div>
          </div>
          {/* Before you finish — says plainly what this object is and is not. */}
          {name.trim() && (
            <div className="rounded-md border bg-muted/40 p-3 text-xs space-y-1">
              <p className="font-medium text-foreground">Before you finish</p>
              <p>
                You are creating a <span className="font-medium">{LABELS[entityType].toLowerCase()} record</span>{' '}
                called “{name.trim()}” — a place work is filed against.
              </p>
              <p>
                It is not a login and not an organisation. To let someone sign in for this record, use “Add a person”
                in Workspace Setup and link them to it.
              </p>
            </div>
          )}

          <DialogFooter>
            <Button variant="ghost" size="sm" onClick={() => setOpen(false)}>Cancel</Button>
            <Button size="sm" onClick={submit} disabled={saving || !name.trim()}>
              {saving ? 'Adding…' : `Create this ${LABELS[entityType].toLowerCase()}`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
