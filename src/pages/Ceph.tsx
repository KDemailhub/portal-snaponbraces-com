/**
 * Ceph-VTO — module index. Lists the analyses the signed-in user can already
 * see (RLS on `ceph_analyses` delegates to can_access_patient) and creates new
 * ones against a project the user can already open. No new access decision.
 *
 * Admins additionally get management of existing analyses: rename, unpublish,
 * archive and restore. Archiving is a soft delete (`is_deleted`), so nothing is
 * destroyed and a published plan section keeps rendering its stored snapshot.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from '@/lib/router-compat';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogTrigger,
} from '@/components/ui/dialog';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Archive, ArchiveRestore, FolderOpen, Image as ImageIcon, Loader2, MoreVertical, Pencil, Plus, Ruler, Search, Trash2, Undo2 } from 'lucide-react';
import { toast } from 'sonner';
import { format } from 'date-fns';
import { useUserScope } from '@/hooks/useUserScope';

interface AnalysisRow {
  id: string;
  patient_id: string;
  title: string | null;
  status: string;
  norm_pack: string | null;
  published_at: string | null;
  updated_at: string;
  is_deleted?: boolean;
  image_asset_id?: string | null;
  plan_id?: string | null;
}


interface ProjectRow { id: string; patient_name: string; patient_id_label: string | null }

export default function Ceph() {
  const navigate = useNavigate();
  const { isAdmin } = useUserScope();
  const [rows, setRows] = useState<AnalysisRow[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [renaming, setRenaming] = useState<AnalysisRow | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [confirming, setConfirming] = useState<AnalysisRow | null>(null);
  const [purging, setPurging] = useState<AnalysisRow | null>(null);
  const [purgeText, setPurgeText] = useState('');
  const [purgeBusy, setPurgeBusy] = useState(false);


  const [open, setOpen] = useState(false);
  const [projects, setProjects] = useState<ProjectRow[]>([]);
  const [projectId, setProjectId] = useState('');
  const [title, setTitle] = useState('');
  const [creating, setCreating] = useState(false);


  const load = useCallback(async () => {
    setLoading(true);
    let query = supabase
      .from('ceph_analyses')
      .select('id, patient_id, title, status, norm_pack, published_at, updated_at, is_deleted, image_asset_id, plan_id')
      .order('updated_at', { ascending: false })
      .limit(200);
    // soft-delete-ok: admins may deliberately review archived analyses
    if (!(isAdmin && showArchived)) query = query.eq('is_deleted', false);
    const { data, error } = await query;
    if (error) toast.error(error.message);
    const list = (data || []) as AnalysisRow[];
    setRows(list);
    const ids = [...new Set(list.map((r) => r.patient_id))];
    if (ids.length) {
      const { data: pats } = await supabase
        // soft-delete-ok: name lookup for analyses that exist, archived projects included
        .from('patients')
        .select('id, patient_name')
        .in('id', ids)
        .limit(200);
      const map: Record<string, string> = {};
      (pats || []).forEach((p) => { map[p.id] = p.patient_name; });
      setNames(map);
    }
    setLoading(false);
  }, [isAdmin, showArchived]);

  useEffect(() => { void load(); }, [load]);

  const patch = async (r: AnalysisRow, values: Record<string, unknown>, msg: string) => {
    const { error } = await supabase.from('ceph_analyses').update(values as never).eq('id', r.id);
    if (error) { toast.error(error.message); return; }
    toast.success(msg);
    await load();
  };

  const rename = async () => {
    if (!renaming) return;
    const next = renameValue.trim();
    if (!next) { toast.error('A title is required.'); return; }
    await patch(renaming, { title: next }, 'Title updated.');
    setRenaming(null);
  };

  /**
   * Permanent delete — platform admins only, and only for an already archived
   * analysis. It removes the VTO scenarios and the analysis row. Reports that were
   * published into a treatment plan are untouched: that plan holds its own fixed
   * copy of the report, so links already sent keep working.
   */
  const purge = async () => {
    if (!purging) return;
    setPurgeBusy(true);
    const { error: sErr } = await supabase.from('ceph_vto_scenarios').delete().eq('analysis_id', purging.id);
    if (sErr) { setPurgeBusy(false); toast.error(sErr.message); return; }
    const { error } = await supabase.from('ceph_analyses').delete().eq('id', purging.id);
    setPurgeBusy(false);
    if (error) { toast.error(error.message); return; }
    toast.success('Analysis deleted permanently.');
    setPurging(null);
    setPurgeText('');
    await load();
  };



  // Project list is whatever RLS already lets this login read — the picker adds
  // no filter of its own.
  useEffect(() => {
    if (!open || projects.length) return;
    void (async () => {
      const { data } = await supabase
        .from('patients')
        .select('id, patient_name, patient_id_label')
        .is('archived_at', null)
        .order('created_at', { ascending: false })
        .limit(200);
      setProjects((data || []) as ProjectRow[]);
    })();
  }, [open, projects.length]);

  const create = async () => {
    if (!projectId) { toast.error('Pick a project first'); return; }
    setCreating(true);
    const { data: { user } } = await supabase.auth.getUser();
    const { data, error } = await supabase
      .from('ceph_analyses')
      .insert({
        patient_id: projectId,
        title: title.trim() || 'Cephalometric analysis',
        created_by: user?.id ?? null,
      } as never)
      .select('id')
      .single();
    setCreating(false);
    if (error || !data) { toast.error(error?.message || 'Could not create analysis'); return; }
    setOpen(false);
    navigate(`/ceph/${data.id}`);
  };

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (!needle) return rows;
    return rows.filter((r) =>
      (r.title || '').toLowerCase().includes(needle) ||
      (names[r.patient_id] || '').toLowerCase().includes(needle));
  }, [rows, q, names]);

  return (
    <div className="p-4 md:p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold flex items-center gap-2">
            <Ruler className="w-5 h-5 text-primary" /> Ceph-VTO
          </h1>
          <p className="text-sm text-muted-foreground">
            Cephalometric analysis and VTO simulation on projects you already have access to.
          </p>
        </div>
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild>
            <Button><Plus className="w-4 h-4 mr-1" /> New analysis</Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader><DialogTitle>New cephalometric analysis</DialogTitle></DialogHeader>
            <div className="space-y-3">
              <div className="space-y-1">
                <label className="text-sm font-medium">Project</label>
                <Select value={projectId} onValueChange={setProjectId}>
                  <SelectTrigger><SelectValue placeholder="Select a project" /></SelectTrigger>
                  <SelectContent>
                    {projects.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.patient_name}{p.patient_id_label ? ` · ${p.patient_id_label}` : ''}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {!projects.length && (
                  <p className="text-xs text-muted-foreground">
                    No projects are visible to you yet.
                  </p>
                )}
              </div>
              <div className="space-y-1">
                <label className="text-sm font-medium">Title</label>
                <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Cephalometric analysis" />
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
              <Button onClick={create} disabled={creating || !projectId}>
                {creating && <Loader2 className="w-4 h-4 mr-1 animate-spin" />} Create
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>

      <div className="flex flex-wrap items-center gap-4">
        <div className="relative max-w-sm flex-1 min-w-[220px]">
          <Search className="w-4 h-4 absolute left-2.5 top-2.5 text-muted-foreground" />
          <Input className="pl-8" placeholder="Search analyses" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        {isAdmin && (
          <div className="flex items-center gap-2">
            <Switch id="ceph-archived" checked={showArchived} onCheckedChange={setShowArchived} />
            <Label htmlFor="ceph-archived" className="text-sm">Show archived</Label>
          </div>
        )}
      </div>

      {loading ? (
        <div className="flex items-center gap-2 text-muted-foreground text-sm">
          <Loader2 className="w-4 h-4 animate-spin" /> Loading analyses…
        </div>
      ) : filtered.length === 0 ? (
        <Card><CardContent className="p-8 text-center text-sm text-muted-foreground">
          No analyses yet. Create one to start tracing.
        </CardContent></Card>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((r) => (
            <Card
              key={r.id}
              role={r.is_deleted ? undefined : 'button'}
              tabIndex={r.is_deleted ? undefined : 0}
              onClick={r.is_deleted ? undefined : () => navigate(`/ceph/${r.id}`)}
              onKeyDown={r.is_deleted ? undefined : (e) => {
                if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); navigate(`/ceph/${r.id}`); }
              }}
              className={`transition-colors ${r.is_deleted
                ? 'opacity-70 border-dashed'
                : 'cursor-pointer hover:border-primary/50 hover:bg-accent/30 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring'}`}
            >
              <CardContent className="p-4 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-medium truncate">{r.title || 'Cephalometric analysis'}</p>
                    <p className="text-sm text-muted-foreground truncate">{names[r.patient_id] || 'Project'}</p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <Badge variant={r.is_deleted ? 'outline' : r.published_at ? 'default' : 'secondary'}>
                      {r.is_deleted ? 'archived' : r.published_at ? 'published' : r.status}
                    </Badge>
                    {isAdmin && (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            size="icon" variant="ghost" className="h-7 w-7" aria-label="Manage analysis"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <MoreVertical className="w-4 h-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
                          <DropdownMenuItem onClick={() => { setRenaming(r); setRenameValue(r.title || ''); }}>
                            <Pencil className="w-3.5 h-3.5 mr-2" /> Rename
                          </DropdownMenuItem>
                          {r.published_at && (
                            <DropdownMenuItem
                              onClick={() => void patch(r, { published_at: null, status: 'draft' }, 'Analysis unpublished.')}
                            >
                              <Undo2 className="w-3.5 h-3.5 mr-2" /> Unpublish
                            </DropdownMenuItem>
                          )}
                          {r.is_deleted ? (
                            <>
                              <DropdownMenuItem onClick={() => void patch(r, { is_deleted: false }, 'Analysis restored.')}>
                                <ArchiveRestore className="w-3.5 h-3.5 mr-2" /> Restore
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                className="text-destructive"
                                onClick={() => { setPurging(r); setPurgeText(''); }}
                              >
                                <Trash2 className="w-3.5 h-3.5 mr-2" /> Delete permanently
                              </DropdownMenuItem>
                            </>
                          ) : (
                            <DropdownMenuItem className="text-destructive" onClick={() => setConfirming(r)}>
                              <Archive className="w-3.5 h-3.5 mr-2" /> Archive
                            </DropdownMenuItem>
                          )}

                        </DropdownMenuContent>
                      </DropdownMenu>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                  <ImageIcon className="w-3.5 h-3.5" />
                  {r.image_asset_id ? 'Radiograph attached' : 'No radiograph yet'}
                  <span aria-hidden>·</span>
                  Updated {format(new Date(r.updated_at), 'dd/MM/yyyy HH:mm')}
                </div>

                {r.is_deleted ? (
                  <p className="text-xs text-muted-foreground">
                    Archived — restore it from the menu to work on it again.
                  </p>
                ) : (
                  <Button
                    size="sm" variant="outline" className="w-full"
                    onClick={(e) => { e.stopPropagation(); navigate(`/ceph/${r.id}`); }}
                  >
                    <FolderOpen className="w-3.5 h-3.5 mr-1" /> Open
                  </Button>
                )}
              </CardContent>
            </Card>
          ))}

        </div>
      )}

      <Dialog open={!!renaming} onOpenChange={(v) => { if (!v) setRenaming(null); }}>
        <DialogContent>
          <DialogHeader><DialogTitle>Rename analysis</DialogTitle></DialogHeader>
          <Input value={renameValue} onChange={(e) => setRenameValue(e.target.value)} placeholder="Cephalometric analysis" />
          <DialogFooter>
            <Button variant="outline" onClick={() => setRenaming(null)}>Cancel</Button>
            <Button onClick={() => void rename()}>Save</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!confirming} onOpenChange={(v) => { if (!v) setConfirming(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Archive this analysis?</AlertDialogTitle>
            <AlertDialogDescription>
              It disappears from the module list but nothing is destroyed — you can restore it from “Show archived”.
              Any report already published into a treatment plan keeps working, because that plan holds its own fixed copy.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (confirming) void patch(confirming, { is_deleted: true }, 'Analysis archived.');
                setConfirming(null);
              }}
            >
              Archive
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog open={!!purging} onOpenChange={(v) => { if (!v) { setPurging(null); setPurgeText(''); } }}>
        <DialogContent>
          <DialogHeader><DialogTitle>Delete permanently?</DialogTitle></DialogHeader>
          <div className="space-y-3 text-sm">
            <p>
              This removes “{purging?.title || 'Cephalometric analysis'}” on{' '}
              <span className="font-medium">{purging ? names[purging.patient_id] || 'this project' : ''}</span>{' '}
              and all of its VTO scenarios. It cannot be undone.
            </p>
            <p className="text-muted-foreground">
              Any report already published into a treatment plan keeps working — that plan holds its own fixed copy,
              so links you have already sent stay valid.
            </p>
            <div className="space-y-1">
              <Label htmlFor="ceph-purge" className="text-xs">Type DELETE to confirm</Label>
              <Input id="ceph-purge" value={purgeText} onChange={(e) => setPurgeText(e.target.value)} placeholder="DELETE" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => { setPurging(null); setPurgeText(''); }}>Cancel</Button>
            <Button
              variant="destructive"
              disabled={purgeText.trim().toUpperCase() !== 'DELETE' || purgeBusy}
              onClick={() => void purge()}
            >
              {purgeBusy && <Loader2 className="w-4 h-4 mr-1 animate-spin" />} Delete permanently
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

    </div>

  );
}
