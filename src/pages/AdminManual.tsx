/**
 * Admin editor for the Help Manual.
 *
 * Admins can create, edit, and delete topics. Topics support markdown bodies
 * and optional (module, action) tags so they appear only for users who can
 * actually do that thing. Roles array empty = visible to everyone signed in.
 */
import { useEffect, useState } from 'react';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Plus, Save, Trash2, Eye, ArrowLeft } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { fetchManualTopics, renderMarkdown, type ManualTopic } from '@/lib/manual';
import { useNavigate } from 'react-router-dom';
import { useToast } from '@/hooks/use-toast';
import Header from '@/components/Header';

const MODULES = ['clinical','design','production','dispatch','invoicing','finance','crm','communications','assets','kanban','audit','settings','presets','kiosk'];
const ACTIONS = ['view','create','edit','approve','delete','export','administer'];

const empty = (): Partial<ManualTopic> => ({
  slug: '', title: '', body_markdown: '', module: null, action: null,
  roles: [], route_hints: [], order: 100,
});

export default function AdminManual() {
  const [topics, setTopics] = useState<ManualTopic[]>([]);
  const [editing, setEditing] = useState<Partial<ManualTopic> | null>(null);
  const [preview, setPreview] = useState(false);
  const [loading, setLoading] = useState(true);
  const navigate = useNavigate();
  const { toast } = useToast();

  const reload = async () => {
    setLoading(true);
    setTopics(await fetchManualTopics());
    setLoading(false);
  };

  useEffect(() => { reload(); }, []);

  const save = async () => {
    if (!editing?.slug || !editing?.title) {
      toast({ title: 'Slug and title are required', variant: 'destructive' });
      return;
    }
    const payload = {
      slug: editing.slug,
      title: editing.title,
      body_markdown: editing.body_markdown || '',
      module: editing.module || null,
      action: editing.action || null,
      roles: editing.roles || [],
      route_hints: editing.route_hints || [],
      order: editing.order ?? 100,
    };
    const { error } = editing.id
      ? await (supabase as any).from('manual_topics').update(payload).eq('id', editing.id)
      : await (supabase as any).from('manual_topics').insert(payload);
    if (error) {
      toast({ title: 'Save failed', description: error.message, variant: 'destructive' });
      return;
    }
    toast({ title: 'Saved' });
    setEditing(null);
    reload();
  };

  const remove = async (id: string) => {
    if (!confirm('Delete this topic?')) return;
    const { error } = await (supabase as any).from('manual_topics').delete().eq('id', id);
    if (error) {
      toast({ title: 'Delete failed', description: error.message, variant: 'destructive' });
      return;
    }
    toast({ title: 'Deleted' });
    if (editing?.id === id) setEditing(null);
    reload();
  };

  const updateField = <K extends keyof ManualTopic>(k: K, v: ManualTopic[K]) => {
    setEditing(prev => ({ ...(prev || empty()), [k]: v }));
  };

  return (
    <div className="min-h-screen bg-background">
      <Header title="Manage Help Manual" />
      <div className="container mx-auto px-4 py-6">
        <div className="flex items-center justify-between mb-4">
          <h1 className="text-xl font-semibold">Help manual editor</h1>
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" onClick={() => navigate(-1)} className="gap-1">
              <ArrowLeft className="w-4 h-4" /> Back
            </Button>
            <Button size="sm" onClick={() => { setEditing(empty()); setPreview(false); }} className="gap-1">
              <Plus className="w-4 h-4" /> New topic
            </Button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-[280px_1fr] gap-4">
          <Card className="p-2 h-[calc(100vh-180px)] flex flex-col">
            <ScrollArea className="flex-1">
              <div className="space-y-0.5 pr-1">
                {loading ? (
                  <div className="text-xs text-muted-foreground px-2 py-4">Loading…</div>
                ) : topics.length === 0 ? (
                  <div className="text-xs text-muted-foreground px-2 py-4">No topics yet.</div>
                ) : topics.map(t => (
                  <button
                    key={t.id}
                    onClick={() => { setEditing(t); setPreview(false); }}
                    className={`w-full text-left text-sm px-2.5 py-2 rounded-md ${
                      editing?.id === t.id ? 'bg-primary/10 text-primary font-medium' : 'hover:bg-muted'
                    }`}
                  >
                    <div className="truncate">{t.title}</div>
                    <div className="flex gap-1 mt-0.5 flex-wrap">
                      {t.module && <Badge variant="outline" className="text-[10px] py-0 px-1">{t.module}.{t.action}</Badge>}
                      {t.roles.length > 0 && <Badge variant="secondary" className="text-[10px] py-0 px-1">{t.roles.join(',')}</Badge>}
                    </div>
                  </button>
                ))}
              </div>
            </ScrollArea>
          </Card>

          <Card className="p-4 h-[calc(100vh-180px)] overflow-auto">
            {!editing ? (
              <div className="text-sm text-muted-foreground">Pick a topic to edit, or create a new one.</div>
            ) : (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <Label className="text-xs">Slug</Label>
                    <Input value={editing.slug || ''} onChange={e => updateField('slug', e.target.value)} className="h-8" />
                  </div>
                  <div>
                    <Label className="text-xs">Title</Label>
                    <Input value={editing.title || ''} onChange={e => updateField('title', e.target.value)} className="h-8" />
                  </div>
                  <div>
                    <Label className="text-xs">Module</Label>
                    <select className="w-full h-8 text-sm border rounded-md px-2 bg-background"
                      value={editing.module || ''}
                      onChange={e => updateField('module', (e.target.value || null) as ManualTopic['module'])}>
                      <option value="">— none —</option>
                      {MODULES.map(m => <option key={m} value={m}>{m}</option>)}
                    </select>
                  </div>
                  <div>
                    <Label className="text-xs">Action</Label>
                    <select className="w-full h-8 text-sm border rounded-md px-2 bg-background"
                      value={editing.action || ''}
                      onChange={e => updateField('action', (e.target.value || null) as ManualTopic['action'])}>
                      <option value="">— none —</option>
                      {ACTIONS.map(a => <option key={a} value={a}>{a}</option>)}
                    </select>
                  </div>
                  <div>
                    <Label className="text-xs">Roles (comma-sep, empty = all)</Label>
                    <Input
                      value={(editing.roles || []).join(',')}
                      onChange={e => updateField('roles', e.target.value.split(',').map(s => s.trim()).filter(Boolean))}
                      className="h-8"
                      placeholder="admin, doctor"
                    />
                  </div>
                  <div>
                    <Label className="text-xs">Route hints (comma-sep)</Label>
                    <Input
                      value={(editing.route_hints || []).join(',')}
                      onChange={e => updateField('route_hints', e.target.value.split(',').map(s => s.trim()).filter(Boolean))}
                      className="h-8"
                      placeholder="/billing, /crm"
                    />
                  </div>
                  <div>
                    <Label className="text-xs">Order</Label>
                    <Input
                      type="number"
                      value={editing.order ?? 100}
                      onChange={e => updateField('order', parseInt(e.target.value, 10) || 100)}
                      className="h-8"
                    />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <Label className="text-xs">Body (markdown)</Label>
                    <Button variant="ghost" size="sm" className="h-6 gap-1 text-xs" onClick={() => setPreview(p => !p)}>
                      <Eye className="w-3 h-3" /> {preview ? 'Edit' : 'Preview'}
                    </Button>
                  </div>
                  {preview ? (
                    <div
                      className="border rounded-md p-3 bg-muted/30 min-h-[200px] prose-sm max-w-none [&_p]:text-sm [&_li]:text-sm"
                      dangerouslySetInnerHTML={{ __html: renderMarkdown(editing.body_markdown || '') }}
                    />
                  ) : (
                    <Textarea
                      value={editing.body_markdown || ''}
                      onChange={e => updateField('body_markdown', e.target.value)}
                      rows={14}
                      className="font-mono text-xs"
                    />
                  )}
                </div>

                <div className="flex items-center justify-between pt-2 border-t">
                  <div>
                    {editing.id && (
                      <Button variant="destructive" size="sm" onClick={() => remove(editing.id!)} className="gap-1">
                        <Trash2 className="w-3.5 h-3.5" /> Delete
                      </Button>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <Button variant="ghost" size="sm" onClick={() => setEditing(null)}>Cancel</Button>
                    <Button size="sm" onClick={save} className="gap-1">
                      <Save className="w-3.5 h-3.5" /> Save
                    </Button>
                  </div>
                </div>
              </div>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
