/**
 * AI & Knowledge Operations — restricted internal surface.
 *
 * Holds the two things ordinary knowledge managers must never see:
 *  1. Internal AI guidance (prompt, extraction, classification, transcript
 *     repair, safety, routing, model behaviour). Never citable, never listed
 *     to users, never downloadable.
 *  2. Indexing health and retrieval diagnostics.
 *
 * Access needs the separate internal-AI right; the server re-checks it.
 */
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { toast } from 'sonner';
import { Brain, Loader2, Play, Pause, Trash2, ShieldCheck, Activity, Save } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { supabase } from '@/integrations/supabase/client';
import {
  kbGuidanceSave, kbGuidanceState, kbGuidanceDelete, kbOpsSnapshot, kbIsolationCheck,
} from '@/lib/kb-admin.functions';
import { KB_GUIDANCE_KINDS, KB_REGIONS } from '@/lib/kb-governance';
import { formatProjectDateTime } from '@/lib/format';

interface GuidanceRow {
  id: string;
  title: string;
  guidance_kind: string;
  module_tag: string;
  region: string;
  environment: string;
  body: string;
  version: number;
  status: string;
  updated_at: string;
}

const MODULE_CHOICES = ['general', 'clinical', 'production', 'billing', 'appointments', 'crm', 'knowledge'];

