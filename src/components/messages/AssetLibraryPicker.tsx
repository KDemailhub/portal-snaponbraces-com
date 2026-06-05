import { useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Search, Loader2, LayoutGrid, List, FileText, Film, Music, Lock } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { MessageAttachment } from '@/lib/message-attachments';
import { SignedImage } from '@/components/SignedImage';
import { Badge } from '@/components/ui/badge';
import { useAuth } from '@/hooks/useAuth';
import { useRole } from '@/hooks/useRole';
import { useAssetPolicy } from '@/hooks/useAssetPolicy';
import { resolveAssetAccess } from '@/lib/asset-access';

interface Props {
  open: boolean;
  onOpenChange: (next: boolean) => void;
  caseId: string | null;
  excludeAssetIds?: string[];
  onPick: (att: MessageAttachment) => void;
}

interface AssetRow {
  id: string; file_url: string; file_type: string | null;
  file_size: number | null; original_name: string | null;
  tags?: string[] | null; case_id?: string | null; uploaded_by?: string | null;
}

/** Pick an existing asset from the user's accessible library (scoped by RLS).
 *  - Loads up to 500 most-recent rows (case-scoped first, then any global).
 *  - Search matches filename AND tags (so "case_request_attachment", "Plan Section",
 *    "progress" etc. all narrow the list quickly).
 *  - Per-asset RBAC: rows the user can't view are hidden; rows the user can view
 *    but not download show a small lock so it's clear what's happening. */
