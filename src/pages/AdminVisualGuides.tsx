/**
 * Admin CRUD for Visual Guides — drag-drop upload, inline editing,
 * drag-to-reorder per module, role tagging, soft delete + restore.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from '@/lib/router-compat';
import { DragDropContext, Droppable, Draggable, type DropResult } from '@hello-pangea/dnd';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { useRole } from '@/hooks/useRole';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ArrowLeft, Upload, Trash2, RotateCcw, GripVertical, Save, Loader2, Eye, X } from 'lucide-react';
import { toast } from 'sonner';
import { friendlyUploadError, snapshotPickedFile } from '@/lib/upload-errors';
import { MODULE_TAGS, GUIDE_ROLES, moduleTagLabel } from '@/lib/module-tags';
import {
  fetchAllVisualGuides,
  uploadGuideImage,
  deleteGuideImage,
  type VisualGuide,
} from '@/lib/visual-guides';
import { useAssetUrl } from '@/hooks/useAssetUrl';
import VisualGuideLightbox from '@/components/VisualGuideLightbox';
import Header from '@/components/Header';
import ConfirmDialog from '@/components/ui/confirm-dialog';

function GuideRow({
  guide,
  onChange,
  onSoftDelete,
  onRestore,
  onPreview,
  dragHandleProps,
}: {
  guide: VisualGuide;
  onChange: (patch: Partial<VisualGuide>) => Promise<void>;
  onSoftDelete: () => Promise<void>;
  onRestore: () => Promise<void>;
  onPreview: () => void;
  dragHandleProps: any;
}) {
  const [local, setLocal] = useState(guide);
  const [saving, setSaving] = useState(false);
  const url = useAssetUrl(guide.image_path, 600);

  useEffect(() => setLocal(guide), [guide]);

  const dirty =
    local.name !== guide.name ||
    local.description !== guide.description ||
    local.module_tag !== guide.module_tag ||
    JSON.stringify(local.visible_roles) !== JSON.stringify(guide.visible_roles);

  const save = async () => {
    setSaving(true);
    try {
      await onChange({
        name: local.name,
        description: local.description,
        module_tag: local.module_tag,
        visible_roles: local.visible_roles,
      });
    } finally {
      setSaving(false);
    }
  };

  const toggleRole = (r: string) => {
    setLocal((p) => {
      const has = p.visible_roles.includes(r);
      let next = has ? p.visible_roles.filter((x) => x !== r) : [...p.visible_roles, r];
      if (next.length === 0) next = ['all'];
      return { ...p, visible_roles: next };
    });
  };

  return (
    <Card className={`p-3 ${guide.is_deleted ? 'opacity-60 border-dashed' : ''}`}>
      <div className="flex gap-3">
        <div {...dragHandleProps} className="shrink-0 cursor-grab active:cursor-grabbing p-1 self-start">
          <GripVertical className="w-4 h-4 text-muted-foreground" />
        </div>
        <button
          onClick={onPreview}
          className="shrink-0 w-24 h-24 rounded bg-muted overflow-hidden border border-border hover:border-primary/40 transition-colors"
        >
          {url ? (
            <img src={url} alt={guide.name} className="w-full h-full object-cover" />
          ) : (
            <div className="w-full h-full flex items-center justify-center text-[10px] text-muted-foreground">…</div>
          )}
        </button>
        <div className="flex-1 min-w-0 space-y-2">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            <div className="space-y-1">
              <Label className="text-[10px]">Name</Label>
              <Input
                value={local.name}
                onChange={(e) => setLocal((p) => ({ ...p, name: e.target.value }))}
                className="h-7 text-xs"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-[10px]">Module tag</Label>
              <Select
                value={local.module_tag}
                onValueChange={(v) => setLocal((p) => ({ ...p, module_tag: v }))}
              >
                <SelectTrigger className="h-7 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {MODULE_TAGS.map((m) => (
                    <SelectItem key={m.id} value={m.id} className="text-xs">
                      {m.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="space-y-1">
            <Label className="text-[10px]">Description (optional)</Label>
            <Textarea
              value={local.description ?? ''}
              onChange={(e) => setLocal((p) => ({ ...p, description: e.target.value }))}
              rows={2}
              className="text-xs resize-none"
            />
          </div>
          <div className="space-y-1">
            <Label className="text-[10px]">Visible to roles</Label>
            <div className="flex flex-wrap gap-1">
              {GUIDE_ROLES.map((r) => {
                const active = local.visible_roles.includes(r);
                return (
                  <button
                    key={r}
                    onClick={() => toggleRole(r)}
                    className={`px-2 py-0.5 rounded-full text-[10px] border transition-colors ${
                      active
                        ? 'bg-primary text-primary-foreground border-primary'
                        : 'border-border hover:border-primary/50 text-muted-foreground'
                    }`}
                  >
                    {r}
                  </button>
                );
              })}
            </div>
          </div>
          <div className="flex items-center justify-between gap-2 pt-1">
            <span className="text-[10px] text-muted-foreground">
              Order: {guide.sort_order} · {moduleTagLabel(guide.module_tag)}
            </span>
            <div className="flex items-center gap-1">
              <Button size="sm" variant="ghost" className="h-7 px-2" onClick={onPreview}>
                <Eye className="w-3 h-3 mr-1" /> Preview
              </Button>
              {dirty && (
                <Button size="sm" className="h-7 px-2" onClick={save} disabled={saving}>
                  {saving ? <Loader2 className="w-3 h-3 animate-spin" /> : <Save className="w-3 h-3 mr-1" />}
                  Save
                </Button>
              )}
              {guide.is_deleted ? (
                <Button size="sm" variant="ghost" className="h-7 px-2" onClick={onRestore}>
                  <RotateCcw className="w-3 h-3 mr-1" /> Restore
                </Button>
              ) : (
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-7 px-2 text-destructive hover:text-destructive"
                  onClick={onSoftDelete}
                >
                  <Trash2 className="w-3 h-3" />
                </Button>
              )}
            </div>
          </div>
        </div>
      </div>
    </Card>
  );
}

export default function AdminVisualGuides() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { isAdmin, loading: roleLoading } = useRole();
  const [guides, setGuides] = useState<VisualGuide[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [moduleFilter, setModuleFilter] = useState<string>('all-modules');
  const [showDeleted, setShowDeleted] = useState(false);
  const [preview, setPreview] = useState<VisualGuide | null>(null);
  const [pendingDelete, setPendingDelete] = useState<VisualGuide | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);

  useEffect(() => {
    if (!roleLoading && !isAdmin) navigate('/');
  }, [isAdmin, roleLoading, navigate]);

  const reload = async () => {
    setLoading(true);
    const rows = await fetchAllVisualGuides();
    setGuides(rows);
    setLoading(false);
  };

  useEffect(() => {
    reload();
  }, []);

  const filtered = useMemo(() => {
    let list = guides;
    if (!showDeleted) list = list.filter((g) => !g.is_deleted);
    if (moduleFilter !== 'all-modules') list = list.filter((g) => g.module_tag === moduleFilter);
    return list;
  }, [guides, moduleFilter, showDeleted]);

  const groupedByModule = useMemo(() => {
    const map = new Map<string, VisualGuide[]>();
    for (const g of filtered) {
      const arr = map.get(g.module_tag) ?? [];
      arr.push(g);
      map.set(g.module_tag, arr);
    }
    return map;
  }, [filtered]);

  const handleFiles = async (files: FileList | File[]) => {
    if (!user) return;
    const arr = Array.from(files).filter((f) => f.type.startsWith('image/'));
    if (arr.length === 0) {
      toast.error('Please drop image files only.');
      return;
    }
    setUploading(true);
    try {
      const baseOrder =
        Math.max(0, ...guides.filter((g) => g.module_tag === 'general').map((g) => g.sort_order)) + 1;
      // Each image is an independent attempt: one unreadable pick must not
      // discard the others, and the bytes are copied before uploading.
      const inserts: Record<string, unknown>[] = [];
      const failures: string[] = [];
      for (let i = 0; i < arr.length; i++) {
        const file = arr[i];
        try {
          const safe = await snapshotPickedFile(file);
          const path = await uploadGuideImage(safe);
          inserts.push({
            name: file.name.replace(/\.[^.]+$/, ''),
            description: null,
            image_path: path,
            module_tag: 'general',
            visible_roles: ['all'],
            sort_order: baseOrder + i,
            created_by: user.id,
          });
        } catch (e) {
          failures.push(friendlyUploadError(e, file.name));
        }
      }
      if (inserts.length) {
        const { error } = await supabase.from('visual_guides').insert(inserts as never);
        if (error) throw error;
        toast.success(`Uploaded ${inserts.length} guide${inserts.length === 1 ? '' : 's'}.`);
        await reload();
      }
      failures.forEach((msg) => toast.error(msg));
    } catch (e: any) {
      toast.error(e?.message ?? 'Upload failed.');
    } finally {
      setUploading(false);
    }
  };

  const updateGuide = async (id: string, patch: Partial<VisualGuide>) => {
    const { error } = await supabase.from('visual_guides').update(patch).eq('id', id);
    if (error) {
      toast.error('Save failed.');
      return;
    }
    setGuides((prev) => prev.map((g) => (g.id === id ? { ...g, ...patch } : g)));
    toast.success('Saved.');
  };

  const softDelete = async (g: VisualGuide) => {
    await updateGuide(g.id, { is_deleted: true } as any);
  };

  const restore = async (g: VisualGuide) => {
    await updateGuide(g.id, { is_deleted: false } as any);
  };

  const handleDragEnd = async (result: DropResult) => {
    if (!result.destination) return;
    const moduleTag = result.source.droppableId;
    if (result.destination.droppableId !== moduleTag) return;
    const list = (groupedByModule.get(moduleTag) ?? []).slice();
    const [moved] = list.splice(result.source.index, 1);
    list.splice(result.destination.index, 0, moved);
    // Re-sequence
    const updates = list.map((g, idx) => ({ id: g.id, sort_order: idx }));
    setGuides((prev) =>
      prev.map((g) => {
        const u = updates.find((x) => x.id === g.id);
        return u ? { ...g, sort_order: u.sort_order } : g;
      }),
    );
    await Promise.all(
      updates.map((u) =>
        supabase.from('visual_guides').update({ sort_order: u.sort_order }).eq('id', u.id),
      ),
    );
  };

  return (
    <div className="min-h-screen bg-background">
      <Header title="Visual Guides">
        <Button variant="ghost" size="sm" onClick={() => navigate('/settings')} className="gap-1">
          <ArrowLeft className="w-4 h-4" /> Settings
        </Button>
      </Header>

      <main className="container mx-auto px-4 py-6 max-w-5xl space-y-4">
        <div>
          <h1 className="text-2xl font-bold">Visual help guides</h1>
          <p className="text-sm text-muted-foreground">
            Upload screenshots and diagrams. They appear in the right-side help pane for users whose role
            matches.
          </p>
        </div>

        {/* Drop zone */}
        <Card
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            if (e.dataTransfer.files.length) handleFiles(e.dataTransfer.files);
          }}
          className={`p-6 border-2 border-dashed text-center transition-colors ${
            dragOver ? 'border-primary bg-primary/5' : 'border-border'
          }`}
        >
          <Upload className="w-8 h-8 text-muted-foreground mx-auto mb-2" />
          <p className="text-sm font-medium">Drag & drop images here</p>
          <p className="text-xs text-muted-foreground mb-3">PNG, JPG, GIF, WebP — multi-file supported</p>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={(e) => e.target.files && handleFiles(e.target.files)}
          />
          <Button
            size="sm"
            variant="outline"
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
            className="gap-1"
          >
            {uploading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
            {uploading ? 'Uploading…' : 'Choose files'}
          </Button>
        </Card>

        {/* Filters */}
        <div className="flex items-center gap-2 flex-wrap">
          <Select value={moduleFilter} onValueChange={setModuleFilter}>
            <SelectTrigger className="h-8 w-56 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all-modules" className="text-xs">All modules</SelectItem>
              {MODULE_TAGS.map((m) => (
                <SelectItem key={m.id} value={m.id} className="text-xs">
                  {m.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            size="sm"
            variant={showDeleted ? 'default' : 'outline'}
            className="h-8 text-xs"
            onClick={() => setShowDeleted((p) => !p)}
          >
            {showDeleted ? 'Hide' : 'Show'} deleted
          </Button>
          <Badge variant="secondary" className="text-[10px]">
            {filtered.length} guide{filtered.length === 1 ? '' : 's'}
          </Badge>
        </div>

        {/* List grouped by module, drag-to-reorder within a group */}
        {loading ? (
          <Card className="p-12 text-center text-sm text-muted-foreground">Loading…</Card>
        ) : filtered.length === 0 ? (
          <Card className="p-12 text-center text-sm text-muted-foreground">
            No guides yet. Drop images above to get started.
          </Card>
        ) : (
          <DragDropContext onDragEnd={handleDragEnd}>
            <div className="space-y-6">
              {Array.from(groupedByModule.entries()).map(([modTag, items]) => (
                <div key={modTag}>
                  <div className="flex items-center gap-2 mb-2">
                    <h2 className="text-sm font-semibold">{moduleTagLabel(modTag)}</h2>
                    <Badge variant="outline" className="text-[10px]">{items.length}</Badge>
                  </div>
                  <Droppable droppableId={modTag}>
                    {(provided) => (
                      <div ref={provided.innerRef} {...provided.droppableProps} className="space-y-2">
                        {items.map((g, idx) => (
                          <Draggable key={g.id} draggableId={g.id} index={idx}>
                            {(prov) => (
                              <div ref={prov.innerRef} {...prov.draggableProps}>
                                <GuideRow
                                  guide={g}
                                  dragHandleProps={prov.dragHandleProps}
                                  onChange={(patch) => updateGuide(g.id, patch)}
                                  onSoftDelete={async () => { setPendingDelete(g); }}
                                  onRestore={() => restore(g)}
                                  onPreview={() => setPreview(g)}
                                />
                              </div>
                            )}
                          </Draggable>
                        ))}
                        {provided.placeholder}
                      </div>
                    )}
                  </Droppable>
                </div>
              ))}
            </div>
          </DragDropContext>
        )}
      </main>

      <VisualGuideLightbox
        open={!!preview}
        guide={preview}
        list={filtered}
        onClose={() => setPreview(null)}
        onNavigate={setPreview}
      />
      <ConfirmDialog
        open={!!pendingDelete}
        onOpenChange={(o) => { if (!o) setPendingDelete(null); }}
        title="Move guide to trash?"
        description={pendingDelete ? `"${pendingDelete.name}" will be hidden and can be restored from the trash view.` : ''}
        confirmLabel="Move to trash"
        destructive
        onConfirm={async () => { if (pendingDelete) { await softDelete(pendingDelete); setPendingDelete(null); } }}
      />
    </div>
  );
}
