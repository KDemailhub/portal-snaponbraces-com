import PageHeader from '@/components/layout/PageHeader';
import { bucketPolicy } from '@/lib/upload-limits';
/**
 * Tools Library — admin upload form, list, edit, and access management.
 * Files go into private `tools` storage bucket; metadata in public.tools.
 * Apps (.html/.zip) are sanitised before save by the get-tool-asset signing layer (read-time check).
 */
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from '@/lib/router-compat';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useRole } from '@/hooks/useRole';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { ArrowLeft, Plus, Trash2, Pencil, Wrench, FileText, Image as ImageIcon, AppWindow, Loader2, Eye } from 'lucide-react';
import { toast } from 'sonner';
import { logAction } from '@/lib/audit';
import UserMultiPicker, { useRoleCounts } from '@/components/UserMultiPicker';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import ToolCategoryAccessCard from '@/components/admin/ToolCategoryAccessCard';

const ROLE_OPTIONS = ['admin','doctor','coordinator','receptionist','customer_agent','sales','production','designer','dispatch','accounts','lab','clinic','user','patient'];
const MAX_TOTAL = 50 * 1024 * 1024; // 50 MB

/** Extensions the library accepts. Keep ACCEPT_ATTR in sync. */
const ALLOWED_EXT = [
  // web / mini-apps
  'html','htm','css','js','json','zip','woff','woff2',
  // documents
  'pdf','csv','txt','md','doc','docx','xls','xlsx','xlsm','ppt','pptx',
  // images
  'png','jpg','jpeg','svg','webp','gif','heic',
  // media
  'mp4','webm','mp3','m4a','wav',
];
const ACCEPT_ATTR = ALLOWED_EXT.map(e => `.${e}`).join(',');

const humanSize = (bytes: number) =>
  bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;

interface Tool {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  kind: 'document' | 'image' | 'app';
  storage_path: string;
  entry_file: string | null;
  version: number;
  icon: string | null;
  category: string | null;
  visibility: 'everyone' | 'roles' | 'users';
  allowed_roles: string[];
  allowed_user_ids: string[];
  is_active: boolean;
  is_deleted: boolean;
  created_at: string;
}

const slugify = (s: string) =>
  s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || `tool-${Date.now()}`;

function kindIcon(kind: Tool['kind']) {
  if (kind === 'document') return <FileText className="w-4 h-4" />;
  if (kind === 'image') return <ImageIcon className="w-4 h-4" />;
  return <AppWindow className="w-4 h-4" />;
}

