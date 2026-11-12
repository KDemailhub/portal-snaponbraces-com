/**
 * Inbox — canonical /inbox shell.
 *
 * Four views, picked by `?view=`:
 *  - next      → unified next-actions feed (default)
 *  - actions   → Action Center (approvals, mentions, escalations) + today check-ins
 *  - captures  → user's own Quick Captures triage
 *  - all       → admin-only: all users' Quick Captures
 *
 * Deep links /inbox/next and /inbox/all redirect here with the right view.
 */
import { useState, useMemo, lazy, Suspense } from 'react';
import { useNavigate, useSearchParams } from '@/lib/router-compat';
import { ArrowLeft, Inbox as InboxIcon, Filter, Bell, ListTodo, Users as UsersIcon, Pencil } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { Input } from '@/components/ui/input';
import { useQuickCaptures, useCaptureStatusCount, type QuickCapture } from '@/hooks/useQuickCaptures';
import CaptureCard from '@/components/quick-capture/CaptureCard';
import AttachToDialog from '@/components/quick-capture/AttachToDialog';
import { useRole } from '@/hooks/useRole';
import { usePermissions } from '@/hooks/usePermissions';
import ActionCenterPanel from '@/components/ActionCenterPanel';
import TodayCheckInsTile from '@/components/inbox/TodayCheckInsTile';
import { formatProjectDateTime } from '@/lib/format';
import { EmptyState } from '@/components/ui/empty-state';
import ConfirmDialog from '@/components/ui/confirm-dialog';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import { useInbox } from '@/hooks/useInbox';

const NextActionsView = lazy(() => import('@/components/inbox/NextActionsView'));
const AllUsersCapturesView = lazy(() => import('@/components/inbox/AllUsersCapturesView'));

type View = 'next' | 'actions' | 'captures' | 'all';

const TITLES: Record<View, { label: string; icon: typeof InboxIcon }> = {
  next:     { label: 'Your to-do list', icon: ListTodo },
  actions:  { label: 'Approvals & mentions', icon: Bell },
  captures: { label: 'Your Quick Captures', icon: InboxIcon },
  all:      { label: "Everyone's Quick Captures", icon: UsersIcon },
};

