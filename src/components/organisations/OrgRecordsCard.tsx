/**
 * Records of one organisation — clinic, lab, doctor, company, vendor.
 *
 * An organisation owner/admin may ADD and RENAME records inside their own
 * organisation (the organisation is stamped by the database, never chosen).
 * DELETING a record stays a platform-admin decision because it cascades rate
 * cards and settlement terms — that is what the impact screen in Settings is
 * for. A brand-new record has no projects, so it grants nobody anything.
 */
import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { KindTag } from '@/components/ui/kind-tag';
import { ProvisionMemberDialog } from '@/components/organisations/ProvisionMemberDialog';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { SubmitButton } from '@/components/ui/submit-button';
import { useSubmitGuard } from '@/lib/submit-guard';
import { Check, Pencil, Plus, X } from 'lucide-react';
import { toast } from 'sonner';

const TYPES = ['clinic', 'lab', 'doctor', 'company', 'vendor'] as const;
type Rec = { id: string; entity_name: string; entity_type: string };

export default function OrgRecordsCard({ orgId, canManage }: { orgId: string; canManage: boolean }) {
  const [rows, setRows] = useState<Rec[]>([]);
  const [search, setSearch] = useState('');
  const [type, setType] = useState<(typeof TYPES)[number]>('doctor');
  const [name, setName] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [people, setPeople] = useState<Record<string, number>>({});
  const createGuard = useSubmitGuard();
  const renameGuard = useSubmitGuard();

  const load = useCallback(async () => {
    const { data } = await supabase
      .from('settings_entities')
      .select('id, entity_name, entity_type')
      .eq('org_id', orgId)
      .eq('is_deleted', false)
      .order('entity_type')
      .order('entity_name')
      .limit(500);
    const recs = (data ?? []) as Rec[];
    setRows(recs);

    // Who already has a login here — so nobody adds a second person by
    // guessing. Read-only; a refused read simply shows no figure.
    const ids = recs.map((r) => r.id);
    if (ids.length === 0) { setPeople({}); return; }
    const [ass, eu] = await Promise.all([
      supabase.from('user_assignments').select('user_id, assignment_entity_id').in('assignment_entity_id', ids).limit(2000),
      supabase.from('entity_users').select('user_id, entity_id').in('entity_id', ids).is('removed_at', null).limit(2000),
    ]);
    const per: Record<string, Set<string>> = {};
    ((ass.data as { user_id: string; assignment_entity_id: string | null }[] | null) ?? []).forEach((r) => {
      if (!r.assignment_entity_id) return;
      (per[r.assignment_entity_id] ??= new Set()).add(r.user_id);
    });
    ((eu.data as { user_id: string; entity_id: string }[] | null) ?? []).forEach((r) => {
      (per[r.entity_id] ??= new Set()).add(r.user_id);
    });
    setPeople(Object.fromEntries(Object.entries(per).map(([k, v]) => [k, v.size])));
  }, [orgId]);

  useEffect(() => { void load(); }, [load]);

  const create = () =>
    createGuard.run(async () => {
      const n = name.trim();
      if (!n) return;
      // Id generated here, not read back — the read rule cannot see a row inside
      // its own insert statement, so RETURNING would be refused for an owner.
      const id = crypto.randomUUID();
      const { error } = await supabase
        .from('settings_entities')
        .insert({ id, entity_name: n, entity_type: type, org_id: orgId });
      if (error) { toast.error(error.message); return; }
      const { error: cErr } = await supabase.rpc('ensure_entity_circle', { p_entity_id: id });
      if (cErr) toast.error(`Record created, but its Circle was not set up: ${cErr.message}`);
      setName('');
      toast.success(`${type} "${n}" added. It has no projects yet, so it grants nobody access on its own.`);
      await load();
    }).catch(() => { /* surfaced */ });

  const rename = (id: string) =>
    renameGuard.run(async () => {
      const n = editName.trim();
      if (!n) return;
      const { error } = await supabase.from('settings_entities').update({ entity_name: n }).eq('id', id);
      if (error) { toast.error(error.message); return; }
      setEditing(null);
      toast.success('Record renamed.');
      await load();
    }).catch(() => { /* surfaced */ });

  const shown = rows.filter((r) =>
    !search.trim() || `${r.entity_name} ${r.entity_type}`.toLowerCase().includes(search.trim().toLowerCase()));

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Records</CardTitle>
        <p className="text-sm text-muted-foreground">
          Clinics, labs, doctors, companies and vendors belonging to this organisation. Adding one creates its shared
          Circle automatically. Removing a record is a platform-admin action because rate cards and settlement terms
          hang off it.
        </p>
      </CardHeader>
      <CardContent className="space-y-4">
        {canManage && (
          <div className="flex flex-wrap items-end gap-2 rounded-md border p-3">
            <div className="w-40">
              <SearchableSelect
                value={type}
                onValueChange={(v) => setType(v as (typeof TYPES)[number])}
                options={TYPES.map((t) => ({ value: t, label: t }))}
                aria-label="Record type"
              />
            </div>
            <Input
              className="w-64"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={`New ${type} name`}
            />
            <SubmitButton busy={createGuard.busy} stage={createGuard.stage} disabled={!name.trim()} onClick={create}>
              <Plus className="mr-1 h-3.5 w-3.5" /> Add record
            </SubmitButton>
          </div>
        )}

        <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search records" className="max-w-sm" />

        <div className="divide-y rounded-md border">
          {shown.length === 0 ? (
            <p className="p-4 text-sm text-muted-foreground">No records match.</p>
          ) : shown.map((r) => (
            <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 p-2.5">
              <div className="flex min-w-0 items-center gap-2">
                {editing === r.id ? (
                  <Input value={editName} onChange={(e) => setEditName(e.target.value)} className="h-8 w-56" />
                ) : (
                  <span className="truncate text-sm">{r.entity_name}</span>
                )}
                <KindTag kind="record" subtype={r.entity_type} />
                <span className="text-[11px] text-muted-foreground">
                  {(people[r.id] ?? 0) === 0
                    ? 'nobody can sign in here yet'
                    : `${people[r.id]} ${people[r.id] === 1 ? 'person' : 'people'} with a login`}
                </span>
              </div>
              <div className="flex items-center gap-1">
                {canManage && (
                  <ProvisionMemberDialog
                    orgId={orgId}
                    onDone={() => void load()}
                    presetEntity={{ id: r.id, type: r.entity_type, name: r.entity_name }}
                    triggerLabel="Give this record a login"
                  />
                )}
                {canManage && (
                  editing === r.id ? (
                    <div className="flex items-center gap-1">
                      <SubmitButton size="sm" busy={renameGuard.busy} disabled={!editName.trim()} onClick={() => rename(r.id)}>
                        <Check className="h-3.5 w-3.5" />
                      </SubmitButton>
                      <Button size="sm" variant="ghost" onClick={() => setEditing(null)}><X className="h-3.5 w-3.5" /></Button>
                    </div>
                  ) : (
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-7 w-7"
                      title="Rename"
                      onClick={() => { setEditing(r.id); setEditName(r.entity_name); }}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                  )
                )}
              </div>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}
