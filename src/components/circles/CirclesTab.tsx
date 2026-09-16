/**
 * CirclesTab — create, rename and retire Circles; add and remove members.
 *
 * Authority is enforced by the row policies in the database, not here. This
 * screen only makes the boundary legible: a manager sees Create / Rename /
 * Retire in SubmitButton's `notPermitted` state rather than not seeing them
 * at all.
 *
 * Retiring a Circle is a soft delete (`is_deleted`), the only delete path —
 * there is deliberately no DELETE policy on the table.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { SubmitButton } from '@/components/ui/submit-button';
import { useSubmitGuard } from '@/lib/submit-guard';
import { useRole } from '@/hooks/useRole';
import { useOrgRole } from '@/hooks/useOrgRole';
import { useAuth } from '@/hooks/useAuth';
import TwoPaneMemberPicker, { RESOURCE_FILTERS, type PickableMember } from './TwoPaneMemberPicker';
import EntityCircleBackfillPanel from './EntityCircleBackfillPanel';
import { Users, Trash2, Pencil, Copy } from 'lucide-react';
import EntityAvatar from '@/components/EntityAvatar';
import DeleteImpactDialog, { type DeleteTarget } from '@/components/organisations/DeleteImpactDialog';

type CircleRow = { id: string; org_id: string; name: string; kind: string | null; is_system: boolean; source_entity_id: string | null };

const ALL_ORGS = 'all';

const LEAD_ONLY = 'Only the organisation owner or admin can create, rename or retire a Circle.';

export default function CirclesTab() {
  const { user } = useAuth();
  const { isAdmin } = useRole();
  const { memberships, roleFor, loading: orgLoading } = useOrgRole();

  const [orgs, setOrgs] = useState<{ id: string; name: string; thumbnail_url?: string | null }[]>([]);
  const [orgId, setOrgId] = useState<string>('');
  const [circles, setCircles] = useState<CircleRow[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [activeId, setActiveId] = useState<string | null>(null);
  const [members, setMembers] = useState<PickableMember[]>([]);
  const [pendingAdd, setPendingAdd] = useState<{ member: PickableMember; note: string } | null>(null);
  const [available, setAvailable] = useState<PickableMember[]>([]);
  const [resources, setResources] = useState<PickableMember[]>([]);
  const [resourcePool, setResourcePool] = useState<PickableMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [newName, setNewName] = useState('');
  const [renameTo, setRenameTo] = useState('');
  const [circleQuery, setCircleQuery] = useState('');
  const [copyFromId, setCopyFromId] = useState<string>('');

  const createGuard = useSubmitGuard();
  const renameGuard = useSubmitGuard();
  const deleteGuard = useSubmitGuard();
  // Retiring a Circle names who loses project access before it happens.
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null);
  const copyGuard = useSubmitGuard();

  // Platform admin manages every organisation; everyone else only the ones
  // where they hold owner / admin / manager.
  const viewingAll = orgId === ALL_ORGS;
  const orgName = (id: string) => orgs.find((o) => o.id === id)?.name ?? '';
  const orgLogo = (id: string) => orgs.find((o) => o.id === id)?.thumbnail_url ?? null;

  useEffect(() => {
    if (orgLoading) return;
    (async () => {
      if (isAdmin) {
        const { data } = await supabase.from('organisations').select('id, name, thumbnail_url').order('name').limit(200);
        setOrgs((data as { id: string; name: string; thumbnail_url: string | null }[]) ?? []);
      } else {
        setOrgs(
          memberships
            .filter((m) => ['owner', 'admin', 'manager'].includes(m.role))
            .map((m) => ({ id: m.org_id, name: m.org_name })),
        );
      }
    })();
  }, [isAdmin, memberships, orgLoading]);

  // Platform admins land on "All organisations" so nothing sits below the fold
  // in a single-org view; everyone else lands on their first organisation.
  useEffect(() => {
    if (orgId) return;
    if (isAdmin) { setOrgId(ALL_ORGS); return; }
    if (orgs.length) setOrgId(orgs[0].id);
  }, [orgs, orgId, isAdmin]);

  // Thumbnails for Circles that mirror an entity record (clinic/lab/vendor/…).
  const [entityThumbs, setEntityThumbs] = useState<Record<string, string>>({});

  const loadCircles = useCallback(async () => {
    if (!orgId) return;
    setLoading(true);
    let q = supabase
      .from('circles')
      .select('id, org_id, name, kind, is_system, source_entity_id')
      .eq('is_deleted', false);
    if (orgId !== ALL_ORGS) q = q.eq('org_id', orgId);
    const { data } = await q
      .order('name')
      .limit(200);
    const rows = (data as CircleRow[]) ?? [];
    setCircles(rows);

    if (rows.length) {
      const { data: mem } = await supabase
        .from('circle_members')
        .select('circle_id')
        .in('circle_id', rows.map((r) => r.id))
        .limit(5000);
      const next: Record<string, number> = {};
      ((mem as { circle_id: string }[]) ?? []).forEach((m) => {
        next[m.circle_id] = (next[m.circle_id] ?? 0) + 1;
      });
      setCounts(next);
    } else {
      setCounts({});
    }
    const sourceIds = rows.map((r) => r.source_entity_id).filter(Boolean) as string[];
    if (sourceIds.length) {
      const { data: ents } = await supabase
        .from('settings_entities')
        .select('id, thumbnail_url')
        .eq('is_deleted', false)
        .in('id', sourceIds)
        .limit(500);
      const thumbs: Record<string, string> = {};
      ((ents as { id: string; thumbnail_url: string | null }[]) ?? []).forEach((e) => {
        if (e.thumbnail_url) thumbs[e.id] = e.thumbnail_url;
      });
      setEntityThumbs(thumbs);
    } else {
      setEntityThumbs({});
    }

    setActiveId((cur) => (cur && rows.some((r) => r.id === cur) ? cur : rows[0]?.id ?? null));
    setLoading(false);
  }, [orgId]);

  useEffect(() => { void loadCircles(); }, [loadCircles]);

  // Candidate pool: staff accounts and entity records.
  useEffect(() => {
    (async () => {
      const [{ data: people }, { data: entities }] = await Promise.all([
        supabase.from('profiles_public').select('user_id, display_name').limit(500),
        supabase
          .from('settings_entities')
          .select('id, entity_name, entity_type, city')
          .eq('is_deleted', false)
          .limit(500),
      ]);
      const pool: PickableMember[] = [
        ...(((people as { user_id: string; display_name: string | null }[]) ?? []).map((p) => ({
          id: p.user_id,
          type: 'user' as const,
          label: p.display_name || p.user_id.slice(0, 8),
          tag: 'Account',
        }))),
        ...(((entities as { id: string; entity_name: string | null; entity_type: string | null; city: string | null }[]) ?? []).map((e) => ({
          id: e.id,
          type: 'entity' as const,
          label: e.entity_name || e.id.slice(0, 8),
          tag: [e.entity_type, e.city].filter(Boolean).join(' · '),
        }))),
      ];
      setAvailable(pool);
    })();
  }, []);

  const loadMembers = useCallback(async () => {
    if (!activeId) { setMembers([]); return; }
    const { data } = await supabase
      .from('circle_members')
      .select('member_type, member_id')
      .eq('circle_id', activeId)
      .limit(1000);
    const rows = ((data as { member_type: string; member_id: string }[]) ?? []).map((r) => {
      const known = available.find((a) => a.id === r.member_id && a.type === r.member_type);
      return known ?? { id: r.member_id, type: r.member_type as PickableMember['type'], label: r.member_id.slice(0, 8), tag: 'Unresolved' };
    });
    setMembers(rows);
  }, [activeId, available]);

  useEffect(() => { void loadMembers(); }, [loadMembers]);

  // Candidate resources: tools and knowledge documents this World may hand out.
  // A NULL org_id is a platform default and appears for every World.
  useEffect(() => {
    if (!orgId) return;
    (async () => {
      const [{ data: tools }, { data: docs }] = await Promise.all([
        supabase
          .from('tools')
          .select('id, title, slug, category, org_id')
          .eq('is_deleted', false)
          .or(orgId === ALL_ORGS ? 'org_id.not.is.null,org_id.is.null' : `org_id.is.null,org_id.eq.${orgId}`)
          .limit(500),
        supabase
          .from('kb_documents')
          .select('id, title, scope, org_id')
          .or(orgId === ALL_ORGS ? 'org_id.not.is.null,org_id.is.null' : `org_id.is.null,org_id.eq.${orgId}`)
          .limit(500),
      ]);
      setResourcePool([
        ...(((tools as { id: string; title: string | null; slug: string; category: string | null; org_id: string | null }[]) ?? []).map((t) => ({
          id: t.id,
          type: 'tool' as const,
          label: t.title || t.slug,
          tag: [t.category, t.org_id ? null : 'Platform default'].filter(Boolean).join(' · '),
        }))),
        ...(((docs as { id: string; title: string | null; scope: string | null; org_id: string | null }[]) ?? []).map((d) => ({
          id: d.id,
          type: 'kb_document' as const,
          label: d.title || d.id.slice(0, 8),
          tag: [d.scope, d.org_id ? null : 'Platform default'].filter(Boolean).join(' · '),
        }))),
      ]);
    })();
  }, [orgId]);

  const loadResources = useCallback(async () => {
    if (!activeId) { setResources([]); return; }
    const { data } = await supabase
      .from('circle_resources')
      .select('resource_type, resource_id')
      .eq('circle_id', activeId)
      .limit(1000);
    setResources(((data as { resource_type: string; resource_id: string }[]) ?? []).map((r) => {
      const known = resourcePool.find((p) => p.id === r.resource_id && p.type === r.resource_type);
      return known ?? { id: r.resource_id, type: r.resource_type as PickableMember['type'], label: r.resource_id.slice(0, 8), tag: 'Unresolved' };
    }));
  }, [activeId, resourcePool]);

  useEffect(() => { void loadResources(); }, [loadResources]);

  const active = useMemo(() => circles.find((c) => c.id === activeId) ?? null, [circles, activeId]);
  const visibleCircles = useMemo(() => {
    const q = circleQuery.trim().toLowerCase();
    if (!q) return circles;
    return circles.filter((c) => `${c.name} ${orgName(c.org_id)} ${c.kind ?? ''}`.toLowerCase().includes(q));
  }, [circles, circleQuery, orgs]);
  useEffect(() => { setRenameTo(active?.name ?? ''); }, [active?.id, active?.name]);

  // Authority follows the organisation of the Circle in view, so the
  // "All organisations" view still reads the right role per selection.
  const authorityOrgId = viewingAll ? (active?.org_id ?? '') : orgId;
  const isLead = isAdmin || ['owner', 'admin'].includes(roleFor(authorityOrgId) ?? '');
  const canEditMembers = isLead || roleFor(authorityOrgId) === 'manager';


  const createCircle = () =>
    createGuard.run(async () => {
      const name = newName.trim();
      if (!name) { toast.error('Give the Circle a name.'); return; }
      if (!orgId || orgId === ALL_ORGS) { toast.error('Choose a single organisation first.'); return; }
      const { error } = await supabase.from('circles').insert({ org_id: orgId, name, kind: 'custom', created_by: user?.id ?? null });
      if (error) { toast.error(error.message); return; }
      setNewName('');
      toast.success(`Circle "${name}" created.`);
      await loadCircles();
    });

  const renameCircle = () =>
    renameGuard.run(async () => {
      if (!active) return;
      const name = renameTo.trim();
      if (!name || name === active.name) return;
      const { data, error } = await supabase.from('circles').update({ name }).eq('id', active.id).select('id');
      if (error) { toast.error(error.message); return; }
      if (!data?.length) { toast.error('Refused — you may not rename this Circle.'); return; }
      toast.success('Circle renamed.');
      await loadCircles();
    });

  const retireCircle = () =>
    deleteGuard.run(async () => {
      if (!active) return;
      // A record-owned Circle is retired through the database helper, which also
      // records the refusal so the next edit of that record does not resurrect it.
      if (active.source_entity_id) {
        const { error: rpcErr } = await supabase.rpc('retire_entity_circle', {
          p_entity_id: active.source_entity_id,
          p_reason: 'Retired from the Circles screen',
        });
        if (rpcErr) { toast.error(rpcErr.message); return; }
        toast.success(`Circle "${active.name}" retired. It will not come back on the next edit of that record.`);
        setActiveId(null);
        await loadCircles();
        return;
      }
      const { data, error } = await supabase.from('circles').update({ is_deleted: true }).eq('id', active.id).select('id');
      if (error) { toast.error(error.message); return; }
      if (!data?.length) { toast.error('Refused — you may not retire this Circle.'); return; }
      toast.success(`Circle "${active.name}" retired.`);
      setActiveId(null);
      await loadCircles();
    });

  // Bulk add: copy the people and records of another Circle into this one.
  // This materialises ordinary member rows — Circles are never nested, so no
  // access rule changes shape and nothing can loop.
  const copyMembers = () =>
    copyGuard.run(async () => {
      if (!activeId || !copyFromId) { toast.error('Choose a Circle to copy from.'); return; }
      const { data: src } = await supabase
        .from('circle_members')
        .select('member_type, member_id')
        .eq('circle_id', copyFromId)
        .neq('member_type', 'patient')
        .limit(1000);
      const rows = ((src as { member_type: string; member_id: string }[]) ?? []).filter(
        (r) => !members.some((m) => m.id === r.member_id && m.type === r.member_type),
      );
      if (!rows.length) { toast.info('Nothing new to copy — they are already in this Circle.'); return; }
      const { error } = await supabase.from('circle_members').insert(
        rows.map((r) => ({ circle_id: activeId, member_type: r.member_type, member_id: r.member_id, added_by: user?.id ?? null })),
      );
      if (error) { toast.error(error.message); return; }
      toast.success(`Added ${rows.length} ${rows.length === 1 ? 'member' : 'members'}.`);
      await loadMembers();
      await loadCircles();
    });

  /**
   * Adding a member can hand out projects, so it asks first and says exactly
   * how many. The number comes from public.circle_member_grant_preview, which
   * reads the same source as the page guard — read-only, nothing is saved yet.
   */
  const askAddMember = async (m: PickableMember) => {
    if (!activeId) return;
    const { data, error } = await supabase.rpc('circle_member_grant_preview', {
      _circle: activeId, _member_type: m.type, _member_id: m.id,
    });
    const row = ((data ?? []) as { projects: number; people: number }[])[0];
    setPendingAdd({
      member: m,
      // A failed read must never read as "this changes nothing".
      note: error
        ? 'Could not work out what this changes — the check itself failed.'
        : !row || row.projects === 0
          ? 'This hands out no additional projects.'
          : `This makes ${row.projects} project${row.projects === 1 ? '' : 's'} visible to ${row.people} ${row.people === 1 ? 'person' : 'people'}.`,
    });
  };

  const addMember = async (m: PickableMember) => {
    if (!activeId) return;
    setPendingAdd(null);
    const { error } = await supabase
      .from('circle_members')
      .insert({ circle_id: activeId, member_type: m.type, member_id: m.id, added_by: user?.id ?? null });
    if (error) { toast.error(error.message); return; }
    setMembers((cur) => [...cur, m]);
    setCounts((c) => ({ ...c, [activeId]: (c[activeId] ?? 0) + 1 }));
  };

  const removeMember = async (m: PickableMember) => {
    if (!activeId) return;
    const { data, error } = await supabase
      .from('circle_members')
      .delete()
      .eq('circle_id', activeId)
      .eq('member_type', m.type)
      .eq('member_id', m.id)
      .select('id');
    if (error) { toast.error(error.message); return; }
    if (!data?.length) { toast.error('Refused — you may not change this Circle.'); return; }
    setMembers((cur) => cur.filter((x) => !(x.id === m.id && x.type === m.type)));
    setCounts((c) => ({ ...c, [activeId]: Math.max(0, (c[activeId] ?? 1) - 1) }));
  };

  const addResource = async (r: PickableMember) => {
    if (!activeId) return;
    const { error } = await supabase
      .from('circle_resources')
      .insert({ circle_id: activeId, resource_type: r.type, resource_id: r.id, added_by: user?.id ?? null });
    if (error) { toast.error(error.message); return; }
    setResources((cur) => [...cur, r]);
  };

  const removeResource = async (r: PickableMember) => {
    if (!activeId) return;
    const { data, error } = await supabase
      .from('circle_resources')
      .delete()
      .eq('circle_id', activeId)
      .eq('resource_type', r.type)
      .eq('resource_id', r.id)
      .select('id');
    if (error) { toast.error(error.message); return; }
    if (!data?.length) { toast.error('Refused — you may not change this Circle.'); return; }
    setResources((cur) => cur.filter((x) => !(x.id === r.id && x.type === r.type)));
  };

  if (!orgLoading && orgs.length === 0) {
    return <p className="text-sm text-muted-foreground">You do not administer any organisation, so there are no Circles to manage.</p>;
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-[220px]">
          <Label className="text-xs">Organisation</Label>
          <Select value={orgId} onValueChange={setOrgId}>
            <SelectTrigger className="h-9"><SelectValue placeholder="Choose an organisation" /></SelectTrigger>
            <SelectContent>
              {isAdmin && <SelectItem value={ALL_ORGS}>All organisations</SelectItem>}
              {orgs.map((o) => (
                <SelectItem key={o.id} value={o.id}>
                  <span className="flex items-center gap-2">
                    <EntityAvatar name={o.name} url={o.thumbnail_url} size="sm" />
                    {o.name}
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="min-w-[220px] flex-1">
          <Label className="text-xs">New Circle</Label>
          <Input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="e.g. Aligner Design Team" className="h-9" />
        </div>
        <SubmitButton
          busy={createGuard.busy}
          notPermitted={!isLead}
          notPermittedReason={LEAD_ONLY}
          disabled={!orgId || viewingAll}
          onClick={createCircle}
        >
          Create Circle
        </SubmitButton>
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(240px,320px)_1fr]">
        <Card>
          <CardHeader className="pb-2 space-y-2">
            <CardTitle className="text-sm">Circles {circles.length ? <span className="font-normal text-muted-foreground">({visibleCircles.length}/{circles.length})</span> : null}</CardTitle>
            <Input
              value={circleQuery}
              onChange={(e) => setCircleQuery(e.target.value)}
              placeholder="Search Circles…"
              className="h-8 text-xs"
            />
          </CardHeader>
          <CardContent className="max-h-[420px] space-y-1 overflow-y-auto">
            {loading ? (
              <p className="text-xs text-muted-foreground">Loading…</p>
            ) : visibleCircles.length === 0 ? (
              <p className="text-xs text-muted-foreground">{circles.length ? 'No Circle matches that search.' : 'No Circles yet in this organisation.'}</p>
            ) : (
              visibleCircles.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setActiveId(c.id)}
                  className={`flex w-full items-start gap-2 rounded border px-2.5 py-2 text-left text-sm hover:bg-muted/60 ${c.id === activeId ? 'border-primary/40 bg-primary/5' : ''}`}
                >
                  <EntityAvatar
                    name={c.name}
                    url={c.source_entity_id ? entityThumbs[c.source_entity_id] : null}
                  />
                  <span className="min-w-0 flex-1">
                    {/* Name first and always readable — chips move to a second line. */}
                    <span className="block truncate font-medium">{c.name}</span>
                    <span className="mt-0.5 flex flex-wrap items-center gap-1">
                      {viewingAll && (
                        <Badge variant="outline" className="max-w-[160px] gap-1 truncate px-1.5 py-0 text-[10px]">
                          <EntityAvatar name={orgName(c.org_id)} url={orgLogo(c.org_id)} size="sm" className="h-3.5 w-3.5 text-[7px] rounded" />
                          <span className="truncate">{orgName(c.org_id)}</span>
                        </Badge>
                      )}
                      {c.is_system && <Badge variant="outline" className="px-1.5 py-0 text-[10px]">Auto</Badge>}
                      {c.kind && <Badge variant="outline" className="px-1.5 py-0 text-[10px] capitalize">{c.kind}</Badge>}
                      <Badge variant="secondary" className="gap-1 px-1.5 py-0 text-[10px]">
                        <Users className="h-3 w-3" />{counts[c.id] ?? 0}
                      </Badge>
                    </span>
                  </span>
                </button>
              ))
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">
              {active ? active.name : 'Select a Circle'}
              {active && viewingAll && <span className="ml-2 text-xs font-normal text-muted-foreground">{orgName(active.org_id)}</span>}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {!active ? (
              <p className="text-xs text-muted-foreground">Choose a Circle on the left, or create one above.</p>
            ) : (
              <>
                <div className="flex flex-wrap items-end gap-2">
                  <div className="min-w-[200px] flex-1">
                    <Label className="text-xs">Name</Label>
                    <Input value={renameTo} onChange={(e) => setRenameTo(e.target.value)} className="h-9" disabled={!isLead} />
                  </div>
                  <SubmitButton
                    variant="outline"
                    busy={renameGuard.busy}
                    notPermitted={!isLead}
                    notPermittedReason={LEAD_ONLY}
                    onClick={renameCircle}
                  >
                    <Pencil className="mr-1.5 h-3.5 w-3.5" /> Save name
                  </SubmitButton>
                  <SubmitButton
                    variant="destructive"
                    busy={deleteGuard.busy}
                    notPermitted={!isLead}
                    notPermittedReason={LEAD_ONLY}
                    onClick={() => setDeleteTarget({ kind: 'circle', id: active.id, label: active.name })}
                  >
                    <Trash2 className="mr-1.5 h-3.5 w-3.5" /> Delete Circle
                  </SubmitButton>
                </div>
                <p className="text-[11px] text-muted-foreground">
                  Deleting marks the Circle as deleted and hides it. Nothing is erased, so it can be brought back.
                </p>
                {active.is_system && (
                  <p className="text-[11px] text-muted-foreground">
                    This Circle belongs to a clinic / doctor / lab / company record. Its people follow that record: link
                    someone there and they appear here, unlink them and they go. Deleting it here is final — it will not
                    reappear the next time that record is edited.
                  </p>
                )}

                <div className="flex flex-wrap items-end gap-2 rounded border p-3">
                  <div className="min-w-[220px] flex-1">
                    <Label className="text-xs">Copy everyone from another Circle</Label>
                    <Select value={copyFromId} onValueChange={setCopyFromId}>
                      <SelectTrigger className="h-9"><SelectValue placeholder="Choose a Circle" /></SelectTrigger>
                      <SelectContent>
                        {circles.filter((c) => c.id !== active.id).map((c) => (
                          <SelectItem key={c.id} value={c.id}>{c.name}{viewingAll ? ` — ${orgName(c.org_id)}` : ''}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <SubmitButton
                    variant="outline"
                    busy={copyGuard.busy}
                    notPermitted={!canEditMembers}
                    notPermittedReason="Only an owner, admin or manager of this organisation can change its Circles."
                    disabled={!copyFromId}
                    onClick={copyMembers}
                  >
                    <Copy className="mr-1.5 h-3.5 w-3.5" /> Copy members
                  </SubmitButton>
                  <p className="w-full text-[11px] text-muted-foreground">
                    This copies the people and records across as ordinary members. Circles are never placed inside one
                    another, so nothing changes about how access is worked out. Patients are never copied.
                  </p>
                </div>

                {pendingAdd && (
                  <div className="rounded border border-warning/50 bg-warning/10 p-3 text-xs space-y-2">
                    <div>
                      <strong>Add {pendingAdd.member.label} to this Circle?</strong> {pendingAdd.note}
                    </div>
                    <div className="flex gap-2">
                      <Button size="sm" onClick={() => void addMember(pendingAdd.member)}>Add them</Button>
                      <Button size="sm" variant="ghost" onClick={() => setPendingAdd(null)}>Cancel</Button>
                    </div>
                  </div>
                )}

                <TwoPaneMemberPicker
                  available={available}
                  selected={members}
                  onAdd={askAddMember}
                  onRemove={removeMember}
                  canEdit={canEditMembers}
                  notPermittedReason="Only an owner, admin or manager of this organisation can change its Circles."
                />
                <p className="text-[11px] text-muted-foreground">
                  Membership of a Circle never grants access to clinical records — only to the things listed below.
                </p>

                <div className="rounded border p-3 space-y-2">
                  <div className="text-xs font-medium">What this Circle hands out</div>
                  <p className="text-[11px] text-muted-foreground">
                    Everyone in this Circle can use the tools and read the knowledge documents listed here. A company
                    or clinic in the Circle passes the access on to its own people.
                  </p>
                  <TwoPaneMemberPicker
                    available={resourcePool}
                    selected={resources}
                    onAdd={addResource}
                    onRemove={removeResource}
                    canEdit={canEditMembers}
                    filters={RESOURCE_FILTERS}
                    searchPlaceholder="Search tools and knowledge documents…"
                    rightLabel="Handed out by this Circle"
                    emptyRight="Nothing handed out yet."
                    notPermittedReason="Only an owner, admin or manager of this organisation can change what a Circle hands out."
                  />
                </div>
              </>
            )}
          </CardContent>
        </Card>
      </div>

      <DeleteImpactDialog
        target={deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirm={retireCircle}
      />

      {isLead && <EntityCircleBackfillPanel onApplied={() => void loadCircles()} />}
    </div>
  );
}