export default function ToolsLibrary() {
  const { isAdmin, loading } = useRole();
  const navigate = useNavigate();
  const qc = useQueryClient();

  useEffect(() => {
    if (!loading && !isAdmin) navigate('/');
  }, [isAdmin, loading, navigate]);

  const { data: tools = [], isLoading } = useQuery({
    queryKey: ['tools', 'admin'],
    enabled: isAdmin,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('tools')
        .select('*')
        .eq('is_deleted', false)
        .order('created_at', { ascending: false });
      if (error) throw error;
      return (data || []) as Tool[];
    },
  });

  const [openForm, setOpenForm] = useState(false);
  const [editing, setEditing] = useState<Tool | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<Tool | null>(null);

  const openCreate = () => { setEditing(null); setOpenForm(true); };
  const openEdit = (t: Tool) => { setEditing(t); setOpenForm(true); };

  const onSaved = () => { setOpenForm(false); qc.invalidateQueries({ queryKey: ['tools'] }); };

  const archive = (t: Tool) => {
    if ((t.storage_path || '').startsWith('native://')) {
      toast.error('This is a built-in module. Switch it off instead — deleting its library entry would remove the only way to grant it.');
      return;
    }
    setArchiveTarget(t);
  };

  const doArchive = async () => {
    if (!archiveTarget) return;
    const { error } = await supabase.from('tools').update({ is_deleted: true, is_active: false }).eq('id', archiveTarget.id);
    if (error) { toast.error(error.message); return; }
    await logAction({
      action: 'tool.archive', target_type: 'tool', target_id: archiveTarget.id, target_name: archiveTarget.title,
      user_id: (await supabase.auth.getUser()).data.user?.id || '', user_name: 'admin',
      details: 'Archived tool', severity: 'normal',
    });
    toast.success('Archived');
    qc.invalidateQueries({ queryKey: ['tools'] });
    setArchiveTarget(null);
  };

  const toggleActive = async (t: Tool) => {
    const { error } = await supabase.from('tools').update({ is_active: !t.is_active }).eq('id', t.id);
    if (error) { toast.error(error.message); return; }
    qc.invalidateQueries({ queryKey: ['tools'] });
  };

  return (
    <div className="container mx-auto p-4 md:p-6 max-w-6xl space-y-4">
      <PageHeader
        breadcrumbs={[{ label: 'Home', to: '/home' }, { label: 'Admin', to: '/settings' }, { label: 'Tools Library' }]}
        title="Tools Library"
        description="Documents, images & sandboxed mini-apps you assign to specific roles or users."
        actions={<Button onClick={openCreate}><Plus className="w-4 h-4 mr-1" />Add Tool</Button>}
      />

      <ToolCategoryAccessCard />

      {isLoading ? (
        <div className="text-sm text-muted-foreground">Loading…</div>
      ) : tools.length === 0 ? (
        <Card><CardContent className="p-8 text-center text-muted-foreground">No tools yet. Add a document, image, or self-contained HTML app.</CardContent></Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {tools.map(t => {
            // A built-in module lives in the application itself; the library row is
            // only its permission handle. Deleting it would strand every non-admin
            // login with no way to grant access back, so it is switched off instead.
            const builtIn = (t.storage_path || '').startsWith('native://');
            return (
            <Card key={t.id} className={!t.is_active ? 'opacity-60' : ''}>
              <CardHeader className="pb-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    {kindIcon(t.kind)}
                    <CardTitle className="text-base truncate">{t.title}</CardTitle>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {builtIn && <Badge variant="default">Built-in</Badge>}
                    <Badge variant="outline" className="capitalize">{t.kind}</Badge>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                {t.description && <p className="text-muted-foreground line-clamp-2">{t.description}</p>}
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <Badge variant="secondary">v{t.version}</Badge>
                  <Badge variant="secondary" className="capitalize">{t.visibility}</Badge>
                  {t.visibility === 'roles' && t.allowed_roles?.slice(0, 3).map(r => <Badge key={r} variant="outline" className="text-xs">{r}</Badge>)}
                  {t.visibility === 'users' && <Badge variant="outline" className="text-xs">{t.allowed_user_ids?.length || 0} users</Badge>}
                </div>
                {builtIn && (
                  <p className="text-xs text-muted-foreground">
                    Part of the application, not an uploaded file. Switching it off closes it for everyone except platform
                    administrators; nothing is lost and switching it back on restores access. It cannot be deleted.
                  </p>
                )}
                <div className="flex items-center gap-2 pt-2 border-t">
                  <div className="flex items-center gap-2">
                    <Switch checked={t.is_active} onCheckedChange={() => toggleActive(t)} />
                    <span className="text-xs text-muted-foreground">{t.is_active ? 'Active' : 'Off'}</span>
                  </div>
                  <div className="ml-auto flex gap-1">
                    <Button size="sm" variant="ghost" onClick={() => navigate(`/tools/${t.slug}`)}><Eye className="w-3.5 h-3.5" /></Button>
                    <Button size="sm" variant="ghost" onClick={() => openEdit(t)}><Pencil className="w-3.5 h-3.5" /></Button>
                    {!builtIn && (
                      <Button size="sm" variant="ghost" onClick={() => archive(t)}><Trash2 className="w-3.5 h-3.5 text-destructive" /></Button>
                    )}
                  </div>
                </div>
              </CardContent>
            </Card>
            );
          })}

        </div>
      )}

      <Dialog open={openForm} onOpenChange={setOpenForm}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader><DialogTitle>{editing ? 'Edit Tool' : 'Add Tool'}</DialogTitle></DialogHeader>
          <ToolForm
            tool={editing}
            onSaved={onSaved}
            onCancel={() => setOpenForm(false)}
            categories={[...new Set(tools.map(t => t.category || 'general'))].sort()}
          />
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={!!archiveTarget}
        onOpenChange={(o) => { if (!o) setArchiveTarget(null); }}
        title={archiveTarget ? `Archive "${archiveTarget.title}"?` : 'Archive Tool?'}
        description="Users will no longer see this tool."
        confirmLabel="Archive"
        destructive
        onConfirm={doArchive}
      />
    </div>
  );
}