export default function AdminKnowledgeOps() {
  const qc = useQueryClient();
  const callSave = useServerFn(kbGuidanceSave);
  const callState = useServerFn(kbGuidanceState);
  const callDelete = useServerFn(kbGuidanceDelete);
  const callSnapshot = useServerFn(kbOpsSnapshot);
  const callIsolation = useServerFn(kbIsolationCheck);

  const [busy, setBusy] = useState<string | null>(null);
  const [editing, setEditing] = useState<GuidanceRow | null>(null);
  const [form, setForm] = useState({
    title: '', guidance_kind: 'prompt', module_tag: 'general',
    region: 'global', environment: 'production' as 'production' | 'testing', body: '',
  });

  const guidance = useQuery({
    queryKey: ['kb-internal-guidance'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('kb_internal_guidance')
        .select('id, title, guidance_kind, module_tag, region, environment, body, version, status, updated_at')
        .order('updated_at', { ascending: false })
        .limit(200);
      if (error) throw error;
      return (data ?? []) as unknown as GuidanceRow[];
    },
  });

  const ops = useQuery({
    queryKey: ['kb-ops-snapshot'],
    queryFn: () => callSnapshot({ data: {} } as never),
  });

  const [isolation, setIsolation] = useState<Array<{ name: string; passed: boolean; detail: string }> | null>(null);

  async function save() {
    if (!form.title.trim() || form.body.trim().length < 10) {
      toast.error('Add a title and the guidance text.');
      return;
    }
    setBusy('save');
    try {
      await callSave({ data: { ...form, id: editing?.id } });
      toast.success(editing ? 'Guidance updated' : 'Guidance saved as draft');
      setEditing(null);
      setForm({ title: '', guidance_kind: 'prompt', module_tag: 'general', region: 'global', environment: 'production', body: '' });
      qc.invalidateQueries({ queryKey: ['kb-internal-guidance'] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not save');
    } finally {
      setBusy(null);
    }
  }

  async function setStatus(row: GuidanceRow, status: 'draft' | 'active' | 'retired') {
    setBusy(row.id);
    try {
      await callState({ data: { id: row.id, status } });
      toast.success(`Guidance ${status}`);
      qc.invalidateQueries({ queryKey: ['kb-internal-guidance'] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Refused');
    } finally {
      setBusy(null);
    }
  }

  async function remove(row: GuidanceRow) {
    if (!window.confirm(`Delete "${row.title}"?`)) return;
    setBusy(row.id);
    try {
      await callDelete({ data: { id: row.id } });
      toast.success('Deleted');
      qc.invalidateQueries({ queryKey: ['kb-internal-guidance'] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Refused');
    } finally {
      setBusy(null);
    }
  }

  async function runIsolation() {
    setBusy('isolation');
    try {
      const res = await callIsolation({ data: {} } as never);
      setIsolation(res.checks);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Check failed');
    } finally {
      setBusy(null);
    }
  }

  const snap = ops.data;

  return (
    <div className="p-4 md:p-6 space-y-4 max-w-5xl mx-auto">
      <div>
        <h1 className="text-xl font-semibold flex items-center gap-2">
          <Brain className="h-5 w-5 text-primary" /> AI &amp; Knowledge Operations
        </h1>
        <p className="text-sm text-muted-foreground mt-1">
          Internal machinery only. Nothing here is shown to users or offered as a source in an answer.
        </p>
      </div>

      <Tabs defaultValue="guidance">
        <TabsList>
          <TabsTrigger value="guidance">Internal guidance</TabsTrigger>
          <TabsTrigger value="health">Indexing health</TabsTrigger>
          <TabsTrigger value="checks">Isolation checks</TabsTrigger>
        </TabsList>

        <TabsContent value="guidance" className="pt-4 space-y-4">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">{editing ? `Edit: ${editing.title}` : 'New guidance'}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="grid gap-3 md:grid-cols-2">
                <div className="space-y-1.5 md:col-span-2">
                  <Label>Title</Label>
                  <Input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
                </div>
                <div className="space-y-1.5">
                  <Label>Kind</Label>
                  <Select value={form.guidance_kind} onValueChange={(v) => setForm({ ...form, guidance_kind: v })}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {KB_GUIDANCE_KINDS.map((k) => <SelectItem key={k.value} value={k.value}>{k.label}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label>Module</Label>
                  <Select value={form.module_tag} onValueChange={(v) => setForm({ ...form, module_tag: v })}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {MODULE_CHOICES.map((m) => <SelectItem key={m} value={m}>{m}</SelectItem>)}
                    </SelectContent>
                  </Select>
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
                  <Label>Environment</Label>
                  <Select value={form.environment}
                          onValueChange={(v) => setForm({ ...form, environment: v as 'production' | 'testing' })}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="production">Production</SelectItem>
                      <SelectItem value="testing">Testing only</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="space-y-1.5">
                <Label>Guidance text</Label>
                <Textarea rows={7} value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })}
                          placeholder="Instructions the model follows silently…" />
              </div>
              <div className="flex gap-2">
                <Button onClick={save} disabled={busy === 'save'}>
                  {busy === 'save' ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <Save className="h-4 w-4 mr-1" />}
                  {editing ? 'Update' : 'Save draft'}
                </Button>
                {editing && (
                  <Button variant="ghost" onClick={() => {
                    setEditing(null);
                    setForm({ title: '', guidance_kind: 'prompt', module_tag: 'general', region: 'global', environment: 'production', body: '' });
                  }}>Cancel</Button>
                )}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-base">Guidance entries</CardTitle></CardHeader>
            <CardContent className="space-y-2">
              {guidance.isLoading && <div className="h-16 rounded bg-muted animate-pulse" />}
              {guidance.error && (
                <p className="text-sm text-destructive">
                  You do not have access to internal guidance. {(guidance.error as Error).message}
                </p>
              )}
              {(guidance.data ?? []).length === 0 && !guidance.isLoading && (
                <p className="text-sm text-muted-foreground">No internal guidance yet.</p>
              )}
              {(guidance.data ?? []).map((g) => (
                <div key={g.id} className="rounded-lg border p-3 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-medium truncate">{g.title}</span>
                        <Badge variant="outline" className="text-[10px]">v{g.version}</Badge>
                        <Badge variant={g.status === 'active' ? 'default' : 'outline'} className="text-[10px]">
                          {g.status}
                        </Badge>
                        {g.environment === 'testing' && <Badge variant="outline" className="text-[10px]">testing</Badge>}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {g.guidance_kind.replace(/_/g, ' ')} · {g.module_tag} · {g.region} · updated {formatProjectDateTime(g.updated_at)}
                      </p>
                      <p className="text-xs text-muted-foreground line-clamp-2 mt-1">{g.body}</p>
                    </div>
                    {busy === g.id && <Loader2 className="h-4 w-4 animate-spin shrink-0" />}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {g.status !== 'active' && (
                      <Button size="sm" onClick={() => setStatus(g, 'active')} disabled={busy === g.id}>
                        <Play className="h-3.5 w-3.5 mr-1" /> Activate
                      </Button>
                    )}
                    {g.status === 'active' && (
                      <Button size="sm" variant="outline" onClick={() => setStatus(g, 'retired')} disabled={busy === g.id}>
                        <Pause className="h-3.5 w-3.5 mr-1" /> Retire
                      </Button>
                    )}
                    <Button size="sm" variant="ghost" onClick={() => {
                      setEditing(g);
                      setForm({
                        title: g.title, guidance_kind: g.guidance_kind, module_tag: g.module_tag,
                        region: g.region, environment: g.environment === 'testing' ? 'testing' : 'production', body: g.body,
                      });
                    }}>Edit</Button>
                    <Button size="sm" variant="ghost" className="text-destructive" onClick={() => remove(g)} disabled={busy === g.id}>
                      <Trash2 className="h-3.5 w-3.5 mr-1" /> Delete
                    </Button>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="health" className="pt-4">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base flex items-center gap-2"><Activity className="h-4 w-4" /> Indexing health</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {ops.isLoading && <div className="h-20 rounded bg-muted animate-pulse" />}
              {ops.error && <p className="text-sm text-destructive">{(ops.error as Error).message}</p>}
              {snap && (
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                  {[
                    ['Documents', snap.documents], ['Published', snap.published], ['Drafts', snap.drafts],
                    ['Archived', snap.archived], ['Extraction failures', snap.extraction_failures],
                    ['Awaiting index', snap.awaiting_index], ['Sections', snap.chunks],
                    ['Sections with vectors', snap.chunks_with_vectors], ['Active guidance', snap.guidance_active],
                    ['Terminology entries', snap.lexicon_active],
                  ].map(([label, value]) => (
                    <div key={String(label)} className="rounded-lg border p-3">
                      <div className="text-xs text-muted-foreground">{label}</div>
                      <div className="text-xl font-semibold tabular-nums">{value as number}</div>
                    </div>
                  ))}
                </div>
              )}
              {snap?.recent_history?.length ? (
                <div className="space-y-1">
                  <div className="text-xs uppercase tracking-wide text-muted-foreground">Recent activity</div>
                  {snap.recent_history.map((h: { id: string; action: string; created_at: string }) => (
                    <div key={h.id} className="flex justify-between text-xs border-b py-1 last:border-0">
                      <span className="capitalize">{h.action.replace(/_/g, ' ')}</span>
                      <span className="text-muted-foreground">{formatProjectDateTime(h.created_at)}</span>
                    </div>
                  ))}
                </div>
              ) : null}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="checks" className="pt-4">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base flex items-center gap-2"><ShieldCheck className="h-4 w-4" /> Isolation checks</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <p className="text-xs text-muted-foreground">
                Proves internal guidance cannot be reached as a citable document and that every published document is
                genuinely current.
              </p>
              <Button onClick={runIsolation} disabled={busy === 'isolation'}>
                {busy === 'isolation' ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <ShieldCheck className="h-4 w-4 mr-1" />}
                Run checks
              </Button>
              {isolation?.map((c) => (
                <div key={c.name} className="flex items-center justify-between gap-2 rounded border p-2 text-sm">
                  <span>{c.name}</span>
                  <Badge variant={c.passed ? 'default' : 'destructive'}>{c.passed ? 'Pass' : 'Fail'} · {c.detail}</Badge>
                </div>
              ))}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
