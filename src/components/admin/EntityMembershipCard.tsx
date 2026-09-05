/**
 * EntityMembershipCard — links app users to clinic / doctor / lab / company
 * records (`entity_users`).
 *
 * This membership is what makes the app multi-organisation: row-level rules for
 * the contribution ledger (rate cards, settlement terms, claims, credits) let a
 * person see only their own organisation's rows, and only a member flagged as
 * PRIMARY may set or change that organisation's rates. Without a membership a
 * non-admin user sees none of it — which is the safe default, not a bug.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { toast } from 'sonner';
import { Plus, Trash2, Users } from 'lucide-react';

type Member = { id: string; entity_id: string; user_id: string; role: string | null; is_primary: boolean | null };
type Entity = { id: string; entity_name: string; entity_type: string | null; org_id: string | null };
type Person = { user_id: string; display_name: string | null; email: string | null };

// These must match what the database accepts for entity_users.role — the older
// list (primary_contact / staff / accounts) was rejected outright, so linking a
// person from this screen always failed.
const MEMBER_ROLES = ['owner', 'admin', 'manager', 'member', 'viewer'];

export default function EntityMembershipCard() {
  const [members, setMembers] = useState<Member[]>([]);
  const [entities, setEntities] = useState<Entity[]>([]);
  const [people, setPeople] = useState<Person[]>([]);
  const [entityId, setEntityId] = useState('');
  const [userId, setUserId] = useState('');
  const [memberRole, setMemberRole] = useState('member');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    const [m, e, p] = await Promise.all([
      supabase.from('entity_users').select('id, entity_id, user_id, role, is_primary').is('removed_at', null).limit(2000),
      supabase
        .from('settings_entities')
        .select('id, entity_name, entity_type, org_id')
        .eq('is_deleted', false)
        .in('entity_type', ['clinic', 'doctor', 'lab', 'company', 'vendor'])
        .order('entity_name')
        .limit(2000),
      supabase.from('profiles_directory_admin').select('user_id, display_name, email').limit(2000),
    ]);
    if (m.error) toast.error(m.error.message);
    setMembers((m.data as Member[]) ?? []);
    setEntities((e.data as Entity[]) ?? []);
    setPeople((p.data as Person[]) ?? []);
    setLoading(false);
  }, []);

  useEffect(() => { void load(); }, [load]);

  const entityLabel = useCallback(
    (id: string) => {
      const x = entities.find((v) => v.id === id);
      return x ? `${x.entity_name} · ${x.entity_type}` : 'Unknown record';
    },
    [entities],
  );
  const personLabel = useCallback(
    (id: string) => {
      const x = people.find((v) => v.user_id === id);
      return x?.display_name || x?.email || id.slice(0, 8);
    },
    [people],
  );

  const rows = useMemo(
    () => [...members].sort((a, b) => entityLabel(a.entity_id).localeCompare(entityLabel(b.entity_id))),
    [members, entityLabel],
  );

  async function add() {
    if (!entityId || !userId) return toast.error('Pick both a record and a person');
    if (members.some((m) => m.entity_id === entityId && m.user_id === userId))
      return toast.error('That person is already linked to this record');
    setBusy(true);
    const { error } = await supabase.from('entity_users').insert({
      entity_id: entityId,
      user_id: userId,
      role: memberRole,
      is_primary: memberRole === 'owner',
    });
    setBusy(false);
    if (error) return toast.error(error.message);
    toast.success('Member linked');
    setUserId('');
    void load();
  }

  async function togglePrimary(m: Member) {
    setBusy(true);
    const { error } = await supabase.from('entity_users').update({ is_primary: !m.is_primary }).eq('id', m.id);
    setBusy(false);
    if (error) return toast.error(error.message);
    toast.success(m.is_primary ? 'Primary contact removed' : 'Marked as primary contact — can now set rates');
    void load();
  }

  async function remove(m: Member) {
    setBusy(true);
    const { error } = await supabase.from('entity_users').delete().eq('id', m.id);
    setBusy(false);
    if (error) return toast.error(error.message);
    toast.success('Member unlinked');
    void load();
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base flex items-center gap-2">
          <Users className="h-4 w-4" /> Organisation membership ({members.length})
        </CardTitle>
        <p className="text-sm text-muted-foreground">
          Decides what each signed-in person can see across organisations. A primary contact may also set that
          organisation&apos;s rate cards and settlement terms.
        </p>
        <p className="text-xs text-muted-foreground">
          If the record has a Circle of its own, linking someone here also adds them to it, and unlinking removes them
          again. That affects shared tools and knowledge documents only — never projects, and never their login or role.
        </p>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto_auto]">
          <SearchableSelect
            value={entityId}
            onValueChange={setEntityId}
            options={entities.map((e) => ({
              value: e.id,
              label: e.entity_name,
              hint: e.entity_type ?? undefined,
              keywords: e.entity_type ?? '',
            }))}
            placeholder="Clinic / doctor / lab / company"
            searchPlaceholder="Search records…"
          />
          <SearchableSelect
            value={userId}
            onValueChange={setUserId}
            options={people.map((p) => ({
              value: p.user_id,
              label: p.display_name || p.email || p.user_id.slice(0, 8),
              keywords: p.email ?? '',
            }))}
            placeholder="Person"
            searchPlaceholder="Search people…"
          />

          <Select value={memberRole} onValueChange={setMemberRole}>
            <SelectTrigger className="min-w-[10rem]"><SelectValue /></SelectTrigger>
            <SelectContent>
              {MEMBER_ROLES.map((r) => (
                <SelectItem key={r} value={r}>{r.replace('_', ' ')}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button onClick={() => void add()} disabled={busy} className="gap-1">
            <Plus className="h-4 w-4" /> Link
          </Button>
        </div>

        <div className="overflow-x-auto">
          {loading ? (
            <p className="text-sm text-muted-foreground py-4">Loading…</p>
          ) : rows.length === 0 ? (
            <p className="text-sm text-muted-foreground py-4">
              No memberships yet. Only administrators and internal accounts staff can see ledger data until you
              link people here.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Record</TableHead>
                  <TableHead>Person</TableHead>
                  <TableHead>Member role</TableHead>
                  <TableHead>Primary</TableHead>
                  <TableHead className="text-right">Remove</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((m) => (
                  <TableRow key={m.id}>
                    <TableCell className="font-medium">{entityLabel(m.entity_id)}</TableCell>
                    <TableCell>{personLabel(m.user_id)}</TableCell>
                    <TableCell>
                      <Badge variant="secondary">{(m.role || 'member').replace('_', ' ')}</Badge>
                    </TableCell>
                    <TableCell>
                      <Switch
                        checked={!!m.is_primary}
                        onCheckedChange={() => void togglePrimary(m)}
                        aria-label="Primary contact"
                      />
                    </TableCell>
                    <TableCell className="text-right">
                      <Button size="icon" variant="ghost" onClick={() => void remove(m)} aria-label="Unlink member">
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
