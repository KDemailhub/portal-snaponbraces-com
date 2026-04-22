/**
 * Knowledge Engine — Ingestion Agent (M2)
 * Admin-only page to upload assets/manuals/notes that populate the
 * isolated AI brain (kb_documents/chunks/tags).
 */
import { useEffect, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { listKbDocuments } from '@/services/knowledge';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { isEnabled } from '@/lib/feature-flags';
import { Loader2, UploadCloud, RefreshCw, Pencil, Trash2, X, Check } from 'lucide-react';
import { toast } from '@/hooks/use-toast';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';

export default function AgentIngest() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [title, setTitle] = useState('');
  const [rawText, setRawText] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editSummary, setEditSummary] = useState('');
  const [deleteId, setDeleteId] = useState<string | null>(null);

  useEffect(() => { isEnabled('knowledge_engine').then(setEnabled); }, []);

  const docs = useQuery({ queryKey: ['kb-docs'], queryFn: () => listKbDocuments(50) });

  async function ingest() {
    if (!user) return;
    if (!title.trim()) { toast({ title: 'Title required' }); return; }
    if (!rawText.trim() && !file) { toast({ title: 'Provide text or a file' }); return; }
    setBusy(true);
    try {
      let file_url: string | undefined;
      let mime_type: string | undefined;
      if (file) {
        const path = `${user.id}/${Date.now()}-${file.name}`;
        const up = await supabase.storage.from('kb-assets').upload(path, file, { upsert: false });
        if (up.error) throw up.error;
        const { data: signed } = await supabase.storage.from('kb-assets').createSignedUrl(path, 60 * 60);
        file_url = signed?.signedUrl;
        mime_type = file.type;
      }
      const { error } = await supabase.functions.invoke('kb-ingest', {
        body: { title, raw_text: rawText || undefined, file_url, mime_type, source_type: file ? 'upload' : 'note' },
      });
      if (error) throw error;
      toast({ title: 'Ingested', description: 'Knowledge added to the brain.' });
      setTitle(''); setRawText(''); setFile(null);
      qc.invalidateQueries({ queryKey: ['kb-docs'] });
    } catch (e: any) {
      toast({ title: 'Ingestion failed', description: e?.message ?? String(e), variant: 'destructive' });
    } finally { setBusy(false); }
  }

  if (enabled === false) {
    return (
      <div className="p-6">
        <Card>
          <CardHeader><CardTitle>Knowledge Engine is disabled</CardTitle></CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            Ask an admin to enable the <code>knowledge_engine</code> feature flag.
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="p-4 md:p-6 space-y-4">
      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2"><UploadCloud className="h-4 w-4" /> New ingestion</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <Input placeholder="Title (e.g. Aligner protocol v3)" value={title} onChange={(e) => setTitle(e.target.value)} />
          <Textarea placeholder="Paste notes / manual text here, OR pick a file below" value={rawText} onChange={(e) => setRawText(e.target.value)} rows={6} />
          <input type="file" accept="application/pdf,image/*,text/*" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="text-sm" />
          <Button onClick={ingest} disabled={busy}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null}
            Ingest into brain
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex-row items-center justify-between space-y-0">
          <CardTitle className="text-base">Past ingestions</CardTitle>
          <Button size="sm" variant="ghost" onClick={() => qc.invalidateQueries({ queryKey: ['kb-docs'] })}>
            <RefreshCw className="h-4 w-4" />
          </Button>
        </CardHeader>
        <CardContent>
          {(docs.data ?? []).length === 0 && <p className="text-sm text-muted-foreground">Nothing yet.</p>}
          <div className="space-y-2">
            {(docs.data ?? []).map((d: any) => (
              <div key={d.id} className="flex items-start justify-between gap-2 border rounded-md p-2">
                <div className="min-w-0">
                  <p className="text-sm font-medium truncate">{d.title ?? 'Untitled'}</p>
                  <p className="text-xs text-muted-foreground truncate">{d.summary ?? '—'}</p>
                  <p className="text-[11px] text-muted-foreground">{new Date(d.created_at).toLocaleString()}</p>
                </div>
                <Badge variant={d.status === 'ready' ? 'secondary' : d.status === 'processing' ? 'outline' : 'destructive'}>{d.status}</Badge>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