function ToolForm({ tool, onSaved, onCancel, categories }: {
  tool: Tool | null; onSaved: () => void; onCancel: () => void; categories: string[];
}) {
  const [title, setTitle] = useState(tool?.title || '');
  const [description, setDescription] = useState(tool?.description || '');
  const [kind, setKind] = useState<Tool['kind']>(tool?.kind || 'document');
  const [category, setCategory] = useState(tool?.category || 'general');
  const [newCategory, setNewCategory] = useState('');
  const [icon, setIcon] = useState(tool?.icon || 'Wrench');
  const [visibility, setVisibility] = useState<Tool['visibility']>(tool?.visibility || 'everyone');
  const [allowedRoles, setAllowedRoles] = useState<string[]>(tool?.allowed_roles || []);
  const [allowedUserIds, setAllowedUserIds] = useState<string[]>(tool?.allowed_user_ids || []);
  const [file, setFile] = useState<File | null>(null);
  const [entryFile, setEntryFile] = useState(tool?.entry_file || 'index.html');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const categoryOptions = useMemo(
    () => [...new Set([...categories, 'general', ...(tool?.category ? [tool.category] : [])])].sort(),
    [categories, tool?.category],
  );

  const toggleRole = (r: string) => setAllowedRoles(s => s.includes(r) ? s.filter(x => x !== r) : [...s, r]);
  const roleCounts = useRoleCounts();

  const submit = async () => {
    const fail = (msg: string) => { setFormError(msg); toast.error(msg); };
    setFormError(null);
    if (!title.trim()) return fail('Title is required');
    if (!tool && !file) return fail('Select a file to upload');
    if (file && file.size > MAX_TOTAL) return fail(`File too large — ${humanSize(file.size)}, max 50 MB`);

    setSaving(true);
    try {
      const effectiveCategory = (newCategory.trim() || category || 'general').trim();
      const userId = (await supabase.auth.getUser()).data.user?.id;

      let slug = tool?.slug || slugify(title);
      if (!tool) {
        // Avoid unique-constraint errors on duplicate titles.
        const { data: existing } = await supabase
          .from('tools').select('slug').like('slug', `${slug}%`);
        const taken = new Set((existing || []).map((r: any) => r.slug));
        if (taken.has(slug)) {
          let n = 2;
          while (taken.has(`${slug}-${n}`)) n++;
          slug = `${slug}-${n}`;
        }
      }

      let storagePath = tool?.storage_path || '';
      let version = tool?.version || 1;

      if (file) {
        version = (tool?.version || 0) + 1;
        const ext = file.name.split('.').pop()?.toLowerCase() || 'bin';
        if (!ALLOWED_EXT.includes(ext)) {
          throw new Error(`Unsupported file type .${ext}. Allowed: ${ALLOWED_EXT.join(', ')}`);
        }
        if (file.size > bucketPolicy('tools').maxBytes) {
          throw new Error(`“${file.name}” is too large — the limit for a tool file is 25 MB.`);
        }
        const folder = `${slug}/v${version}`;
        const filename = kind === 'app' && ext === 'html' ? (entryFile || 'index.html') : `file.${ext}`;
        storagePath = folder;
        const fullPath = `${folder}/${filename}`;
        const { error: upErr } = await supabase.storage.from('tools').upload(fullPath, file, { upsert: true, contentType: file.type || undefined });
        if (upErr) throw new Error(`Upload failed: ${upErr.message}`);
      }

      const userIds = allowedUserIds.filter(Boolean);

      const payload = {
        slug,
        title: title.trim(),
        description: description.trim() || null,
        kind,
        storage_path: storagePath,
        entry_file: kind === 'app' ? (entryFile || 'index.html') : null,
        version,
        icon,
        category: effectiveCategory,
        visibility,
        allowed_roles: visibility === 'roles' ? allowedRoles : [],
        allowed_user_ids: visibility === 'users' ? userIds : [],
        created_by: userId,
        is_active: tool?.is_active ?? true,
      };

      let savedId = tool?.id || '';
      if (tool) {
        const { error } = await supabase.from('tools').update(payload).eq('id', tool.id);
        if (error) throw new Error(error.message);
      } else {
        const { data, error } = await supabase.from('tools').insert(payload).select('id').single();
        if (error) throw new Error(error.message);
        savedId = data.id;
      }

      // Audit logging must never make a successful save look like a failure.
      try {
        await logAction({
          action: tool ? 'tool.update' : 'tool.create', target_type: 'tool',
          target_id: savedId, target_name: title,
          user_id: userId || '', user_name: 'admin',
          details: tool ? `v${version}` : `kind=${kind} visibility=${visibility}`, severity: 'normal',
        });
      } catch (logErr) {
        console.warn('tool audit log failed', logErr);
      }

      toast.success(tool ? 'Tool updated' : 'Tool added');
      onSaved();
    } catch (e: any) {
      const msg = e?.message || e?.error_description || 'Save failed';
      setFormError(msg);
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-3">
      <div>
        <Label>Title</Label>
        <Input value={title} onChange={e => setTitle(e.target.value)} placeholder="e.g. Cephalometric Analyzer" />
      </div>
      <div>
        <Label>Description</Label>
        <Textarea value={description} onChange={e => setDescription(e.target.value)} rows={2} />
      </div>
      <div className="grid grid-cols-3 gap-2">
        <div>
          <Label>Kind</Label>
          <Select value={kind} onValueChange={(v: any) => setKind(v)}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="document">Document</SelectItem>
              <SelectItem value="image">Image</SelectItem>
              <SelectItem value="app">App (HTML)</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div>
          <Label>Category</Label>
          <Select value={category} onValueChange={(v) => { setCategory(v); if (v !== '__new') setNewCategory(''); }}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              {categoryOptions.map(c => <SelectItem key={c} value={c} className="capitalize">{c}</SelectItem>)}
              <SelectItem value="__new">+ New category…</SelectItem>
            </SelectContent>
          </Select>
          {category === '__new' && (
            <Input className="mt-1" value={newCategory} onChange={e => setNewCategory(e.target.value)} placeholder="New category name" />
          )}
        </div>
        <div>
          <Label>Icon (lucide)</Label>
          <Input value={icon} onChange={e => setIcon(e.target.value)} />
        </div>
      </div>
      {kind === 'app' && (
        <div>
          <Label>Entry file</Label>
          <Input value={entryFile} onChange={e => setEntryFile(e.target.value)} placeholder="index.html" />
        </div>
      )}
      <div>
        <Label>Upload file {tool && '(leave empty to keep current)'}</Label>
        <Input type="file" onChange={e => { setFormError(null); setFile(e.target.files?.[0] || null); e.target.value = ''; }} accept={ACCEPT_ATTR} />
        {file && (
          <p className="text-xs mt-1 flex items-center gap-1">
            <span className="font-medium truncate max-w-[60%]">{file.name}</span>
            <span className={file.size > MAX_TOTAL ? 'text-destructive' : 'text-muted-foreground'}>({humanSize(file.size)})</span>
          </p>
        )}
        <p className="text-xs text-muted-foreground mt-1">
          Max 50 MB. Documents (PDF, Word, Excel, PowerPoint, CSV), images, audio/video, or a self-contained HTML app.
          Apps run inside a sandboxed iframe with no access to your data.
        </p>
      </div>

      <div>
        <Label>Visibility</Label>
        <Select value={visibility} onValueChange={(v: any) => setVisibility(v)}>
          <SelectTrigger><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="everyone">Everyone signed in</SelectItem>
            <SelectItem value="roles">Specific roles</SelectItem>
            <SelectItem value="users">Specific users (UIDs)</SelectItem>
          </SelectContent>
        </Select>
      </div>
      {visibility === 'roles' && (
        <div className="space-y-2">
          <div className="flex flex-wrap gap-1.5">
            {ROLE_OPTIONS.map(r => (
              <Badge key={r} variant={allowedRoles.includes(r) ? 'default' : 'outline'}
                className="cursor-pointer capitalize" onClick={() => toggleRole(r)}>
                {r}
                <span className="ml-1 text-[10px] opacity-70">({roleCounts[r] || 0})</span>
              </Badge>
            ))}
          </div>
          {allowedRoles.length > 0 && (
            <p className="text-xs text-muted-foreground">
              Will be visible to ~{allowedRoles.reduce((sum, r) => sum + (roleCounts[r] || 0), 0)} user(s) across selected roles.
            </p>
          )}
        </div>
      )}
      {visibility === 'users' && (
        <div>
          <Label className="mb-1 block">Select users</Label>
          <UserMultiPicker value={allowedUserIds} onChange={setAllowedUserIds} />
        </div>
      )}

      {formError && (
        <div className="rounded-md border border-destructive/40 bg-destructive/10 p-2 text-xs text-destructive whitespace-pre-wrap break-words">
          {formError}
        </div>
      )}

      <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-2 border-t">
        <Button variant="outline" onClick={onCancel} disabled={saving}>Cancel</Button>
        <Button onClick={submit} disabled={saving}>
          {saving && <Loader2 className="w-4 h-4 mr-1 animate-spin" />}
          {tool ? 'Save Changes' : 'Add Tool'}
        </Button>
      </div>
    </div>
  );
}
