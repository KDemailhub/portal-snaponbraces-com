/**
 * Inbox — per-user list of pending Quick Captures with triage actions.
 * Filters: status (pending/attached/archived), label, has-media, has-teeth.
 * Bulk select → attach the same destination.
 */
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Inbox as InboxIcon, Filter } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { Input } from '@/components/ui/input';
import { useQuickCaptures, type QuickCapture } from '@/hooks/useQuickCaptures';
import CaptureCard from '@/components/quick-capture/CaptureCard';
import AttachToDialog from '@/components/quick-capture/AttachToDialog';
import { useRole } from '@/hooks/useRole';

export default function Inbox() {
  const navigate = useNavigate();
  const { isAdmin } = useRole();
  const [tab, setTab] = useState<'pending' | 'attached' | 'archived'>('pending');
  const [labelFilter, setLabelFilter] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [attachOpen, setAttachOpen] = useState(false);
  const [attachTargets, setAttachTargets] = useState<QuickCapture[]>([]);

  const { captures, isLoading, archiveCapture, deleteCapture } = useQuickCaptures({ status: tab });

  const filtered = useMemo(() => captures.filter((c) => {
    if (!labelFilter.trim()) return true;
    const q = labelFilter.toLowerCase();
    return (c.labels ?? []).some((l) => l.toLowerCase().includes(q)) ||
      (c.body_text ?? '').toLowerCase().includes(q);
  }), [captures, labelFilter]);

  const toggleSelect = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const openAttachOne = (c: QuickCapture) => { setAttachTargets([c]); setAttachOpen(true); };
  const openAttachBulk = () => {
    const rows = captures.filter((c) => selected.has(c.id));
    if (!rows.length) return;
    setAttachTargets(rows); setAttachOpen(true);
  };

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b sticky top-0 bg-card z-10">
        <div className="container mx-auto flex items-center gap-3 h-12 px-3">
          <Button variant="ghost" size="icon" onClick={() => navigate('/')} aria-label="Back">
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <InboxIcon className="h-4 w-4 text-primary" />
          <span className="font-semibold text-sm">Quick Capture Inbox</span>
          {isAdmin && (
            <Button variant="outline" size="sm" className="ml-auto h-7 text-xs" onClick={() => navigate('/inbox/all')}>
              All users' inbox
            </Button>
          )}
        </div>
      </header>

      <main className="container mx-auto px-3 py-4 max-w-3xl space-y-3">
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Filter className="absolute left-2 top-2 h-3 w-3 text-muted-foreground" />
            <Input value={labelFilter} onChange={(e) => setLabelFilter(e.target.value)} placeholder="Filter by label or text…" className="pl-7 h-8 text-xs" />
          </div>
          {selected.size > 0 && (
            <Button size="sm" className="h-8 text-xs" onClick={openAttachBulk}>
              Attach {selected.size} to…
            </Button>
          )}
        </div>

        <Tabs value={tab} onValueChange={(v) => { setTab(v as typeof tab); setSelected(new Set()); }}>
          <TabsList className="grid grid-cols-3 w-full max-w-md">
            <TabsTrigger value="pending" className="text-xs">Pending</TabsTrigger>
            <TabsTrigger value="attached" className="text-xs">Attached</TabsTrigger>
            <TabsTrigger value="archived" className="text-xs">Archived</TabsTrigger>
          </TabsList>
          <TabsContent value={tab} className="mt-3 space-y-2">
            {isLoading && <Card className="p-6 text-center text-xs text-muted-foreground">Loading…</Card>}
            {!isLoading && filtered.length === 0 && (
              <Card className="p-8 text-center text-xs text-muted-foreground">
                Nothing here. Use the <strong>+ Capture</strong> button (bottom-left) to dump notes, photos, or teeth charts.
              </Card>
            )}
            {filtered.map((c) => (
              <CaptureCard
                key={c.id}
                capture={c}
                selected={selected.has(c.id)}
                onToggleSelect={tab === 'pending' ? () => toggleSelect(c.id) : undefined}
                onAttach={() => openAttachOne(c)}
                onArchive={() => archiveCapture.mutate(c.id)}
                onDelete={() => { if (confirm('Delete this capture?')) deleteCapture.mutate(c.id); }}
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
          onAttached={() => { setSelected(new Set()); setAttachTargets([]); }}
        />
      )}
    </div>
  );
}