export default function Inbox() {
  const navigate = useNavigate();
  const { isAdmin } = useRole();
  const { can } = usePermissions();
  const canAttach = can('clinical', 'edit') || can('clinical', 'create') || can('assets', 'edit') || isAdmin;
  const [searchParams, setSearchParams] = useSearchParams();
  const initial = (searchParams.get('view') as View) || 'next';
  const [view, setViewState] = useState<View>(
    (['next','actions','captures','all'] as View[]).includes(initial) ? initial : 'next',
  );
  const setView = (v: View) => {
    setViewState(v);
    const next = new URLSearchParams(searchParams);
    if (v === 'next') next.delete('view'); else next.set('view', v);
    setSearchParams(next, { replace: true });
  };

  useDocumentTitle(TITLES[view].label);

  // Counts for tab badges
  const { data: nextItems } = useInbox(100);
  const nextCount = nextItems?.length ?? 0;

  // Captures view state
  const [tab, setTab] = useState<'pending' | 'attached' | 'archived'>('pending');
  const [labelFilter, setLabelFilter] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [unlinkedOnly, setUnlinkedOnly] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [attachOpen, setAttachOpen] = useState(false);
  const [attachTargets, setAttachTargets] = useState<QuickCapture[]>([]);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const { captures, isLoading, archiveCapture, deleteCapture, updateCapture, refetch } = useQuickCaptures({ status: tab });
  const [renamingKey, setRenamingKey] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const { data: pendingCount = 0 } = useCaptureStatusCount('pending');
  const { data: attachedCount = 0 } = useCaptureStatusCount('attached');
  const { data: archivedCount = 0 } = useCaptureStatusCount('archived');

  // Search covers dumped text, labels, session/event name, attached file names
  // and the linked destination label, plus an optional captured-date range.
  const filtered = useMemo(() => {
    const q = labelFilter.trim().toLowerCase();
    const from = dateFrom ? new Date(`${dateFrom}T00:00:00`) : null;
    const to = dateTo ? new Date(`${dateTo}T23:59:59`) : null;
    return captures.filter((c) => {
      if (unlinkedOnly && (c.suggested_patient_id || c.attached_to)) return false;
      if (from || to) {
        const when = new Date(c.captured_at ?? c.created_at);
        if (from && when < from) return false;
        if (to && when > to) return false;
      }
      if (!q) return true;
      const haystack = [
        c.body_text ?? '',
        c.event_name ?? '',
        c.attached_to?.label ?? '',
        c.attached_to?.type ?? '',
        ...(c.labels ?? []),
        ...(c.quick_capture_attachments ?? []).map((a) => a.file_name ?? ''),
      ].join(' ').toLowerCase();
      return haystack.includes(q);
    });
  }, [captures, labelFilter, dateFrom, dateTo, unlinkedOnly]);

  const groups = useMemo(() => {
    const map = new Map<string, { key: string; name: string; createdAt: string; rows: typeof filtered }>();
    for (const c of filtered) {
      const key = c.event_group_id || c.id;
      const existing = map.get(key);
      if (existing) {
        existing.rows.push(c);
        if (c.created_at > existing.createdAt) existing.createdAt = c.created_at;
      } else {
        map.set(key, {
          key,
          name: c.event_name || `Capture · ${formatProjectDateTime(c.created_at)}`,
          createdAt: c.created_at,
          rows: [c],
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [filtered]);

  const toggleSelectGroup = (groupRows: typeof filtered) => {
    setSelected((prev) => {
      const next = new Set(prev);
      const allIn = groupRows.every((r) => next.has(r.id));
      groupRows.forEach((r) => { if (allIn) next.delete(r.id); else next.add(r.id); });
      return next;
    });
  };
  const toggleSelect = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };
  const openAttachOne = (c: QuickCapture) => { setAttachTargets([c]); setAttachOpen(true); };

  /** Rename a whole capture session (applies to every row in the group). */
  const saveRename = async (rows: QuickCapture[]) => {
    const name = renameValue.trim();
    setRenamingKey(null);
    if (!name) return;
    await Promise.all(rows.map((r) => updateCapture.mutateAsync({ id: r.id, patch: { event_name: name } })));
  };

  /** Split the selected captures out into their own new session. */
  const splitSelection = async () => {
    const rows = captures.filter((c) => selected.has(c.id));
    if (!rows.length) return;
    const groupId = crypto.randomUUID();
    const name = `Split · ${formatProjectDateTime(new Date().toISOString())}`;
    await Promise.all(rows.map((r) => updateCapture.mutateAsync({
      id: r.id, patch: { event_group_id: groupId, event_name: name },
    })));
    setSelected(new Set());
  };

  const openAttachBulk = () => {
    const rows = captures.filter((c) => selected.has(c.id));
    if (!rows.length) return;
    setAttachTargets(rows); setAttachOpen(true);
  };

  const HeaderIcon = TITLES[view].icon;

  const tabBtn = (key: View, label: string, Icon: typeof InboxIcon, count?: number) => (
    <button
      onClick={() => setView(key)}
      className={`px-2.5 h-7 text-[11px] rounded inline-flex items-center gap-1.5 ${
        view === key ? 'bg-background shadow-xs' : 'text-muted-foreground hover:text-foreground'
      }`}
      aria-pressed={view === key}
      title={label}
    >
      <Icon className="h-3.5 w-3.5" />
      <span className="hidden sm:inline">{label}</span>
      {typeof count === 'number' && count > 0 && (
        <span className="ml-1 inline-flex items-center justify-center min-w-4 h-4 px-1 rounded text-[9px] bg-primary/15 text-primary">{count}</span>
      )}
    </button>
  );

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b sticky top-0 bg-card z-10">
        <div className="container mx-auto flex items-center gap-3 h-12 px-3">
          <Button variant="ghost" size="icon" onClick={() => navigate('/')} aria-label="Back">
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <HeaderIcon className="h-4 w-4 text-primary" />
          <span className="font-semibold text-sm truncate">{TITLES[view].label}</span>
          <div className="ml-auto flex items-center gap-1 rounded-md border p-0.5 bg-muted/40">
            {tabBtn('next', 'To do', ListTodo, nextCount)}
            {tabBtn('actions', 'Approvals', Bell)}
            {tabBtn('captures', 'Quick Captures', InboxIcon, pendingCount)}
            {isAdmin && tabBtn('all', 'Everyone', UsersIcon)}
          </div>
        </div>
      </header>

      <main className="container mx-auto px-3 py-4 max-w-4xl space-y-3">
        {view === 'next' && (
          <Suspense fallback={<Card className="p-6 text-center text-xs text-muted-foreground">Loading…</Card>}>
            <NextActionsView />
          </Suspense>
        )}

        {view === 'actions' && (
          <div className="max-w-3xl mx-auto space-y-3">
            <TodayCheckInsTile />
            <ActionCenterPanel />
          </div>
        )}

        {view === 'all' && isAdmin && (
          <Suspense fallback={<Card className="p-6 text-center text-xs text-muted-foreground">Loading…</Card>}>
            <AllUsersCapturesView />
          </Suspense>
        )}

        {view === 'captures' && (
          <div className="max-w-3xl mx-auto space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[180px]">
                <Filter className="absolute left-2 top-2 h-3 w-3 text-muted-foreground" />
                <Input
                  value={labelFilter}
                  onChange={(e) => setLabelFilter(e.target.value)}
                  placeholder="Search text, labels, session or file name…"
                  className="pl-7 h-8 text-xs"
                  aria-label="Search captures"
                />
              </div>
              <Input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} className="h-8 text-xs w-[130px]" aria-label="From date" />
              <Input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} className="h-8 text-xs w-[130px]" aria-label="To date" />
              <Button
                size="sm"
                variant={unlinkedOnly ? 'default' : 'outline'}
                className="h-8 text-xs"
                aria-pressed={unlinkedOnly}
                onClick={() => setUnlinkedOnly((v) => !v)}
                title="Show only captures not yet linked to a project"
              >
                Unlinked
              </Button>
              {(labelFilter || dateFrom || dateTo || unlinkedOnly) && (
                <Button size="sm" variant="ghost" className="h-8 text-xs" onClick={() => { setLabelFilter(''); setDateFrom(''); setDateTo(''); setUnlinkedOnly(false); }}>
                  Clear
                </Button>
              )}
              {selected.size > 0 && canAttach && (
                <Button size="sm" className="h-8 text-xs" onClick={openAttachBulk}>
                  Attach {selected.size} to…
                </Button>
              )}
              {selected.size > 0 && (
                <Button size="sm" variant="outline" className="h-8 text-xs" onClick={splitSelection}>
                  New session from {selected.size}
                </Button>
              )}
            </div>
            <p className="text-[10px] text-muted-foreground">
              Showing {filtered.length} of {captures.length} in this tab
            </p>

            <Tabs value={tab} onValueChange={(v) => { setTab(v as typeof tab); setSelected(new Set()); }}>
              <TabsList className="grid grid-cols-3 w-full max-w-md">
                <TabsTrigger value="pending" className="text-xs">Pending ({pendingCount})</TabsTrigger>
                <TabsTrigger value="attached" className="text-xs">Attached ({attachedCount})</TabsTrigger>
                <TabsTrigger value="archived" className="text-xs">Archived ({archivedCount})</TabsTrigger>
              </TabsList>
              <TabsContent value={tab} className="mt-3 space-y-2">
                {isLoading && <Card className="p-6 text-center text-xs text-muted-foreground">Loading…</Card>}
                {!isLoading && filtered.length === 0 && (
                  <EmptyState
                    icon={InboxIcon}
                    title="Nothing here yet"
                    description="Use the + Capture button (bottom-right) to dump notes, photos, or teeth charts."
                  />
                )}
                {groups.map((g) => {
                  const allSelected = g.rows.every((r) => selected.has(r.id));
                  return (
                    <div key={g.key} className="rounded-md border bg-card/40">
                      <div className="flex items-center gap-2 px-3 py-1.5 border-b bg-muted/30">
                        {tab === 'pending' && (
                          <input
                            type="checkbox"
                            checked={allSelected}
                            onChange={() => toggleSelectGroup(g.rows)}
                            className="h-3.5 w-3.5 cursor-pointer"
                            aria-label={`Select event ${g.name}`}
                          />
                        )}
                        {renamingKey === g.key ? (
                          <>
                            <Input
                              value={renameValue}
                              onChange={(e) => setRenameValue(e.target.value)}
                              onKeyDown={(e) => { if (e.key === 'Enter') saveRename(g.rows); if (e.key === 'Escape') setRenamingKey(null); }}
                              className="h-6 text-xs flex-1"
                              autoFocus
                              aria-label="Session name"
                            />
                            <Button size="sm" variant="ghost" className="h-6 text-[10px]" onClick={() => saveRename(g.rows)}>Save</Button>
                          </>
                        ) : (
                          <>
                            <span className="text-xs font-medium truncate flex-1">{g.name}</span>
                            <Button
                              size="sm" variant="ghost" className="h-6 w-6 p-0"
                              title="Rename session"
                              onClick={() => { setRenamingKey(g.key); setRenameValue(g.rows[0]?.event_name ?? ''); }}
                            >
                              <Pencil className="h-3 w-3" />
                            </Button>
                          </>
                        )}
                        <span className="text-[10px] text-muted-foreground">{g.rows.length} item{g.rows.length === 1 ? '' : 's'}</span>
                      </div>
                      <div className="p-2 space-y-2">
                        {g.rows.map((c) => (
                          <CaptureCard
                            key={c.id}
                            capture={c}
                            selected={selected.has(c.id)}
                            onToggleSelect={tab === 'pending' ? () => toggleSelect(c.id) : undefined}
                            onAttach={() => openAttachOne(c)}
                            onArchive={() => archiveCapture.mutate(c.id)}
                            onDelete={() => setPendingDeleteId(c.id)}
                            onApplied={() => { void refetch(); }}

                          />
                        ))}
                      </div>
                    </div>
                  );
                })}
              </TabsContent>
            </Tabs>
          </div>
        )}
      </main>

      {attachOpen && (
        <AttachToDialog
          open={attachOpen}
          onOpenChange={setAttachOpen}
          captures={attachTargets}
          onAttached={() => { setSelected(new Set()); setAttachTargets([]); }}
        />
      )}
      <ConfirmDialog
        open={!!pendingDeleteId}
        onOpenChange={(o) => !o && setPendingDeleteId(null)}
        title="Delete this capture?"
        description="This will permanently remove the capture from your inbox."
        confirmLabel="Delete"
        destructive
        onConfirm={async () => { if (pendingDeleteId) await deleteCapture.mutateAsync(pendingDeleteId); setPendingDeleteId(null); }}
      />
    </div>
  );
}
