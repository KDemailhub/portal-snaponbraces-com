/**
 * New organisation — platform-admin only, guided in four steps:
 * 1 Who they are · 2 What they can use · 3 Billing details · 4 Owner and review.
 *
 * Saves in ONE call to public.create_organisation_guided: either the
 * organisation, its exact module set, its billing details and its owner are all
 * saved, or nothing is. Snapon Braces (Twigatech) stays the only Shop seller and
 * supplying lab; this organisation is a buyer unless chosen otherwise later.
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
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Plus } from 'lucide-react';
import { useNameCollision } from '@/lib/name-collision';
import NameCollisionNotice from '@/components/workspace/NameCollisionNotice';
import { BLUEPRINTS, KIND_LABEL, SETUP_MODULES, blueprintFor, validateSetup, type OrgKind } from '@/lib/org-blueprints';

type Person = { user_id: string; email: string | null; display_name: string | null };
const STEPS = ['Who they are', 'What they can use', 'Billing details', 'Owner and review'];

export function NewOrganisationDialog({ onCreated }: { onCreated?: (orgId?: string) => void }) {
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState(0);
  const [name, setName] = useState('');
  const [kind, setKind] = useState<OrgKind>('clinic');
  const [modules, setModules] = useState<string[]>(blueprintFor('clinic'));
  const [currency, setCurrency] = useState('');
  const [legalName, setLegalName] = useState('');
  const [address, setAddress] = useState('');
  const [taxId, setTaxId] = useState('');
  const [prefix, setPrefix] = useState('');
  const [ownerId, setOwnerId] = useState('');
  const [people, setPeople] = useState<Person[]>([]);
  const { busy, run } = useSubmitGuard();
  const { matches } = useNameCollision(name);

  useEffect(() => {
    if (!open) return;
    supabase.from('profiles').select('user_id, email, display_name').order('display_name').limit(500)
      .then(({ data }) => setPeople((data as Person[]) ?? []));
  }, [open]);

  const reset = () => {
    setStep(0); setName(''); setKind('clinic'); setModules(blueprintFor('clinic'));
    setCurrency(''); setLegalName(''); setAddress(''); setTaxId(''); setPrefix(''); setOwnerId('');
  };
  const pickKind = (k: OrgKind) => { setKind(k); setModules(blueprintFor(k)); };
  const toggle = (m: string) => setModules((s) => (s.includes(m) ? s.filter((x) => x !== m) : [...s, m]));
  const errors = validateSetup({ name, modules, currency, prefix });
  const billingComplete = legalName.trim() && address.trim() && prefix.trim();
  const owner = people.find((p) => p.user_id === ownerId);

  const submit = () =>
    run(async () => {
      try {
        const { data, error } = await supabase.rpc('create_organisation_guided', {
          _name: name, _kind: kind, _modules: modules,
          ...(ownerId ? { _owner_user_id: ownerId } : {}),
          _default_currency: currency || undefined, _legal_name: legalName || undefined,
          _billing_address: address || undefined, _tax_identifier: taxId || undefined,
          _invoice_prefix: prefix || undefined,
        });
        if (error) { toast.error(error.message); return; }
        const created = data as { id?: string; name?: string } | null;
        toast.success(`Organisation "${created?.name ?? name}" created`);
        setOpen(false); reset();
        onCreated?.(created?.id);
      } catch (e) {
        toast.error(e instanceof Error ? e.message : 'Could not create the organisation — nothing was saved.');
      }
    });

  const canNext = step === 0 ? !!name.trim() : step === 1 ? modules.length > 0 : true;

  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (!o) reset(); }}>
      <DialogTrigger asChild>
        <Button size="sm" className="gap-1"><Plus className="h-4 w-4" /> New organisation</Button>
      </DialogTrigger>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>New organisation</DialogTitle>
          <DialogDescription>Step {step + 1} of 4 — {STEPS[step]}. Nothing is saved until the last step.</DialogDescription>
        </DialogHeader>

        <ol className="flex gap-1 text-xs">
          {STEPS.map((s, i) => (
            <li key={s} className={`flex-1 rounded px-2 py-1 text-center ${i === step ? 'bg-primary text-primary-foreground' : i < step ? 'bg-muted text-foreground' : 'bg-muted/40 text-muted-foreground'}`}>{i + 1}. {s}</li>
          ))}
        </ol>

        {step === 0 && (
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="org-name">Name</Label>
              <Input id="org-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. The Esthetic Zone" />
            </div>
            <NameCollisionNotice matches={matches} />
            <div className="space-y-2">
              <Label>What kind of client is this?</Label>
              {(Object.keys(BLUEPRINTS) as OrgKind[]).map((k) => (
                <label key={k} className={`flex cursor-pointer items-center gap-2 rounded-md border p-2 text-sm ${kind === k ? 'border-primary bg-primary/5' : ''}`}>
                  <input type="radio" name="org-kind" checked={kind === k} onChange={() => pickKind(k)} />
                  {KIND_LABEL[k]}
                </label>
              ))}
              <p className="text-xs text-muted-foreground">The kind only pre-ticks a suggested set in the next step. You decide the final list.</p>
            </div>
          </div>
        )}

        {step === 1 && (
          <div className="space-y-2">
            <p className="text-sm text-muted-foreground">Only ticked parts appear for this organisation's people. Services and prices follow these choices.</p>
            <div className="grid gap-2 sm:grid-cols-2">
              {SETUP_MODULES.map((m) => (
                <label key={m.key} className="flex cursor-pointer items-start gap-2 rounded-md border p-2 text-sm">
                  <Checkbox checked={modules.includes(m.key)} onCheckedChange={() => toggle(m.key)} className="mt-0.5" />
                  <span><span className="font-medium">{m.label}</span>{m.hint && <span className="block text-xs text-muted-foreground">{m.hint}</span>}</span>
                </label>
              ))}
            </div>
            <Button variant="link" size="sm" className="px-0" onClick={() => setModules(blueprintFor(kind))}>Reset to suggested</Button>
          </div>
        )}

        {step === 2 && (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">
              These details print on bills <span className="font-medium">this organisation issues to its own patients</span>. Bills from Snapon Braces to this organisation use Twigatech's details, not these. You can leave this for later in Finance.
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5"><Label>Legal name</Label><Input value={legalName} onChange={(e) => setLegalName(e.target.value)} /></div>
              <div className="space-y-1.5"><Label>Tax number (GSTIN / TIN)</Label><Input value={taxId} onChange={(e) => setTaxId(e.target.value)} /></div>
              <div className="space-y-1.5"><Label>Patient price currency</Label><Input value={currency} maxLength={3} onChange={(e) => setCurrency(e.target.value.toUpperCase())} placeholder="USD, INR, TZS…" /></div>
              <div className="space-y-1.5"><Label>Bill number prefix</Label><Input value={prefix} maxLength={8} onChange={(e) => setPrefix(e.target.value.toUpperCase())} placeholder="e.g. TEZ" /></div>
            </div>
            <div className="space-y-1.5"><Label>Billing address</Label><Textarea rows={2} value={address} onChange={(e) => setAddress(e.target.value)} /></div>
          </div>
        )}

        {step === 3 && (
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label>Organisation owner</Label>
              <SearchableSelect value={ownerId} onValueChange={setOwnerId} placeholder="Choose a person (optional)" searchPlaceholder="Search people…"
                options={people.map((p) => ({ value: p.user_id, label: p.display_name || p.email || p.user_id, keywords: p.email ?? '' }))} />
              <p className="text-xs text-muted-foreground">The owner can invite their own people. Without one, only you can add people.</p>
            </div>
            <div className="rounded-md border bg-muted/40 p-3 text-xs space-y-1">
              <p className="font-medium text-foreground">Before you finish</p>
              <p>“{name.trim()}” — {KIND_LABEL[kind]}.</p>
              <p>Switched on: {SETUP_MODULES.filter((m) => modules.includes(m.key)).map((m) => m.label).join(', ') || 'nothing'}.</p>
              <p>Billing details: {billingComplete ? `${legalName.trim()}, prefix ${prefix.trim()}` : 'incomplete — its own patient bills stay blocked until filled in Finance'}.</p>
              <p>Buys aligner plans and Shop items from Snapon Braces (Twigatech Private Limited).</p>
              <p>Owner: {owner ? owner.display_name || owner.email : 'none yet'}.</p>
              <p>Prices: standard prices apply in its currency; set custom prices in Finance after saving.</p>
            </div>
            {errors.length > 0 && <ul className="text-sm text-destructive list-disc pl-5">{errors.map((e) => <li key={e}>{e}</li>)}</ul>}
          </div>
        )}

        <DialogFooter className="gap-2">
          {step > 0 ? <Button variant="outline" onClick={() => setStep(step - 1)}>Back</Button> : <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>}
          {step < 3
            ? <Button disabled={!canNext} onClick={() => setStep(step + 1)}>Next</Button>
            : <SubmitButton busy={busy} disabled={errors.length > 0} onClick={submit}>Create this organisation</SubmitButton>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
