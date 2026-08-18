/**
 * SetupStepper — Organisation → Owner → People → Access → Modules, with each
 * step marked from REAL data rather than from a wizard's memory.
 *
 * Read-only: it counts what exists (organisations, owner memberships, member
 * memberships, assignments, module rows) and says which organisations are still
 * missing a step. A step is "done" only when EVERY organisation you can
 * administer satisfies it — an aggregate that hides a half-finished tenant would
 * be worse than no stepper at all.
 *
 * Step 4 (Access) deliberately asks the DATABASE, via assignment_grant_preview,
 * whether an assignment actually resolves to projects. That is the same function
 * the assignment editor previews with and the same rule set_user_assignment
 * refuses zero against, so "Access done" cannot disagree with the zero-access
 * panel or the zero-grant warning. An assignment row that grants nothing does
 * not complete this step.
 */
import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Check, Circle, ChevronRight } from 'lucide-react';

type Step = { n: number; label: string; tab: string; done: boolean; detail: string };

export default function SetupStepper({
  visibleOrgIds,
  onGo,
}: {
  /** Organisations the viewer may administer; empty means "not scoped yet". */
  visibleOrgIds: string[];
  onGo: (tab: string) => void;
}) {
  const [steps, setSteps] = useState<Step[] | null>(null);

  const key = visibleOrgIds.slice().sort().join(',');

  const load = useCallback(async () => {
    const [orgsRes, membersRes, modulesRes, assignRes] = await Promise.all([
      supabase.from('organisations').select('id, name').order('name').limit(200),
      supabase.from('entity_users').select('org_id, user_id, role').limit(2000),
      supabase.from('org_modules').select('org_id, enabled').limit(2000),
      supabase.from('user_assignments').select('user_id, assignment_type, assignment_value, assignment_entity_id').limit(2000),
    ]);

    const scope = new Set(visibleOrgIds);
    const orgs = ((orgsRes.data as { id: string; name: string }[]) ?? []).filter(
      (o) => scope.size === 0 || scope.has(o.id)
    );
    const members = (membersRes.data as { org_id: string | null; user_id: string; role: string | null }[]) ?? [];
    const modules = (modulesRes.data as { org_id: string; enabled: boolean }[]) ?? [];
    type A = { user_id: string; assignment_type: string | null; assignment_value: string | null; assignment_entity_id: string | null };
    const assignments = (assignRes.data as A[]) ?? [];

    // One preview per distinct (type, record) pair — the same count the editor
    // shows and the database enforces. Only pairs that grant >0 projects count.
    const pairKey = (a: A) => `${a.assignment_type ?? ''}|${a.assignment_entity_id ?? a.assignment_value ?? ''}`;
    const pairs = new Map<string, A>();
    for (const a of assignments) if (!pairs.has(pairKey(a))) pairs.set(pairKey(a), a);
    const granting = new Set<string>();
    await Promise.all(
      [...pairs.entries()].slice(0, 200).map(async ([k, a]) => {
        const { data, error } = await supabase.rpc('assignment_grant_preview', {
          _user: a.user_id,
          _type: a.assignment_type,
          _value: a.assignment_value,
          _entity_id: a.assignment_entity_id,
        } as never);
        // A refused preview must never be reported as progress.
        if (!error && ((data as number) ?? 0) > 0) granting.add(k);
      }),
    );
    const assigned = new Set(assignments.filter((a) => granting.has(pairKey(a))).map((a) => a.user_id));

    const missing = (pred: (orgId: string) => boolean) => orgs.filter((o) => !pred(o.id)).map((o) => o.name);
    const membersOf = (orgId: string) => members.filter((m) => m.org_id === orgId);

    const hasOwner = (orgId: string) => membersOf(orgId).some((m) => m.role === 'owner');
    const hasPeople = (orgId: string) => membersOf(orgId).length > 1;
    const hasAccess = (orgId: string) => membersOf(orgId).some((m) => assigned.has(m.user_id));
    const hasModules = (orgId: string) => modules.some((m) => m.org_id === orgId);

    const phrase = (names: string[]) =>
      names.length === 0
        ? 'every organisation'
        : `missing on ${names.slice(0, 2).join(', ')}${names.length > 2 ? ` +${names.length - 2} more` : ''}`;

    const owners = missing(hasOwner);
    const people = missing(hasPeople);
    const access = missing(hasAccess);
    const mods = missing(hasModules);

    setSteps([
      {
        n: 1, label: 'Organisation', tab: 'organisations', done: orgs.length > 0,
        detail: orgs.length > 0 ? `${orgs.length} organisation${orgs.length === 1 ? '' : 's'}` : 'none yet',
      },
      { n: 2, label: 'Owner', tab: 'organisations', done: orgs.length > 0 && owners.length === 0, detail: phrase(owners) },
      { n: 3, label: 'People', tab: 'people', done: orgs.length > 0 && people.length === 0, detail: phrase(people) },
      { n: 4, label: 'Access', tab: 'access', done: orgs.length > 0 && access.length === 0, detail: phrase(access) },
      { n: 5, label: 'Modules', tab: 'organisations', done: orgs.length > 0 && mods.length === 0, detail: phrase(mods) },
    ]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  useEffect(() => { void load(); }, [load]);

  if (!steps) return null;

  return (
    <nav aria-label="Setup order" className="flex flex-wrap items-center gap-2 text-xs">
      {steps.map((s, i) => (
        <span key={s.n} className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onGo(s.tab)}
            title={`${s.label} — ${s.done ? 'done' : 'not done'} (${s.detail})`}
            className={
              'flex items-center gap-1.5 rounded-full border px-3 py-1 hover:ring-1 hover:ring-ring ' +
              (s.done ? 'border-primary/40 bg-primary/5' : 'border-dashed text-muted-foreground')
            }
          >
            {s.done ? <Check className="h-3 w-3 text-primary" /> : <Circle className="h-3 w-3" />}
            <span className="text-muted-foreground">{s.n}.</span>
            <span className={s.done ? 'font-medium' : ''}>{s.label}</span>
            <span className="text-muted-foreground">· {s.detail}</span>
          </button>
          {i < steps.length - 1 && <ChevronRight className="h-3 w-3 text-muted-foreground" />}
        </span>
      ))}
    </nav>
  );
}