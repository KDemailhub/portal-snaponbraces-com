/**
 * Who performed a procedure. Every path that marks a procedure completed asks
 * this first: if the person completing it is linked to exactly one clinician
 * record, that clinician is used; otherwise a picker opens. Never guessed.
 */
import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { SearchableSelect } from '@/components/ui/searchable-select';

type Pending = { resolve: (id: string | null) => void; procedureName?: string };
let open: ((p: Pending) => void) | null = null;

async function linkedClinician(userId: string): Promise<string | null> {
  const { data } = await supabase
    .from('entity_users')
    .select('entity_id, settings_entities!inner(entity_type, is_deleted)')
    .eq('user_id', userId)
    .is('removed_at', null)
    .eq('settings_entities.entity_type', 'doctor')
    .limit(5);
  const ids = Array.from(new Set((data ?? [])
    .filter((r: any) => r.settings_entities?.is_deleted !== true)
    .map((r: any) => r.entity_id as string)));
  return ids.length === 1 ? ids[0] : null;
}

/** Returns the clinician id, or null if the user cancelled. */
export async function ensurePerformer(userId: string, existing?: string | null, procedureName?: string): Promise<string | null> {
  if (existing) return existing;
  const linked = await linkedClinician(userId);
  if (linked) return linked;
  if (!open) return null;
  return new Promise((resolve) => open!({ resolve, procedureName }));
}

export function PerformerPickerHost() {
  const [pending, setPending] = useState<Pending | null>(null);
  const [options, setOptions] = useState<{ value: string; label: string }[]>([]);
  const [choice, setChoice] = useState('');

  useEffect(() => {
    open = (p) => { setChoice(''); setPending(p); };
    return () => { open = null; };
  }, []);

  useEffect(() => {
    if (!pending) return;
    supabase.from('settings_entities').select('id, entity_name')
      .eq('entity_type', 'doctor').eq('is_deleted', false).order('entity_name').limit(300)
      .then(({ data }) => setOptions((data ?? []).map((d: any) => ({ value: d.id, label: d.entity_name }))));
  }, [pending]);

  const finish = (id: string | null) => { pending?.resolve(id); setPending(null); };

  return (
    <Dialog open={!!pending} onOpenChange={(o) => { if (!o) finish(null); }}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Who performed this?</DialogTitle>
          <DialogDescription>
            {pending?.procedureName ? `${pending.procedureName} — ` : ''}pick the clinician who did the work. This is kept on the record.
          </DialogDescription>
        </DialogHeader>
        {options.length === 0 ? (
          <p className="text-xs text-muted-foreground">No clinicians set up yet. Add a doctor in Directory first.</p>
        ) : (
          <SearchableSelect value={choice} onValueChange={setChoice} options={options}
            placeholder="Select clinician" searchPlaceholder="Search clinicians…" className="h-9 text-sm" />
        )}
        <DialogFooter>
          <Button variant="ghost" size="sm" onClick={() => finish(null)}>Cancel</Button>
          <Button size="sm" disabled={!choice} onClick={() => finish(choice)}>Confirm</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
