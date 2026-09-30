/**
 * AllUsersCapturesView — admin oversight of every user's Quick Captures.
 * Body extracted from the InboxAll page so it can mount inside the
 * canonical /inbox tabbed shell.
 */
import { useEffect, useMemo, useState } from 'react';
import { Filter, Users as UsersIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { useQuickCaptures, type QuickCapture } from '@/hooks/useQuickCaptures';
import CaptureCard from '@/components/quick-capture/CaptureCard';
import AttachToDialog from '@/components/quick-capture/AttachToDialog';
import ConfirmDialog from '@/components/ui/confirm-dialog';
import { supabase } from '@/integrations/supabase/client';

interface UserHit { user_id: string; email: string | null; display_name: string | null; }

export default function AllUsersCapturesView() {
  const [tab, setTab] = useState<'pending' | 'attached' | 'archived'>('pending');
  const [labelFilter, setLabelFilter] = useState('');
  const [userQuery, setUserQuery] = useState('');
  const [userHits, setUserHits] = useState<UserHit[]>([]);
  const [pickedUser, setPickedUser] = useState<UserHit | null>(null);
  const [profileMap, setProfileMap] = useState<Record<string, string>>({});
  const [attachOpen, setAttachOpen] = useState(false);
  const [attachTargets, setAttachTargets] = useState<QuickCapture[]>([]);
  const [deleteId, setDeleteId] = useState<string | null>(null);

  const { captures, isLoading, archiveCapture, deleteCapture, refetch } = useQuickCaptures({
    status: tab,
    allUsers: true,
    userIdFilter: pickedUser?.user_id ?? null,
  });

  useEffect(() => {
    if (!userQuery.trim() || pickedUser) { setUserHits([]); return; }
    const t = setTimeout(async () => {
      const { data } = await supabase
        .from('profiles').select('user_id, email, display_name')
        .or(`email.ilike.%${userQuery}%,display_name.ilike.%${userQuery}%`)
        .limit(8);
      setUserHits(((data ?? []) as unknown) as UserHit[]);
    }, 200);
    return () => clearTimeout(t);
  }, [userQuery, pickedUser]);

  useEffect(() => {
    const ids = Array.from(new Set(captures.map((c) => c.user_id)));
    const missing = ids.filter((id) => !(id in profileMap));
    if (!missing.length) return;
    supabase.from('profiles').select('user_id, email, display_name').in('user_id', missing).then(({ data }) => {
      const next = { ...profileMap };
      for (const r of ((data ?? []) as unknown) as UserHit[]) {
        next[r.user_id] = r.display_name || r.email || r.user_id.slice(0, 8);
      }
      setProfileMap(next);
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [captures]);

  const filtered = useMemo(() => captures.filter((c) => {
    if (!labelFilter.trim()) return true;
    const q = labelFilter.toLowerCase();
    return (c.labels ?? []).some((l) => l.toLowerCase().includes(q)) ||
      (c.body_text ?? '').toLowerCase().includes(q);
  }), [captures, labelFilter]);

  const summary = useMemo(() => {
    const byUser: Record<string, number> = {};
    for (const c of captures) byUser[c.user_id] = (byUser[c.user_id] ?? 0) + 1;
    return { total: captures.length, users: Object.keys(byUser).length };
  }, [captures]);

  return (
    <div className="space-y-3">
      <div className="text-[10px] text-muted-foreground text-right">
        {summary.total} {tab} across {summary.users} {summary.users === 1 ? 'user' : 'users'}
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
        <div className="relative">
          <UsersIcon className="absolute left-2 top-2 h-3 w-3 text-muted-foreground" />
          {pickedUser ? (
            <div className="flex items-center gap-2 rounded-md border bg-muted/30 pl-7 pr-2 py-1.5 text-xs h-8">
              <span className="font-medium flex-1 truncate">{pickedUser.display_name || pickedUser.email}</span>
              <Button size="sm" variant="ghost" className="h-6 text-[10px]" onClick={() => { setPickedUser(null); setUserQuery(''); }}>clear</Button>
            </div>
          ) : (
            <Input value={userQuery} onChange={(e) => setUserQuery(e.target.value)} placeholder="Filter by user (email or name)…" className="pl-7 h-8 text-xs" />
          )}
          {userHits.length > 0 && (
            <div className="absolute z-10 mt-1 w-full rounded-md border bg-popover shadow-md">
              {userHits.map((h) => (
                <button key={h.user_id} onClick={() => { setPickedUser(h); setUserQuery(h.display_name || h.email || ''); setUserHits([]); }}
                  className="block w-full text-left px-2 py-1.5 text-xs hover:bg-muted">
                  <div className="font-medium">{h.display_name || h.email}</div>
                  {h.display_name && h.email && <div className="text-[10px] text-muted-foreground">{h.email}</div>}
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="relative">
          <Filter className="absolute left-2 top-2 h-3 w-3 text-muted-foreground" />
          <Input value={labelFilter} onChange={(e) => setLabelFilter(e.target.value)} placeholder="Filter by label or text…" className="pl-7 h-8 text-xs" />
        </div>
      </div>

      <Tabs value={tab} onValueChange={(v) => setTab(v as typeof tab)}>
        <TabsList className="grid grid-cols-3 w-full max-w-md">
          <TabsTrigger value="pending" className="text-xs">Pending</TabsTrigger>
          <TabsTrigger value="attached" className="text-xs">Attached</TabsTrigger>
          <TabsTrigger value="archived" className="text-xs">Archived</TabsTrigger>
        </TabsList>
        <TabsContent value={tab} className="mt-3 space-y-2">
          {isLoading && <Card className="p-6 text-center text-xs text-muted-foreground">Loading…</Card>}
          {!isLoading && filtered.length === 0 && (
            <Card className="p-8 text-center text-xs text-muted-foreground">No captures match.</Card>
          )}
          {filtered.map((c) => (
            <CaptureCard
              key={c.id}
              capture={c}
              ownerLabel={profileMap[c.user_id] ?? c.user_id.slice(0, 8)}
              onAttach={() => { setAttachTargets([c]); setAttachOpen(true); }}
              onArchive={() => archiveCapture.mutate(c.id)}
              onDelete={() => setDeleteId(c.id)}
              onApplied={() => { void refetch(); }}

            />
          ))}
        </TabsContent>
      </Tabs>

      {attachOpen && (
        <AttachToDialog
          open={attachOpen}
          onOpenChange={setAttachOpen}
          captures={attachTargets}
          onAttached={() => setAttachTargets([])}
        />
      )}
      <ConfirmDialog
        open={!!deleteId}
        onOpenChange={(o) => { if (!o) setDeleteId(null); }}
        title="Delete this user's capture?"
        description="The capture will be permanently removed from this user's inbox."
        confirmLabel="Delete"
        destructive
        onConfirm={() => { if (deleteId) deleteCapture.mutate(deleteId); setDeleteId(null); }}
      />
    </div>
  );
}
