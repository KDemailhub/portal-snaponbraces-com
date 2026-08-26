/**
 * Ceph-VTO — module index. Lists the analyses the signed-in user can already
 * see (RLS on `ceph_analyses` delegates to can_access_patient) and creates new
 * ones against a project the user can already open. No new access decision.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from '@/lib/router-compat';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogTrigger,
} from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Loader2, Plus, Ruler, Search } from 'lucide-react';
import { toast } from 'sonner';
import { format } from 'date-fns';

interface AnalysisRow {
  id: string;
  patient_id: string;
  title: string | null;
  status: string;
  norm_pack: string | null;
  published_at: string | null;
  updated_at: string;
}

interface ProjectRow { id: string; patient_name: string; patient_id_label: string | null }

export default function Ceph() {
  const navigate = useNavigate();
  const [rows, setRows] = useState<AnalysisRow[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');

  const [open, setOpen] = useState(false);
  const [projects, setProjects] = useState<ProjectRow[]>([]);
  const [projectId, setProjectId] = useState('');
  const [title, setTitle] = useState('');
  const [creating, setCreating] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from('ceph_analyses')
      .select('id, patient_id, title, status, norm_pack, published_at, updated_at')
      .eq('is_deleted', false)
      .order('updated_at', { ascending: false })
      .limit(200);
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
  }, []);

  useEffect(() => { void load(); }, [load]);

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

      <div className="relative max-w-sm">
        <Search className="w-4 h-4 absolute left-2.5 top-2.5 text-muted-foreground" />
        <Input className="pl-8" placeholder="Search analyses" value={q} onChange={(e) => setQ(e.target.value)} />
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
              className="cursor-pointer hover:border-primary/50 transition-colors"
              onClick={() => navigate(`/ceph/${r.id}`)}
            >
              <CardContent className="p-4 space-y-1">
                <div className="flex items-start justify-between gap-2">
                  <span className="font-medium">{r.title || 'Cephalometric analysis'}</span>
                  <Badge variant={r.published_at ? 'default' : 'secondary'}>
                    {r.published_at ? 'published' : r.status}
                  </Badge>
                </div>
                <div className="text-sm">{names[r.patient_id] || 'Project'}</div>
                <div className="text-xs text-muted-foreground">
                  Updated {format(new Date(r.updated_at), 'dd/MM/yyyy HH:mm')}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
