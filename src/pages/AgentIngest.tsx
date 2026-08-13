/**
 * Knowledge Engine — Ingestion Agent (M2)
 * Admin-only page to upload assets/manuals/notes that populate the
 * isolated AI brain (kb_documents/chunks/tags).
 */
import { useEffect, useState } from 'react';
import { checkUpload } from '@/lib/upload-limits';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { supabase } from '@/integrations/supabase/client';
import { useServerFn } from '@tanstack/react-start';
import { kbIngest } from '@/lib/kb-ingest.functions';
import { useAuth } from '@/hooks/useAuth';
import { listKbDocuments } from '@/services/knowledge';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { isEnabled } from '@/lib/feature-flags';
import { Loader2, UploadCloud, RefreshCw, Pencil, Trash2, X, Check } from 'lucide-react';
import { toast } from '@/hooks/use-toast';
import { formatProjectDateTime } from '@/lib/format';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';

export default function AgentIngest() {
  const { user } = useAuth();
  const callKbIngest = useServerFn(kbIngest);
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
        const problem = checkUpload('kb-assets', file);
        if (problem) throw new Error(problem);
        const path = `${user.id}/${Date.now()}-${file.name}`;
        const up = await supabase.storage.from('kb-assets').upload(path, file, { upsert: false });
        if (up.error) throw up.error;
        const { data: signed } = await supabase.storage.from('kb-assets').createSignedUrl(path, 60 * 60);
        file_url = signed?.signedUrl;
        mime_type = file.type;
      }
      await callKbIngest({
        data: { title, raw_text: rawText || undefined, file_url, mime_type, source_type: file ? 'upload' : 'note' },
      });
      toast({ title: 'Ingested', description: 'Knowledge added to the brain.' });
      setTitle(''); setRawText(''); setFile(null);
      qc.invalidateQueries({ queryKey: ['kb-docs'] });
    } catch (e: any) {
      toast({ title: 'Ingestion failed', description: e?.message ?? String(e), variant: 'destructive' });
    } finally { setBusy(false); }
  }

  function startEdit(d: any) {
    setEditingId(d.id);
    setEditTitle(d.title ?? '');
    setEditSummary(d.summary ?? '');
  }

  async function saveEdit() {
    if (!editingId) return;
    const { error } = await supabase
      .from('kb_documents')
      .update({ title: editTitle.trim() || null, summary: editSummary.trim() || null })
      .eq('id', editingId);
    if (error) { toast({ title: 'Update failed', description: error.message, variant: 'destructive' }); return; }
    toast({ title: 'Updated' });
    setEditingId(null);
    qc.invalidateQueries({ queryKey: ['kb-docs'] });
  }

  async function confirmDelete() {
    if (!deleteId) return;
    await supabase.from('kb_chunks').delete().eq('doc_id', deleteId);
    await supabase.from('kb_tags').delete().eq('doc_id', deleteId);
    const { error } = await supabase.from('kb_documents').delete().eq('id', deleteId);
    if (error) { toast({ title: 'Delete failed', description: error.message, variant: 'destructive' }); return; }
    toast({ title: 'Deleted from brain' });
    setDeleteId(null);
    qc.invalidateQueries({ queryKey: ['kb-docs'] });
  }

  async function reIngest(d: any) {
    if (!d.file_url && !d.summary) {
      toast({ title: 'Nothing to re-ingest', description: 'No source file or text on this document.', variant: 'destructive' });
      return;
    }
    try {
      await callKbIngest({
        data: { doc_id: d.id, title: d.title, file_url: d.file_url, mime_type: d.mime_type, raw_text: d.summary, source_type: d.source_type },
      });
      toast({ title: 'Re-ingestion queued' });
      qc.invalidateQueries({ queryKey: ['kb-docs'] });
    } catch (e: any) {
      toast({ title: 'Re-ingest failed', description: e?.message ?? String(e), variant: 'destructive' });
    }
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
          <input type="file" accept="application/pdf,image/*,text/*" onChange={(e) => { setFile(e.target.files?.[0] ?? null); e.target.value = ''; }} className="text-sm" />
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
          {(docs.data ?? []).length === 0 && <p className="text-sm text-muted-foreground">Nothing yet — ingest a manual, protocol or note above to start your brain.</p>}
          <div className="space-y-2">
            {(docs.data ?? []).map((d: any) => {
              const isEditing = editingId === d.id;
              return (
                <div key={d.id} className="border rounded-md p-2 space-y-2">
                  {isEditing ? (
                    <div className="space-y-2">
                      <Input value={editTitle} onChange={(e) => setEditTitle(e.target.value)} placeholder="Title" />
                      <Textarea value={editSummary} onChange={(e) => setEditSummary(e.target.value)} placeholder="Summary" rows={3} />
                      <div className="flex gap-2 justify-end">
                        <Button size="sm" variant="ghost" onClick={() => setEditingId(null)}><X className="h-3.5 w-3.5 mr-1" />Cancel</Button>
                        <Button size="sm" onClick={saveEdit}><Check className="h-3.5 w-3.5 mr-1" />Save</Button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium truncate">{d.title ?? 'Untitled'}</p>
                        <p className="text-xs text-muted-foreground line-clamp-2">{d.summary ?? '—'}</p>
                        <p className="text-[11px] text-muted-foreground mt-1">{formatProjectDateTime(d.created_at)} · {d.source_type}</p>
                      </div>
                      <div className="flex flex-col items-end gap-1 shrink-0">
                        <Badge variant={d.status === 'ready' ? 'secondary' : d.status === 'processing' ? 'outline' : 'destructive'}>{d.status}</Badge>
                        <div className="flex gap-1">
                          <Button size="icon" variant="ghost" className="h-7 w-7" title="Edit title/summary" onClick={() => startEdit(d)}>
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                          <Button size="icon" variant="ghost" className="h-7 w-7" title="Re-ingest (re-chunk)" onClick={() => reIngest(d)}>
                            <RefreshCw className="h-3.5 w-3.5" />
                          </Button>
                          <Button size="icon" variant="ghost" className="h-7 w-7 text-destructive hover:text-destructive" title="Delete" onClick={() => setDeleteId(d.id)}>
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </CardContent>
      </Card>

      <AlertDialog open={!!deleteId} onOpenChange={(o) => !o && setDeleteId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete from the brain?</AlertDialogTitle>
            <AlertDialogDescription>
              This permanently removes the document, its chunks and tags. The brain will no longer cite it. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={confirmDelete} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
