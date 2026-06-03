import { useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Search, Loader2, LayoutGrid, List, FileText, Film, Music } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { MessageAttachment } from '@/lib/message-attachments';
import { SignedImage } from '@/components/SignedImage';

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
}

/** Pick an existing asset from the user's accessible library (scoped by RLS). */
export default function AssetLibraryPicker({ open, onOpenChange, caseId, excludeAssetIds, onPick }: Props) {
  const [loading, setLoading] = useState(false);
  const [rows, setRows] = useState<AssetRow[]>([]);
  const [q, setQ] = useState('');
  const [view, setView] = useState<'grid' | 'list'>('grid');

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    (async () => {
      // Prefer assets attached to this case; fall back to global (no case_id).
      let query = supabase.from('assets')
        .select('id, file_url, file_type, file_size, original_name, case_id, created_at')
        .eq('is_deleted', false)
        .order('created_at', { ascending: false })
        .limit(100);
      if (caseId) query = query.eq('case_id', caseId);
      const { data } = await query;
      setRows((data || []) as AssetRow[]);
      setLoading(false);
    })();
  }, [open, caseId]);

  const visible = rows
    .filter(r => !excludeAssetIds?.includes(r.id))
    .filter(r => !q.trim() || (r.original_name || '').toLowerCase().includes(q.toLowerCase()));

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

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader><DialogTitle>Pick from library</DialogTitle></DialogHeader>
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="w-4 h-4 absolute left-2 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input value={q} onChange={e => setQ(e.target.value)} placeholder="Search filename…" className="pl-8" />
          </div>
          <div className="flex items-center border rounded-md overflow-hidden">
            <Button type="button" variant={view === 'grid' ? 'secondary' : 'ghost'} size="sm" className="h-9 rounded-none" onClick={() => setView('grid')}><LayoutGrid className="w-3.5 h-3.5" /></Button>
            <Button type="button" variant={view === 'list' ? 'secondary' : 'ghost'} size="sm" className="h-9 rounded-none" onClick={() => setView('list')}><List className="w-3.5 h-3.5" /></Button>
          </div>
        </div>
        <div className="max-h-[50vh] overflow-y-auto">
          {loading && <div className="p-6 text-center text-muted-foreground"><Loader2 className="w-4 h-4 mx-auto animate-spin" /></div>}
          {!loading && visible.length === 0 && <p className="text-sm text-muted-foreground text-center py-6">No matching assets</p>}
          {!loading && visible.length > 0 && view === 'grid' && (
            <div className="grid grid-cols-3 sm:grid-cols-4 gap-2 p-1">
              {visible.map(r => {
                const isImg = (r.file_type || '').startsWith('image');
                return (
                  <button key={r.id} type="button" onClick={() => pick(r)} className="group border border-border/40 rounded-md overflow-hidden hover:ring-2 hover:ring-primary/50 text-left">
                    <div className="h-20 bg-muted/30 flex items-center justify-center">
                      {isImg ? <SignedImage src={r.file_url} alt={r.original_name || ''} className="w-full h-full object-cover" /> : icon(r.file_type)}
                    </div>
                    <div className="p-1.5">
                      <p className="text-[10px] font-medium truncate">{r.original_name || 'Untitled'}</p>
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
                return (
                  <button key={r.id} type="button" onClick={() => pick(r)} className="w-full text-left flex items-center gap-2 px-2 py-1.5 rounded-md hover:bg-muted/60 border border-border/40">
                    <div className="w-9 h-9 shrink-0 bg-muted/30 rounded flex items-center justify-center overflow-hidden">
                      {isImg ? <SignedImage src={r.file_url} alt="" className="w-full h-full object-cover" /> : icon(r.file_type)}
                    </div>
                    <span className="truncate text-sm flex-1">{r.original_name || 'Untitled'}</span>
                    <span className="text-[10px] text-muted-foreground shrink-0">{r.file_type || ''}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
        <div className="flex justify-end pt-2">
          <Button variant="ghost" size="sm" onClick={() => onOpenChange(false)}>Close</Button>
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