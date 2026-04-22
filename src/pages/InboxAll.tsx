/**
 * InboxAll — admin oversight of every user's Quick Captures.
 * Live user filter (typeahead from profiles), status filter, label/text filter.
 */
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Filter, Users as UsersIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { useQuickCaptures, type QuickCapture } from '@/hooks/useQuickCaptures';
import CaptureCard from '@/components/quick-capture/CaptureCard';
import AttachToDialog from '@/components/quick-capture/AttachToDialog';
import { useRole } from '@/hooks/useRole';
import { supabase } from '@/integrations/supabase/client';

interface UserHit { user_id: string; email: string | null; display_name: string | null; }

export default function InboxAll() {
  const { isAdmin, loading } = useRole();
  const navigate = useNavigate();
  const [tab, setTab] = useState<'pending' | 'attached' | 'archived'>('pending');
  const [labelFilter, setLabelFilter] = useState('');
  const [userQuery, setUserQuery] = useState('');
  const [userHits, setUserHits] = useState<UserHit[]>([]);
  const [pickedUser, setPickedUser] = useState<UserHit | null>(null);
  const [profileMap, setProfileMap] = useState<Record<string, string>>({});
  const [attachOpen, setAttachOpen] = useState(false);
  const [attachTargets, setAttachTargets] = useState<QuickCapture[]>([]);

  useEffect(() => {
    if (!loading && !isAdmin) navigate('/');
  }, [loading, isAdmin, navigate]);

  const { captures, isLoading, archiveCapture, deleteCapture } = useQuickCaptures({
    status: tab,
    allUsers: true,
    userIdFilter: pickedUser?.user_id ?? null,
  });

  // User typeahead
  useEffect(() => {
    if (!userQuery.trim() || pickedUser) { setUserHits([]); return; }
    const t = setTimeout(async () => {
      const { data } = await supabase
        .from('profiles').select('user_id, email, full_name')
        .or(`email.ilike.%${userQuery}%,full_name.ilike.%${userQuery}%`)
        .limit(8);
      setUserHits((data ?? []) as UserHit[]);
    }, 200);
    return () => clearTimeout(t);
  }, [userQuery, pickedUser]);

  // Resolve owner labels for the visible captures
  useEffect(() => {
    const ids = Array.from(new Set(captures.map((c) => c.user_id)));
    const missing = ids.filter((id) => !(id in profileMap));
    if (!missing.length) return;
    supabase.from('profiles').select('user_id, email, full_name').in('user_id', missing).then(({ data }) => {
      const next = { ...profileMap };
      for (const r of (data ?? []) as UserHit[]) next[r.user_id] = r.full_name || r.email || r.user_id.slice(0, 8);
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
    <div className="min-h-screen bg-background">
      <header className="border-b sticky top-0 bg-card z-10">
        <div className="container mx-auto flex items-center gap-3 h-12 px-3">
          <Button variant="ghost" size="icon" onClick={() => navigate('/inbox')} aria-label="Back">
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <UsersIcon className="h-4 w-4 text-primary" />
          <span className="font-semibold text-sm">Inbox — All Users</span>
          <span className="ml-auto text-[10px] text-muted-foreground">
            {summary.total} {tab} across {summary.users} {summary.users === 1 ? 'user' : 'users'}
          </span>
        </div>
      </header>

      <main className="container mx-auto px-3 py-4 max-w-4xl space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
          <div className="relative">
            <UsersIcon className="absolute left-2 top-2 h-3 w-3 text-muted-foreground" />
            {pickedUser ? (
              <div className="flex items-center gap-2 rounded-md border bg-muted/30 pl-7 pr-2 py-1.5 text-xs h-8">
                <span className="font-medium flex-1 truncate">{pickedUser.full_name || pickedUser.email}</span>
                <Button size="sm" variant="ghost" className="h-6 text-[10px]" onClick={() => { setPickedUser(null); setUserQuery(''); }}>clear</Button>
              </div>
            ) : (
              <Input value={userQuery} onChange={(e) => setUserQuery(e.target.value)} placeholder="Filter by user (email or name)…" className="pl-7 h-8 text-xs" />
            )}
            {userHits.length > 0 && (
              <div className="absolute z-10 mt-1 w-full rounded-md border bg-popover shadow-md">
                {userHits.map((h) => (
                  <button key={h.user_id} onClick={() => { setPickedUser(h); setUserQuery(h.full_name || h.email || ''); setUserHits([]); }}
                    className="block w-full text-left px-2 py-1.5 text-xs hover:bg-muted">
                    <div className="font-medium">{h.full_name || h.email}</div>
                    {h.full_name && h.email && <div className="text-[10px] text-muted-foreground">{h.email}</div>}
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
                onDelete={() => { if (confirm("Delete this user's capture?")) deleteCapture.mutate(c.id); }}
              />
            ))}
          </TabsContent>
        </Tabs>
      </main>

      {attachOpen && (
        <AttachToDialog
          open={attachOpen}
          onOpenChange={setAttachOpen}
          captures={attachTargets}
          onAttached={() => setAttachTargets([])}
        />
      )}
    </div>
  );
}
