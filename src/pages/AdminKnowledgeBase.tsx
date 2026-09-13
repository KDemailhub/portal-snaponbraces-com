/**
 * AdminKnowledgeBase — admin-only Knowledge Engine console.
 * Upload PDFs/markdown, list ingested documents, re-index or delete. Calls
 * the `kb-ingest` edge function which writes kb_documents/kb_chunks/kb_tags.
 *
 * Strict isolation: kb_* tables only — no patient/clinical reads or writes.
 */
import { useEffect, useRef, useState } from 'react';
import { checkUpload } from '@/lib/upload-limits';
import { friendlyUploadError, snapshotPickedFile } from '@/lib/upload-errors';
import { supabase } from '@/integrations/supabase/client';
import { useServerFn } from '@tanstack/react-start';
import { kbIngest } from '@/lib/kb-ingest.functions';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Loader2, BookOpen, Upload, Trash2, RefreshCw, FileText } from 'lucide-react';
import { toast } from 'sonner';
import { formatDate } from '@/lib/utils';
import ConfirmDialog from '@/components/ui/confirm-dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Label } from '@/components/ui/label';
import KbLexiconManager from '@/components/knowledge/KbLexiconManager';

const SCOPES = [
  { value: 'global', label: 'Global (hidden brain — admin only)' },
  { value: 'role', label: 'Role-based (visible to app users)' },
  { value: 'org', label: 'Organisation' },
  { value: 'public', label: 'Public' },
] as const;

const PURPOSES = [
  { value: 'kb_answer', label: 'Knowledge answers' },
  { value: 'transcript_repair', label: 'Voice transcript repair' },
  { value: 'clinical_suggest', label: 'Clinical / code suggestions' },
] as const;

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
  scope: string | null;
  purposes: string[] | null;
}

export default function AdminKnowledgeBase() {
  useDocumentTitle('Knowledge Base · Admin');
  const callKbIngest = useServerFn(kbIngest);
  const fileRef = useRef<HTMLInputElement>(null);
  const [docs, setDocs] = useState<KbDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [title, setTitle] = useState('');
  const [rawText, setRawText] = useState('');
  const [pendingDelete, setPendingDelete] = useState<KbDoc | null>(null);
  const [scope, setScope] = useState<'global' | 'role' | 'org' | 'public'>('global');
  const [purposes, setPurposes] = useState<string[]>(['kb_answer', 'transcript_repair', 'clinical_suggest']);

  const togglePurpose = (v: string) =>
    setPurposes((prev) => (prev.includes(v) ? prev.filter((p) => p !== v) : [...prev, v]));

  const load = async () => {
    setLoading(true);
    const { data } = await supabase
      .from('kb_documents')
      .select('id, title, source_type, status, summary, mime_type, file_url, created_at, processed_at, scope, purposes')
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
      await callKbIngest({
        data: { source_type: 'manual', title: title || 'Manual entry', raw_text: rawText, scope, purposes },
      });
      toast.success('Ingested');
      setRawText(''); setTitle('');
      load();
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Ingest failed'); }
    finally { setUploading(false); }
  };

  const ingestFile = async (file: File) => {
    setUploading(true);
    try {
      const problem = checkUpload('assets', file);
      if (problem) throw new Error(problem);
      // Copy the bytes before uploading; a stale pick otherwise surfaces as a
      // storage-sounding "object can not be found here".
      const safe = await snapshotPickedFile(file);
      // Upload to assets bucket under kb/ prefix
      const path = `kb/${Date.now()}-${file.name}`;
      const { error: upErr } = await supabase.storage.from('assets').upload(path, safe, {
        contentType: safe.type, upsert: false,
      });
      if (upErr) throw upErr;
      const { data: pub } = supabase.storage.from('assets').getPublicUrl(path);
      await callKbIngest({
        data: {
          source_type: 'upload',
          title: title || file.name,
          file_url: pub.publicUrl,
          mime_type: file.type,
          scope,
          purposes,
        },
      });
      toast.success('Uploaded — ingestion will run shortly');
      setTitle('');
      load();
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Upload failed'); }
    finally { setUploading(false); if (fileRef.current) fileRef.current.value = ''; }
  };

  const [reindexing, setReindexing] = useState(false);
  /** Backfill semantic vectors for documents ingested before embeddings existed. */
  const reindexAll = async () => {
    setReindexing(true);
    let done = 0;
    try {
      for (const d of docs) {
        try { await callKbIngest({ data: { doc_id: d.id } }); done++; } catch { /* keep going */ }
      }
      toast.success(`Re-indexed ${done} of ${docs.length} documents`);
      load();
    } finally { setReindexing(false); }
  };

  const reingest = async (doc: KbDoc) => {
    try {
      await callKbIngest({ data: { doc_id: doc.id } });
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
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <Label className="text-[11px]">Visibility</Label>
            <Select value={scope} onValueChange={(v) => setScope(v as typeof scope)}>
              <SelectTrigger className="h-9 text-xs"><SelectValue /></SelectTrigger>
              <SelectContent>
                {SCOPES.map((s) => <SelectItem key={s.value} value={s.value} className="text-xs">{s.label}</SelectItem>)}
              </SelectContent>
            </Select>
            <p className="text-[10px] text-muted-foreground">
              Global documents never appear to users — the AI uses them silently to improve transcripts and suggestions.
            </p>
          </div>
          <div className="space-y-1">
            <Label className="text-[11px]">Used for</Label>
            <div className="flex flex-wrap gap-1.5">
              {PURPOSES.map((p) => (
                <button
                  key={p.value}
                  type="button"
                  onClick={() => togglePurpose(p.value)}
                  className={`text-[10px] px-2 py-1 rounded-md border transition-colors ${
                    purposes.includes(p.value)
                      ? 'bg-primary text-primary-foreground border-primary'
                      : 'bg-background text-muted-foreground border-border hover:text-foreground'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>
        </div>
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
          <div className="flex items-center gap-1">
            <Button size="sm" variant="outline" className="h-7 text-[11px] gap-1" onClick={reindexAll} disabled={reindexing || !docs.length}>
              {reindexing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
              Re-index all (semantic)
            </Button>
            <Button size="sm" variant="ghost" onClick={load}>
              <RefreshCw className="h-3.5 w-3.5" />
            </Button>
          </div>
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
                    <Badge variant="secondary" className="h-4 text-[9px]">{d.scope ?? 'role'}</Badge>
                    {(d.purposes ?? []).map((p) => (
                      <Badge key={p} variant="outline" className="h-4 text-[9px]">{p.replace(/_/g, ' ')}</Badge>
                    ))}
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
      <KbLexiconManager />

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
