/**
 * AdminKnowledgeBase — admin-only Knowledge Engine console.
 * Upload PDFs/markdown, list ingested documents, re-index or delete. Calls
 * the `kb-ingest` edge function which writes kb_documents/kb_chunks/kb_tags.
 *
 * Strict isolation: kb_* tables only — no patient/clinical reads or writes.
 */
import { useEffect, useRef, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Loader2, BookOpen, Upload, Trash2, RefreshCw, FileText } from 'lucide-react';
import { toast } from 'sonner';
import { formatDate } from '@/lib/utils';
import ConfirmDialog from '@/components/ui/confirm-dialog';

interface KbDoc {
  id: string;
  title: string | null;
  source_type: string;
  status: string;
  summary: string | null;
  mime_type: string | null;
  file_url: string | null;
  created_at: string;
  processed_at: string | null;
}

export default function AdminKnowledgeBase() {
  useDocumentTitle('Knowledge Base · Admin');
  const fileRef = useRef<HTMLInputElement>(null);
  const [docs, setDocs] = useState<KbDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [title, setTitle] = useState('');
  const [rawText, setRawText] = useState('');
  const [pendingDelete, setPendingDelete] = useState<KbDoc | null>(null);

  const load = async () => {
    setLoading(true);
    const { data } = await supabase
      .from('kb_documents')
      .select('id, title, source_type, status, summary, mime_type, file_url, created_at, processed_at')
      .order('created_at', { ascending: false })
      .limit(200);
    setDocs((data ?? []) as KbDoc[]);
    setLoading(false);
  };

  useEffect(() => { load(); }, []);

  const ingestText = async () => {
    if (!rawText.trim()) { toast.error('Paste some text first'); return; }
    setUploading(true);
    try {
      const { error } = await supabase.functions.invoke('kb-ingest', {
        body: { source_type: 'manual', title: title || 'Manual entry', raw_text: rawText },
      });
      if (error) throw error;
      toast.success('Ingested');
      setRawText(''); setTitle('');
      load();
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Ingest failed'); }
    finally { setUploading(false); }
  };

  const ingestFile = async (file: File) => {
    setUploading(true);
    try {
      // Upload to assets bucket under kb/ prefix
      const path = `kb/${Date.now()}-${file.name}`;
      const { error: upErr } = await supabase.storage.from('assets').upload(path, file, {
        contentType: file.type, upsert: false,
      });
      if (upErr) throw upErr;
      const { data: pub } = supabase.storage.from('assets').getPublicUrl(path);
      const { error } = await supabase.functions.invoke('kb-ingest', {
        body: {
          source_type: 'upload',
          title: title || file.name,
          file_url: pub.publicUrl,
          mime_type: file.type,
        },
      });
      if (error) throw error;
      toast.success('Uploaded — ingestion will run shortly');
      setTitle('');
      load();
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Upload failed'); }
    finally { setUploading(false); if (fileRef.current) fileRef.current.value = ''; }
  };

  const reingest = async (doc: KbDoc) => {
    try {
      const { error } = await supabase.functions.invoke('kb-ingest', { body: { doc_id: doc.id } });
      if (error) throw error;
      toast.success('Re-queued');
      load();
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Failed'); }
  };

  const remove = async (doc: KbDoc) => {
    const { error } = await supabase.from('kb_documents').delete().eq('id', doc.id);
    if (error) { toast.error(error.message); return; }
    toast.success('Deleted');
    load();
  };

  return (
    <div className="container max-w-5xl py-6 space-y-4">
      <header className="flex items-center gap-3">
        <BookOpen className="w-6 h-6 text-primary" />
        <div>
          <h1 className="text-2xl font-bold">Knowledge Base</h1>
          <p className="text-xs text-muted-foreground">
            Feed manuals, SOPs, and reference material to the in-app Brain. Strictly no PHI — kb_* tables are isolated from patient data.
          </p>
        </div>
      </header>

      <Card className="p-4 space-y-3">
        <h2 className="text-sm font-semibold">Add to library</h2>
        <Input placeholder="Title (optional)" value={title} onChange={(e) => setTitle(e.target.value)} />
        <textarea
          className="w-full border rounded-md px-3 py-2 text-sm bg-background min-h-[100px]"
          placeholder="Paste markdown / plain text to ingest…"
          value={rawText}
          onChange={(e) => setRawText(e.target.value)}
        />
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" onClick={ingestText} disabled={uploading}>
            {uploading ? <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" /> : null}
            Ingest text
          </Button>
          <span className="text-xs text-muted-foreground">or</span>
          <Button size="sm" variant="outline" onClick={() => fileRef.current?.click()} disabled={uploading}>
            <Upload className="h-3.5 w-3.5 mr-1" /> Upload PDF / image / markdown
          </Button>
          <input
            ref={fileRef}
            type="file"
            accept=".pdf,.md,.txt,image/*"
            className="hidden"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) ingestFile(f); }}
          />
        </div>
      </Card>

      <Card className="p-0 overflow-hidden">
        <div className="px-4 py-2 border-b flex items-center justify-between">
          <h2 className="text-sm font-semibold">Library ({docs.length})</h2>
          <Button size="sm" variant="ghost" onClick={load}>
            <RefreshCw className="h-3.5 w-3.5" />
          </Button>
        </div>
        {loading ? (
          <div className="flex justify-center py-12"><Loader2 className="w-6 h-6 animate-spin text-primary" /></div>
        ) : docs.length === 0 ? (
          <p className="text-center text-xs text-muted-foreground py-12">No documents yet — paste text or upload a file above.</p>
        ) : (
          <ul className="divide-y">
            {docs.map((d) => (
              <li key={d.id} className="px-4 py-2 flex items-start gap-3 text-sm">
                <FileText className="w-4 h-4 mt-0.5 text-muted-foreground" />
                <div className="flex-1 min-w-0">
                  <p className="font-medium truncate">{d.title ?? d.id.slice(0, 8)}</p>
                  {d.summary && <p className="text-xs text-muted-foreground line-clamp-2">{d.summary}</p>}
                  <div className="flex flex-wrap gap-1.5 mt-1 text-[10px] text-muted-foreground">
                    <Badge variant="outline" className="h-4 text-[9px]">{d.source_type}</Badge>
                    <Badge
                      variant={d.status === 'ready' ? 'default' : d.status === 'failed' ? 'destructive' : 'secondary'}
                      className="h-4 text-[9px]"
                    >
                      {d.status}
                    </Badge>
                    <span>{formatDate(d.created_at)}</span>
                    {d.mime_type && <span>· {d.mime_type}</span>}
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <Button size="sm" variant="ghost" className="h-7 px-2" onClick={() => reingest(d)} title="Re-index">
                    <RefreshCw className="h-3.5 w-3.5" />
                  </Button>
                 <Button size="sm" variant="ghost" className="h-7 px-2 text-destructive" onClick={() => setPendingDelete(d)} title="Delete">
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <ConfirmDialog
        open={!!pendingDelete}
        onOpenChange={(o) => { if (!o) setPendingDelete(null); }}
        title="Delete this document?"
        description={pendingDelete ? `"${pendingDelete.title ?? pendingDelete.id.slice(0,8)}" and all its chunks and tags will be removed.` : ''}
        confirmLabel="Delete"
        destructive
        onConfirm={async () => { if (pendingDelete) { await remove(pendingDelete); setPendingDelete(null); } }}
      />
    </div>
  );
}