export default function AssetLibraryPicker({ open, onOpenChange, caseId, excludeAssetIds, onPick }: Props) {
  const { user } = useAuth();
  const { isAdmin } = useRole();
  const { policy } = useAssetPolicy();
  const [loading, setLoading] = useState(false);
  const [rows, setRows] = useState<AssetRow[]>([]);
  const [q, setQ] = useState('');
  const [view, setView] = useState<'grid' | 'list'>('grid');
  const [chip, setChip] = useState<'all' | 'case' | 'plan' | 'message' | 'progress' | 'image' | 'video' | 'document' | 'audio'>('all');
  const [limit, setLimit] = useState(300);
  const [hasMore, setHasMore] = useState(false);

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    // Debounce server fetch so typing doesn't fire 1 request per keystroke.
    const handle = setTimeout(async () => {
      const cols = 'id, file_url, file_type, file_size, original_name, case_id, tags, uploaded_by, created_at';
      const needle = q.trim();
      // Server-side mime prefilter when a media chip is active — keeps payloads small.
      const mimePrefix =
        chip === 'image' ? 'image/' :
        chip === 'video' ? 'video/' :
        chip === 'audio' ? 'audio/' : null;

      const build = () => {
        let qb = supabase.from('assets').select(cols).eq('is_deleted', false);
        if (mimePrefix) qb = qb.ilike('file_type', `${mimePrefix}%`);
        if (needle) {
          // Search filename OR any tag containing the needle (case-insensitive).
          // PostgREST `or` syntax: comma-separated predicates.
          const safe = needle.replace(/[,()*%]/g, ' ').trim();
          if (safe) qb = qb.or(`original_name.ilike.%${safe}%,tags.cs.{${safe}}`);
        }
        return qb.order('created_at', { ascending: false }).limit(limit);
      };

      const seen = new Set<string>();
      const merged: AssetRow[] = [];
      // 1) Case-scoped slice first when a case is in context (only if no search,
      // so a search across the whole library still finds matches outside the case).
      if (caseId && !needle) {
        const { data } = await build().eq('case_id', caseId);
        for (const r of (data || []) as AssetRow[]) if (!seen.has(r.id)) { seen.add(r.id); merged.push(r); }
      }
      // 2) Then everything else accessible via RLS.
      const { data: more } = await build();
      for (const r of (more || []) as AssetRow[]) if (!seen.has(r.id)) { seen.add(r.id); merged.push(r); }
      setRows(merged);
      setHasMore((more?.length || 0) >= limit);
      setLoading(false);
    }, 200);
    return () => clearTimeout(handle);
  }, [open, caseId, q, chip, limit]);

  // Reset pagination when the dialog reopens or the user changes search/filter.
  useEffect(() => { setLimit(300); }, [open, q, chip, caseId]);

  const matchesChip = (r: AssetRow) => {
    if (chip === 'all') return true;
    const m = (r.file_type || '').toLowerCase();
    if (chip === 'image') return m.startsWith('image');
    if (chip === 'video') return m.startsWith('video');
    if (chip === 'audio') return m.startsWith('audio');
    if (chip === 'document') return !m.startsWith('image') && !m.startsWith('video') && !m.startsWith('audio');
    const t = (r.tags || []).map(x => x.toLowerCase());
    if (chip === 'case') return t.some(x => x.includes('case'));
    if (chip === 'plan') return t.some(x => x.includes('plan'));
    if (chip === 'message') return t.includes('message');
    if (chip === 'progress') return t.some(x => x.includes('progress'));
    return true;
  };

  const visible = rows
    .filter(r => !excludeAssetIds?.includes(r.id))
    .filter(r => resolveAssetAccess({ uploaded_by: r.uploaded_by }, user?.id, policy, isAdmin).canView)
    .filter(matchesChip)
    .filter(r => {
      const needle = q.trim().toLowerCase();
      if (!needle) return true;
      if ((r.original_name || '').toLowerCase().includes(needle)) return true;
      if ((r.tags || []).some(t => t.toLowerCase().includes(needle))) return true;
      return false;
    });

  const pick = (r: AssetRow) => onPick({
    asset_id: r.id,
    name: r.original_name || 'file',
    mime: r.file_type || 'application/octet-stream',
    size: r.file_size || 0,
    storage_path: extractPath(r.file_url) || '',
  });

  const icon = (mime: string | null) => {
    const m = (mime || '').toLowerCase();
    if (m.startsWith('video')) return <Film className="w-4 h-4" />;
    if (m.startsWith('audio')) return <Music className="w-4 h-4" />;
    return <FileText className="w-4 h-4" />;
  };

  const chips: Array<{ id: typeof chip; label: string }> = [
    { id: 'all', label: 'All' },
    { id: 'case', label: 'Case' },
    { id: 'plan', label: 'Plan' },
    { id: 'message', label: 'Message' },
    { id: 'progress', label: 'Progress' },
    { id: 'image', label: 'Images' },
    { id: 'video', label: 'Videos' },
    { id: 'audio', label: 'Audio' },
    { id: 'document', label: 'Docs' },
  ];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader><DialogTitle>Pick from library</DialogTitle></DialogHeader>
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="w-4 h-4 absolute left-2 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input value={q} onChange={e => setQ(e.target.value)} placeholder="Search filename or tag…" className="pl-8" />
          </div>
          <div className="flex items-center border rounded-md overflow-hidden">
            <Button type="button" variant={view === 'grid' ? 'secondary' : 'ghost'} size="sm" className="h-9 rounded-none" onClick={() => setView('grid')}><LayoutGrid className="w-3.5 h-3.5" /></Button>
            <Button type="button" variant={view === 'list' ? 'secondary' : 'ghost'} size="sm" className="h-9 rounded-none" onClick={() => setView('list')}><List className="w-3.5 h-3.5" /></Button>
          </div>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {chips.map(c => (
            <button
              key={c.id}
              type="button"
              onClick={() => setChip(c.id)}
              className={`px-2 py-0.5 rounded-full text-[11px] border ${chip === c.id ? 'bg-primary text-primary-foreground border-primary' : 'bg-muted/40 border-border/40 hover:bg-muted'}`}
            >{c.label}</button>
          ))}
        </div>
        <div className="max-h-[50vh] overflow-y-auto">
          {loading && <div className="p-6 text-center text-muted-foreground"><Loader2 className="w-4 h-4 mx-auto animate-spin" /></div>}
          {!loading && visible.length === 0 && <p className="text-sm text-muted-foreground text-center py-6">No matching assets</p>}
          {!loading && visible.length > 0 && view === 'grid' && (
            <div className="grid grid-cols-3 sm:grid-cols-4 gap-2 p-1">
              {visible.map(r => {
                const isImg = (r.file_type || '').startsWith('image');
                const access = resolveAssetAccess({ uploaded_by: r.uploaded_by }, user?.id, policy, isAdmin);
                return (
                  <button key={r.id} type="button" onClick={() => pick(r)} className="group border border-border/40 rounded-md overflow-hidden hover:ring-2 hover:ring-primary/50 text-left">
                    <div className="h-20 bg-muted/30 flex items-center justify-center relative">
                      {isImg ? <SignedImage src={r.file_url} alt={r.original_name || ''} className="w-full h-full object-cover" /> : icon(r.file_type)}
                      {!access.canDownload && (
                        <span title="Download restricted" className="absolute top-1 right-1 bg-background/90 rounded-full p-0.5 border border-border/40"><Lock className="w-2.5 h-2.5" /></span>
                      )}
                    </div>
                    <div className="p-1.5">
                      <p className="text-[10px] font-medium truncate">{r.original_name || 'Untitled'}</p>
                      {!!r.tags?.length && (
                        <div className="flex flex-wrap gap-0.5 mt-0.5">
                          {r.tags!.slice(0, 2).map(t => <Badge key={t} variant="outline" className="text-[8px] px-1 py-0 h-3.5">{t}</Badge>)}
                        </div>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
          {!loading && visible.length > 0 && view === 'list' && (
            <div className="space-y-1">
              {visible.map(r => {
                const isImg = (r.file_type || '').startsWith('image');
                const access = resolveAssetAccess({ uploaded_by: r.uploaded_by }, user?.id, policy, isAdmin);
                return (
                  <button key={r.id} type="button" onClick={() => pick(r)} className="w-full text-left flex items-center gap-2 px-2 py-1.5 rounded-md hover:bg-muted/60 border border-border/40">
                    <div className="w-9 h-9 shrink-0 bg-muted/30 rounded flex items-center justify-center overflow-hidden">
                      {isImg ? <SignedImage src={r.file_url} alt="" className="w-full h-full object-cover" /> : icon(r.file_type)}
                    </div>
                    <span className="truncate text-sm flex-1">{r.original_name || 'Untitled'}</span>
                    {!!r.tags?.length && <span className="text-[10px] text-muted-foreground truncate max-w-[40%]">{r.tags.slice(0, 3).join(', ')}</span>}
                    {!access.canDownload && <Lock className="w-3 h-3 text-muted-foreground" />}
                    <span className="text-[10px] text-muted-foreground shrink-0">{r.file_type || ''}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
        <div className="flex items-center justify-between pt-2">
          <div className="text-[11px] text-muted-foreground">
            {loading ? 'Loading…' : `${visible.length} shown`}
          </div>
          <div className="flex items-center gap-2">
            {hasMore && !loading && (
              <Button variant="outline" size="sm" onClick={() => setLimit(l => l + 300)}>Load more</Button>
            )}
            <Button variant="ghost" size="sm" onClick={() => onOpenChange(false)}>Close</Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function extractPath(url: string | null): string | null {
  if (!url) return null;
  const m = url.match(/\/object\/(?:public|sign)\/case-files\/([^?]+)/i);
  if (!m) return null;
  try { return decodeURIComponent(m[1]); } catch { return m[1]; }
}