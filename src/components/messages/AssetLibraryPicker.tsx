import { useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Search, Loader2 } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { MessageAttachment } from '@/lib/message-attachments';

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

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader><DialogTitle>Pick from library</DialogTitle></DialogHeader>
        <div className="relative">
          <Search className="w-4 h-4 absolute left-2 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={e => setQ(e.target.value)} placeholder="Search filename…" className="pl-8" />
        </div>
        <div className="max-h-[50vh] overflow-y-auto space-y-1">
          {loading && <div className="p-6 text-center text-muted-foreground"><Loader2 className="w-4 h-4 mx-auto animate-spin" /></div>}
          {!loading && visible.length === 0 && <p className="text-sm text-muted-foreground text-center py-6">No matching assets</p>}
          {visible.map(r => (
            <button
              key={r.id}
              type="button"
              onClick={() => onPick({
                asset_id: r.id,
                name: r.original_name || 'file',
                mime: r.file_type || 'application/octet-stream',
                size: r.file_size || 0,
                storage_path: extractPath(r.file_url) || '',
              })}
              className="w-full text-left flex items-center justify-between px-3 py-2 rounded-md hover:bg-muted/60 border border-border/40"
            >
              <span className="truncate text-sm">{r.original_name || 'Untitled'}</span>
              <span className="text-[10px] text-muted-foreground ml-2 shrink-0">{r.file_type || ''}</span>
            </button>
          ))}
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