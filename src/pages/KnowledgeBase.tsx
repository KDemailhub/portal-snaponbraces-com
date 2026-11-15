/**
 * Knowledge Base — the single governed surface for citable reference content.
 *
 * Everything here is content a person may be shown and that an answer may
 * cite. Internal AI guidance (prompts, extraction and safety rules) is NOT
 * managed here: it lives behind AI & Knowledge Operations, which only a
 * platform administrator can open.
 *
 * Tabs follow the approved governance flow:
 *   Library → Add content → Review → Terminology → History
 *
 * Every write goes through a server function that re-checks the caller's
 * knowledge permission; the buttons below only decide what is worth showing.
 */
import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { toast } from 'sonner';
import {
  BookOpen, Loader2, Upload, FileText, RefreshCw, Send, CheckCircle2, XCircle,
  Archive, RotateCcw, Trash2, ExternalLink, Layers, AlertTriangle,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import { supabase } from '@/integrations/supabase/client';
import { usePermissions } from '@/hooks/usePermissions';
import { kbSave, kbDecide, kbDelete, kbSourceLink } from '@/lib/kb-admin.functions';
import { kbIngest } from '@/lib/kb-ingest.functions';
import KbLexiconManager from '@/components/knowledge/KbLexiconManager';
import PendingFilePreview from '@/components/PendingFilePreview';
import { formatProjectDateTime } from '@/lib/format';
import {
  KB_CONTENT_TYPES, KB_REGIONS, KB_SCOPES, KB_SOURCE_BUCKET, KB_USES,
  kbContentTypeLabel, kbReviewWarning, kbStateLabel, kbUseLabel,
} from '@/lib/kb-governance';

const ROLE_CHOICES = [
  'all', 'admin', 'user', 'lab', 'clinic', 'doctor', 'production', 'coordinator',
  'dispatch', 'designer', 'customer_agent', 'accounts', 'sales',
] as const;

const MODULE_CHOICES = [
  'general', 'clinical', 'production', 'billing', 'appointments', 'crm',
  'inventory', 'assets', 'dispatch', 'knowledge',
] as const;

interface DocRow {
  id: string;
  title: string | null;
  summary: string | null;
  status: string;
  publication_state: string;
  content_type: string;
  uses: string[] | null;
  scope: string;
  visible_roles: string[] | null;
  module_tag: string | null;
  org_id: string | null;
  region: string | null;
  version: string | null;
  effective_from: string | null;
  review_due: string | null;
  archived_at: string | null;
  superseded_by: string | null;
  storage_path: string | null;
  created_at: string;
  processed_at: string | null;
  decision_reason: string | null;
}

const STATE_TONE: Record<string, string> = {
  published: 'bg-emerald-500/10 text-emerald-600 border-emerald-500/30',
  approved: 'bg-blue-500/10 text-blue-600 border-blue-500/30',
  submitted: 'bg-amber-500/10 text-amber-600 border-amber-500/30',
  rejected: 'bg-destructive/10 text-destructive border-destructive/30',
  draft: '',
  archived: 'bg-muted text-muted-foreground',
  superseded: 'bg-muted text-muted-foreground',
};

export default function KnowledgeBase() {
  const qc = useQueryClient();
  const { can } = usePermissions();
  const canCreate = can('knowledge', 'create') || can('knowledge', 'administer');
  const canReview = can('knowledge', 'review') || can('knowledge', 'approve') || can('knowledge', 'administer');
  const canApprove = can('knowledge', 'approve') || can('knowledge', 'administer');
  const canAdminister = can('knowledge', 'administer');

  const callSave = useServerFn(kbSave);
  const callDecide = useServerFn(kbDecide);
  const callDelete = useServerFn(kbDelete);
  const callSource = useServerFn(kbSourceLink);
  const callIngest = useServerFn(kbIngest);

  const [busy, setBusy] = useState<string | null>(null);

  const docs = useQuery({
    queryKey: ['kb-documents-governed'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('kb_documents')
        .select('id, title, summary, status, publication_state, content_type, uses, scope, visible_roles, module_tag, org_id, region, version, effective_from, review_due, archived_at, superseded_by, storage_path, created_at, processed_at, decision_reason')
        .order('created_at', { ascending: false })
        .limit(300);
      if (error) throw error;
      return (data ?? []) as unknown as DocRow[];
    },
  });

  const orgs = useQuery({
    queryKey: ['kb-orgs'],
    queryFn: async () => {
      const { data } = await supabase.from('organisations').select('id, name').order('name').limit(200);
      return data ?? [];
    },
  });

  const history = useQuery({
    queryKey: ['kb-history'],
    queryFn: async () => {
      const { data } = await supabase
        .from('kb_history')
        .select('id, doc_id, guidance_id, action, from_state, to_state, detail, created_at')
        .order('created_at', { ascending: false })
        .limit(100);
      return data ?? [];
    },
  });

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['kb-documents-governed'] });
    qc.invalidateQueries({ queryKey: ['kb-history'] });
  };

  /* ------------------------------------------------------------ add content */
  const [form, setForm] = useState({
    title: '',
    content_type: 'reference',
    uses: ['reference_answer'] as string[],
    scope: 'role' as 'role' | 'org' | 'public',
    visible_roles: ['all'] as string[],
    org_id: '' as string,
    module_tag: 'general',
    region: 'global',
    version: '1.0',
    effective_from: '',
    review_due: '',
    raw_text: '',
    confirmed: false,
  });
  const [file, setFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);

  const toggleIn = (list: string[], value: string) =>
    list.includes(value) ? list.filter((v) => v !== value) : [...list, value];

  async function submitNew() {
    if (!form.title.trim()) { toast.error('Give the content a title.'); return; }
    if (!form.confirmed) { toast.error('Confirm it holds no patient or project information.'); return; }
    if (!form.raw_text.trim() && !file) { toast.error('Paste text or choose a file.'); return; }
    setSaving(true);
    try {
      let storagePath: string | null = null;
      let mime: string | null = null;
      if (file) {
        const { data: session } = await supabase.auth.getUser();
        const uid = session.user?.id ?? 'unknown';
        storagePath = `${uid}/${Date.now()}-${file.name.replace(/[^\w.\-]/g, '_')}`;
        const { error: upErr } = await supabase.storage.from(KB_SOURCE_BUCKET).upload(storagePath, file, { upsert: false });
        if (upErr) throw new Error(upErr.message);
        mime = file.type || null;
      }
      const res = await callSave({
        data: {
          title: form.title,
          content_type: form.content_type,
          uses: form.uses,
          scope: form.scope,
          visible_roles: form.visible_roles,
          org_id: form.scope === 'org' ? (form.org_id || null) : null,
          module_tag: form.module_tag,
          region: form.region,
          version: form.version,
          owner_user_id: null,
          reviewer_user_id: null,
          effective_from: form.effective_from || null,
          review_due: form.review_due || null,
          raw_text: form.raw_text || null,
          storage_path: storagePath,
          mime_type: mime,
          no_patient_data: true,
        },
      });
      toast.success('Draft saved. Indexing the content…');
      await callIngest({ data: { doc_id: res.doc_id, raw_text: form.raw_text || undefined } })
        .then(() => toast.success('Indexed. Submit it for review when ready.'))
        .catch((e) => toast.error(e instanceof Error ? e.message : 'Indexing failed'));
      setForm({ ...form, title: '', raw_text: '', confirmed: false });
      setFile(null);
      refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not save the draft');
    } finally {
      setSaving(false);
    }
  }

  /* -------------------------------------------------------------- decisions */
  async function decide(doc: DocRow, decision: 'submit' | 'approve' | 'publish' | 'reject' | 'archive' | 'restore') {
    let reason: string | null = null;
    if (decision === 'reject' || decision === 'archive') {
      reason = window.prompt(decision === 'reject' ? 'What needs changing?' : 'Why is this being archived?');
      if (!reason?.trim()) return;
    }
    setBusy(doc.id);
    try {
      await callDecide({ data: { doc_id: doc.id, decision, reason } });
      toast.success(`${doc.title ?? 'Document'} — ${decision}d`);
      refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'That change was refused');
    } finally {
      setBusy(null);
    }
  }

  async function reindex(doc: DocRow) {
    setBusy(doc.id);
    try {
      const res = await callIngest({ data: { doc_id: doc.id } });
      toast.success(`Indexed ${res.chunks} section(s)`);
      refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Indexing failed');
    } finally {
      setBusy(null);
    }
  }

  async function openSource(doc: DocRow) {
    setBusy(doc.id);
    try {
      const res = await callSource({ data: { doc_id: doc.id } });
      if (res.url) window.open(res.url, '_blank', 'noopener');
      else toast.error('No stored source file for this document.');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not open the source');
    } finally {
      setBusy(null);
    }
  }

  async function removeDoc(doc: DocRow) {
    if (!window.confirm(`Delete draft "${doc.title}"? This cannot be undone.`)) return;
    setBusy(doc.id);
    try {
      await callDelete({ data: { doc_id: doc.id } });
      toast.success('Deleted');
      refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Delete refused');
    } finally {
      setBusy(null);
    }
  }

  const grouped = useMemo(() => {
    const rows = docs.data ?? [];
    return {
      live: rows.filter((d) => d.publication_state === 'published'),
      pipeline: rows.filter((d) => ['draft', 'submitted', 'approved', 'rejected'].includes(d.publication_state)),
      retired: rows.filter((d) => ['archived', 'superseded'].includes(d.publication_state)),
      submitted: rows.filter((d) => d.publication_state === 'submitted'),
    };
  }, [docs.data]);

  const orgName = (id: string | null) =>
    id ? ((orgs.data ?? []).find((o) => o.id === id)?.name ?? 'Organisation') : 'All organisations';

  function DocCard({ doc }: { doc: DocRow }) {
    const warn = kbReviewWarning(doc.review_due);
    const working = busy === doc.id;
    return (
      <div className="rounded-lg border p-3 space-y-2">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-medium truncate">{doc.title ?? 'Untitled'}</span>
              <Badge variant="outline" className="text-[10px]">v{doc.version ?? '1.0'}</Badge>
              <Badge variant="outline" className={`text-[10px] ${STATE_TONE[doc.publication_state] ?? ''}`}>
                {kbStateLabel(doc.publication_state)}
              </Badge>
              {doc.status !== 'ready' && (
                <Badge variant="outline" className="text-[10px]">not indexed</Badge>
              )}
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              {kbContentTypeLabel(doc.content_type)} · {doc.module_tag ?? 'general'} · {doc.region ?? 'global'} · {orgName(doc.org_id)}
            </p>
            <p className="text-xs text-muted-foreground">
              Uses: {(doc.uses ?? []).map(kbUseLabel).join(', ') || '—'} · Audience:{' '}
              {doc.scope === 'public' ? 'everyone signed in' : (doc.visible_roles ?? ['all']).join(', ')}
            </p>
            {warn && (
              <p className="text-xs text-amber-600 flex items-center gap-1 mt-1">
                <AlertTriangle className="h-3 w-3" /> {warn}
              </p>
            )}
            {doc.decision_reason && (
              <p className="text-xs text-muted-foreground mt-1">Note: {doc.decision_reason}</p>
            )}
          </div>
          {working && <Loader2 className="h-4 w-4 animate-spin shrink-0" />}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {canCreate && ['draft', 'rejected'].includes(doc.publication_state) && (
            <Button size="sm" variant="outline" disabled={working} onClick={() => decide(doc, 'submit')}>
              <Send className="h-3.5 w-3.5 mr-1" /> Submit for review
            </Button>
          )}
          {canApprove && doc.publication_state === 'submitted' && (
            <>
              <Button size="sm" disabled={working} onClick={() => decide(doc, 'approve')}>
                <CheckCircle2 className="h-3.5 w-3.5 mr-1" /> Approve
              </Button>
              <Button size="sm" variant="outline" disabled={working} onClick={() => decide(doc, 'reject')}>
                <XCircle className="h-3.5 w-3.5 mr-1" /> Request changes
              </Button>
            </>
          )}
          {canApprove && doc.publication_state === 'approved' && (
            <Button size="sm" disabled={working} onClick={() => decide(doc, 'publish')}>
              <BookOpen className="h-3.5 w-3.5 mr-1" /> Publish
            </Button>
          )}
          {canApprove && doc.publication_state === 'published' && (
            <Button size="sm" variant="outline" disabled={working} onClick={() => decide(doc, 'archive')}>
              <Archive className="h-3.5 w-3.5 mr-1" /> Archive
            </Button>
          )}
          {canApprove && doc.publication_state === 'archived' && (
            <Button size="sm" variant="outline" disabled={working} onClick={() => decide(doc, 'restore')}>
              <RotateCcw className="h-3.5 w-3.5 mr-1" /> Restore
            </Button>
          )}
          {canCreate && (
            <Button size="sm" variant="ghost" disabled={working} onClick={() => reindex(doc)}>
              <RefreshCw className="h-3.5 w-3.5 mr-1" /> Re-index
            </Button>
          )}
          {doc.storage_path && (
            <Button size="sm" variant="ghost" disabled={working} onClick={() => openSource(doc)}>
              <ExternalLink className="h-3.5 w-3.5 mr-1" /> Open source
            </Button>
          )}
          {canAdminister && doc.publication_state !== 'published' && (
            <Button size="sm" variant="ghost" className="text-destructive" disabled={working} onClick={() => removeDoc(doc)}>
              <Trash2 className="h-3.5 w-3.5 mr-1" /> Delete
            </Button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="p-4 md:p-6 space-y-4 max-w-5xl mx-auto">
      <div>
        <h1 className="text-xl font-semibold flex items-center gap-2">
          <BookOpen className="h-5 w-5 text-primary" /> Knowledge Base
        </h1>
        <p className="text-sm text-muted-foreground mt-1">
          Approved reference content people can be shown and answers can cite. Never add patient or project
          information here.
        </p>
      </div>

      <Tabs defaultValue="library">
        <TabsList className="flex-wrap h-auto">
          <TabsTrigger value="library">Library</TabsTrigger>
          {canCreate && <TabsTrigger value="add">Add content</TabsTrigger>}
          {canReview && <TabsTrigger value="review">Review {grouped.submitted.length ? `(${grouped.submitted.length})` : ''}</TabsTrigger>}
          {canAdminister && <TabsTrigger value="terminology">Terminology</TabsTrigger>}
          {canReview && <TabsTrigger value="history">History</TabsTrigger>}
        </TabsList>

        {/* ------------------------------------------------------- library */}
        <TabsContent value="library" className="space-y-4 pt-4">
          {docs.isLoading && <div className="h-24 rounded bg-muted animate-pulse" />}
          {docs.error && (
            <p className="text-sm text-destructive">Could not load the library. {(docs.error as Error).message}</p>
          )}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">Published ({grouped.live.length})</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {grouped.live.length === 0 && (
                <p className="text-sm text-muted-foreground">Nothing is published yet, so no answers can be given.</p>
              )}
              {grouped.live.map((d) => <DocCard key={d.id} doc={d} />)}
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">Drafts &amp; in review ({grouped.pipeline.length})</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {grouped.pipeline.length === 0 && <p className="text-sm text-muted-foreground">Nothing in progress.</p>}
              {grouped.pipeline.map((d) => <DocCard key={d.id} doc={d} />)}
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">Archived &amp; replaced ({grouped.retired.length})</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {grouped.retired.length === 0 && <p className="text-sm text-muted-foreground">Nothing archived.</p>}
              {grouped.retired.map((d) => <DocCard key={d.id} doc={d} />)}
            </CardContent>
          </Card>
        </TabsContent>

        {/* --------------------------------------------------- add content */}
        {canCreate && (
          <TabsContent value="add" className="pt-4">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base">Add content</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid gap-3 md:grid-cols-2">
                  <div className="space-y-1.5 md:col-span-2">
                    <Label>Title</Label>
                    <Input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })}
                           placeholder="e.g. Thermoforming checks before packaging" />
                  </div>
                  <div className="space-y-1.5">
                    <Label>What is it?</Label>
                    <Select value={form.content_type} onValueChange={(v) => setForm({ ...form, content_type: v })}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {KB_CONTENT_TYPES.map((c) => <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label>Area</Label>
                    <Select value={form.module_tag} onValueChange={(v) => setForm({ ...form, module_tag: v })}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {MODULE_CHOICES.map((m) => <SelectItem key={m} value={m}>{m}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label>Version</Label>
                    <Input value={form.version} onChange={(e) => setForm({ ...form, version: e.target.value })} />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Region</Label>
                    <Select value={form.region} onValueChange={(v) => setForm({ ...form, region: v })}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {KB_REGIONS.map((r) => <SelectItem key={r} value={r}>{r}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label>Effective from</Label>
                    <Input type="date" value={form.effective_from}
                           onChange={(e) => setForm({ ...form, effective_from: e.target.value })} />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Review due</Label>
                    <Input type="date" value={form.review_due}
                           onChange={(e) => setForm({ ...form, review_due: e.target.value })} />
                  </div>
                </div>

                <Separator />

                <div className="space-y-2">
                  <Label>Where may it be used?</Label>
                  <div className="flex flex-wrap gap-4">
                    {KB_USES.map((u) => (
                      <label key={u.value} className="flex items-center gap-2 text-sm">
                        <Checkbox checked={form.uses.includes(u.value)}
                                  onCheckedChange={() => setForm({ ...form, uses: toggleIn(form.uses, u.value) })} />
                        {u.label}
                      </label>
                    ))}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Content approved for one use is never searched for another.
                  </p>
                </div>

                <div className="space-y-2">
                  <Label>Who may read it?</Label>
                  <Select value={form.scope} onValueChange={(v) => setForm({ ...form, scope: v as 'role' | 'org' | 'public' })}>
                    <SelectTrigger className="md:w-72"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {KB_SCOPES.map((s) => <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>)}
                    </SelectContent>
                  </Select>
                  {form.scope === 'org' && (
                    <Select value={form.org_id} onValueChange={(v) => setForm({ ...form, org_id: v })}>
                      <SelectTrigger className="md:w-72"><SelectValue placeholder="Choose the organisation" /></SelectTrigger>
                      <SelectContent>
                        {(orgs.data ?? []).map((o) => <SelectItem key={o.id} value={o.id}>{o.name}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  )}
                  {form.scope !== 'public' && (
                    <div className="flex flex-wrap gap-3 pt-1">
                      {ROLE_CHOICES.map((r) => (
                        <label key={r} className="flex items-center gap-1.5 text-xs">
                          <Checkbox checked={form.visible_roles.includes(r)}
                                    onCheckedChange={() => setForm({ ...form, visible_roles: toggleIn(form.visible_roles, r) })} />
                          {r}
                        </label>
                      ))}
                    </div>
                  )}
                </div>

                <Separator />

                <div className="space-y-1.5">
                  <Label>Paste the content</Label>
                  <Textarea rows={8} value={form.raw_text}
                            onChange={(e) => setForm({ ...form, raw_text: e.target.value })}
                            placeholder="Paste the guide, SOP or policy text…" />
                </div>
                <div className="space-y-1.5">
                  <Label>…or attach a file</Label>
                  <Input type="file" accept=".txt,.md,.pdf,.doc,.docx,.png,.jpg,.jpeg"
                         onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
                  {file && (
                    <p className="text-xs text-muted-foreground flex items-center gap-1">
                      <FileText className="h-3 w-3" /> <PendingFilePreview file={file} /> — stored privately; links are issued only when an
                      authorised person opens it.
                    </p>
                  )}
                </div>

                <label className="flex items-start gap-2 text-sm">
                  <Checkbox checked={form.confirmed}
                            onCheckedChange={(v) => setForm({ ...form, confirmed: v === true })} />
                  <span>I confirm this content holds no patient or project information.</span>
                </label>

                <Button onClick={submitNew} disabled={saving}>
                  {saving ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <Upload className="h-4 w-4 mr-1" />}
                  Save draft &amp; index
                </Button>
                <p className="text-xs text-muted-foreground">
                  Saving never publishes. Someone with approval rights must review and publish it before it can answer
                  anyone's question.
                </p>
              </CardContent>
            </Card>
          </TabsContent>
        )}

        {/* -------------------------------------------------------- review */}
        {canReview && (
          <TabsContent value="review" className="pt-4 space-y-3">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base">Submitted for review ({grouped.submitted.length})</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                {grouped.submitted.length === 0 && (
                  <p className="text-sm text-muted-foreground">Nothing is waiting for review.</p>
                )}
                {grouped.submitted.map((d) => (
                  <div key={d.id} className="space-y-2">
                    <DocCard doc={d} />
                    {d.summary && (
                      <p className="text-xs text-muted-foreground border-l-2 pl-2 ml-1">{d.summary}</p>
                    )}
                  </div>
                ))}
              </CardContent>
            </Card>
            {!canApprove && (
              <p className="text-xs text-muted-foreground">
                You can review content here. Publishing needs approval rights.
              </p>
            )}
          </TabsContent>
        )}

        {/* --------------------------------------------------- terminology */}
        {canAdminister && (
          <TabsContent value="terminology" className="pt-4">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base flex items-center gap-2">
                  <Layers className="h-4 w-4" /> Terminology
                </CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-xs text-muted-foreground mb-3">
                  Correct spellings and spoken variants used to repair dictated notes. These entries are never offered
                  as a citation or a policy document.
                </p>
                <KbLexiconManager />
              </CardContent>
            </Card>
          </TabsContent>
        )}

        {/* ------------------------------------------------------- history */}
        {canReview && (
          <TabsContent value="history" className="pt-4">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base">History</CardTitle>
              </CardHeader>
              <CardContent className="space-y-1.5">
                {(history.data ?? []).length === 0 && (
                  <p className="text-sm text-muted-foreground">No activity recorded yet.</p>
                )}
                {(history.data ?? []).map((h) => (
                  <div key={h.id} className="flex items-center justify-between gap-2 text-xs border-b py-1.5 last:border-0">
                    <span className="capitalize">{String(h.action).replace(/_/g, ' ')}</span>
                    <span className="text-muted-foreground">
                      {h.to_state ? `→ ${kbStateLabel(h.to_state)} · ` : ''}{formatProjectDateTime(h.created_at)}
                    </span>
                  </div>
                ))}
              </CardContent>
            </Card>
          </TabsContent>
        )}
      </Tabs>
    </div>
  );
}
