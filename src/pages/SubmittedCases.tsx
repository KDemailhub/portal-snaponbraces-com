import { useState, useEffect, useMemo, useRef } from 'react';
import { SubmitButton } from '@/components/ui/submit-button';
import { formatDate } from '@/lib/utils';
import { EmptyState } from '@/components/ui/empty-state';
import { ListSkeleton } from '@/components/ui/list-skeleton';
import { Inbox as InboxIcon } from 'lucide-react';
import { useNavigate } from '@/lib/router-compat';
import { useAuth } from '@/hooks/useAuth';
import { useRole } from '@/hooks/useRole';
import { useUserScope } from '@/hooks/useUserScope';
import { supabase } from '@/integrations/supabase/client';
import { guardedTransition } from '@/lib/guarded-transition';
import { useRelationalNav } from '@/hooks/useRelationalNav';
import { RelationalChip } from '@/components/RelationalChip';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { EntityAvatar } from '@/components/ui/entity-avatar';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { toast } from 'sonner';
import { format } from 'date-fns';
import { Search, CheckCircle2, XCircle, Eye, Download, ArrowUpDown, Ban, Play, Pause, CircleCheck, Trash2, UserPlus, LayoutGrid, List } from 'lucide-react';
import { CaseRequest, Preset } from '@/types';
import { convertCaseToProject } from '@/lib/case-conversion';
import { logAction } from '@/lib/audit';
import { capped } from '@/lib/query-cap';
import { usePresetsLive } from '@/hooks/usePresetsLive';
import SavedViewsBar from '@/components/SavedViewsBar';
import { useSavedViews } from '@/hooks/useSavedViews';
import { ReadFailure } from '@/components/ui/read-failure';
import { readErrorMessage } from '@/lib/read-error';

type SortOption = 'date_desc' | 'date_asc' | 'name_az' | 'name_za';

export default function SubmittedCases() {
  const { user } = useAuth();
  const { isAdmin } = useRole();
  const { canAccessPatient, loading: scopeLoading } = useUserScope();
  const navigate = useNavigate();
  const { openPreview } = useRelationalNav();
  const [cases, setCases] = useState<CaseRequest[]>([]);
  /** case_request_id → number of per-service files (case_service_attachments) */
  const [serviceFileCounts, setServiceFileCounts] = useState<Record<string, number>>({});

  const [presets, setPresets] = useState<Preset[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [readError, setReadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [sortBy, setSortBy] = useState<SortOption>('date_desc');
  const [filterStatus, setFilterStatus] = useState('all');
  const savedViews = useSavedViews<{ search: string; filterStatus: string; sortBy: string }>('submitted-cases');
  const [viewMode, setViewMode] = useState<'list' | 'grid'>('list');
  const [convertingIds, setConvertingIds] = useState<Set<string>>(new Set());
  // Row-scoped submit guard: the ref flips synchronously so a double-click on a
  // row action cannot reach the network twice; the label drives SubmitButton.
  const [rowBusy, setRowBusy] = useState<Record<string, string | null>>({});
  const rowInFlight = useRef<Set<string>>(new Set());
  const runRow = async (id: string, label: string, fn: () => Promise<unknown>) => {
    if (rowInFlight.current.has(id)) return;
    rowInFlight.current.add(id);
    setRowBusy(prev => ({ ...prev, [id]: label }));
    try { await fn(); } finally {
      rowInFlight.current.delete(id);
      setRowBusy(prev => ({ ...prev, [id]: null }));
    }
  };
  const presetsTick = usePresetsLive('presets');

  useEffect(() => {
    supabase.from('presets').select('*').eq('is_deleted', false).order('name').limit(2000).then(({ data }) => {
      setPresets((data || []) as unknown as Preset[]);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [presetsTick]);

  useEffect(() => {
    const fetchCases = async () => {
      // Fetch all non-deleted cases; filter by RBAC on client side for non-admins
      const { data, error } = await capped<any>(
        supabase.from('case_requests').select('*').eq('is_deleted', false).order('created_at', { ascending: false }),
        200,
        'SubmittedCases.case_requests'
      );
      // Was: log and show an empty list, indistinguishable from "no cases submitted".
      if (error) { setReadError(readErrorMessage(error)); setLoading(false); return; }
      setReadError(null);
      let allCases = (data || []) as unknown as CaseRequest[];

      if (!isAdmin && user) {
        // Non-admin: show own cases + cases linked to patients they can access
        allCases = allCases.filter(c => {
          if (c.user_id === user.id) return true;
          if (c.patient_id) {
            return canAccessPatient({
              id: c.patient_id,
              clinic_name: c.clinic_name || null,
              doctor_name: c.doctor_name || null,
              lab_name: c.lab_name || null,
            });
          }
          // Check by entity match
          return canAccessPatient({
            id: c.id,
            clinic_name: c.clinic_name || null,
            doctor_name: c.doctor_name || null,
            lab_name: c.lab_name || null,
          });
        });
      }

      setCases(allCases);
      setLoading(false);

      // Per-service files live in `case_service_attachments`, not in the
      // case-level `attachments` JSON — count them so a case whose files were
      // attached to a service line no longer reads as having none.
      const ids = allCases.map(c => c.id).slice(0, 200);
      if (ids.length > 0) {
        const { data: svc } = await capped<any>(
          supabase.from('case_service_attachments').select('case_request_id').in('case_request_id', ids),
          1000,
          'SubmittedCases.case_service_attachments',
        );
        const counts: Record<string, number> = {};
        (svc || []).forEach((r: any) => {
          counts[r.case_request_id] = (counts[r.case_request_id] || 0) + 1;
        });
        setServiceFileCounts(counts);
      }

    };
    if (!scopeLoading) fetchCases();

    // Realtime: keep the list fresh when other staff accept / reject / convert
    // cases. Without this, the page stays stale until manual reload — staff
    // routinely work the same case from different screens.
    if (scopeLoading) return;
    const channel = supabase
      .channel('submitted-cases-list')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'case_requests' },
        () => { fetchCases(); }
      )
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [user, isAdmin, scopeLoading, canAccessPatient, reloadKey]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    let result = cases.filter(c => {
      if (!q) return true;
      const hay = [
        c.patient_name, c.request_type, (c as any).display_id,
        (c as any).clinic_name, (c as any).lab_name, (c as any).doctor_name, (c as any).company_name,
      ].filter(Boolean).join(' ').toLowerCase();
      return hay.includes(q);
    });
    if (filterStatus !== 'all') result = result.filter(c => c.status === filterStatus);
    result.sort((a, b) => {
      switch (sortBy) {
        case 'name_az': return a.patient_name.localeCompare(b.patient_name);
        case 'name_za': return b.patient_name.localeCompare(a.patient_name);
        case 'date_asc': return new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
        default: return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
      }
    });
    return result;
  }, [cases, search, sortBy, filterStatus]);

  const updateStatus = async (id: string, newStatus: CaseRequest['status']) => {
    if (newStatus === 'accepted' && user) {
      if (convertingIds.has(id)) return; // prevent double-click
      setConvertingIds(prev => new Set(prev).add(id));
      try {
        // Re-fetch to check idempotency
        const { data: fresh } = await supabase.from('case_requests').select('converted_at').eq('id', id).single();
        if (fresh?.converted_at) {
          toast.info('Case already converted');
          setCases(prev => prev.map(c => c.id === id ? { ...c, status: 'accepted' } : c));
          return;
        }
        const caseReq = cases.find(c => c.id === id);
        if (caseReq) {
          const result = await convertCaseToProject(caseReq, presets, user.id);
          if (result) {
            setCases(prev => prev.map(c => c.id === id ? { ...c, status: 'accepted', patient_id: result.patientId } : c));
            toast.success('Case accepted — project, phase, plan & draft invoice created');
            return;
          } else {
            toast.error('Failed to convert case to project');
            return;
          }
        }
      } finally {
        setConvertingIds(prev => { const next = new Set(prev); next.delete(id); return next; });
      }
    }
    const caseReq = cases.find(c => c.id === id);
    const oldStatus = caseReq?.status;
    const t = await guardedTransition({ table: 'case_requests', id, from: oldStatus, to: newStatus });
    if (t.ok) {
      setCases(prev => prev.map(c => c.id === id ? { ...c, status: newStatus } : c));
      toast.success(`Case ${newStatus.replace('_', ' ')}`);
      if (user && caseReq) {
        await logAction({
          action: `Case ${newStatus.replace('_', ' ')}`,
          target_type: 'case_request', target_id: id,
          target_name: caseReq.patient_name,
          user_id: user.id, user_name: user.email || '',
          details: `Status changed from ${oldStatus} to ${newStatus}`,
          old_value: oldStatus, new_value: newStatus,
        });
      }
    } else {
      toast.error(t.message || 'Failed to update status');
    }
  };



  const softDelete = async (id: string) => {
    const caseReq = cases.find(c => c.id === id);
    const { error } = await supabase.from('case_requests').update({ is_deleted: true }).eq('id', id);
    if (!error) {
      setCases(prev => prev.filter(c => c.id !== id));
      toast.success('Moved to archives');
      if (user && caseReq) {
        await logAction({
          action: 'Case Archived', target_type: 'case_request', target_id: id,
          target_name: caseReq.patient_name,
          user_id: user.id, user_name: user.email || '',
          details: 'Case request moved to archives', severity: 'critical',
        });
      }
    } else {
      toast.error('Failed to delete');
    }
  };

  const convertToCase = async (c: CaseRequest) => {
    if (c.patient_id) {
      navigate(`/patient/${c.patient_id}`);
      return;
    }
    if (!user) return;
    const result = await convertCaseToProject(c, presets, user.id);
    if (result) {
      setCases(prev => prev.map(x => x.id === c.id ? { ...x, patient_id: result.patientId, status: 'accepted' } : x));
      toast.success('Project created with phase, plan, and draft invoice');
      navigate(`/patient/${result.patientId}`);
    } else {
      toast.error('Failed to create case');
    }
  };

  const exportCSV = () => {
    const headers = ['Name', 'Type', 'Status', 'Date'];
    const rows = filtered.map(c => [c.patient_name, c.request_type, c.status, format(new Date(c.created_at), 'yyyy-MM-dd')]);
    const csv = [headers, ...rows].map(r => r.join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = 'case_requests.csv'; a.click();
  };

  const statusBadge = (status: string) => {
    if (status === 'draft') {
      return <Badge variant="outline" className="text-[10px] border-warning text-warning">Draft — not sent to lab</Badge>;
    }
    const map: Record<string, string> = { pending: 'default', accepted: 'default', rejected: 'destructive', in_progress: 'default', on_hold: 'secondary', completed: 'default', discarded: 'destructive' };
    const label = status === 'pending' ? 'sent — awaiting lab' : status.replace('_', ' ');
    return <Badge variant={map[status] as any || 'outline'} className="text-[10px]">{label}</Badge>;
  };
  const draftCount = cases.filter(c => c.status === 'draft').length;

  return (
    <div className="min-h-screen bg-background">
      <main className="container mx-auto px-4 py-6">
        <PageHeader
          title="Case Requests"
          description="Cases sent to the lab and drafts you have not sent yet."
          breadcrumbs={[{ label: 'Home', to: '/' }, { label: 'Operations' }, { label: 'Case Requests' }]}
        />
        {draftCount > 0 && filterStatus !== 'draft' && (
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warning bg-warning/10 p-3 text-sm">
            <span>
              <strong>{draftCount} draft{draftCount > 1 ? 's' : ''} not sent to the lab.</strong> The lab cannot see a draft until you open it and press "Send case to lab".
            </span>
            <Button size="sm" variant="outline" onClick={() => setFilterStatus('draft')}>Show drafts</Button>
          </div>
        )}
        <div className="mb-2">
          <SavedViewsBar
            views={savedViews.views}
            activeView={savedViews.activeView}
            currentFilters={{ search, filterStatus, sortBy }}
            onApply={(v) => {
              savedViews.setActive(v.id);
              setSearch(String(v.filters.search ?? ''));
              setFilterStatus(String(v.filters.filterStatus ?? 'all'));
              setSortBy((v.filters.sortBy ?? 'date_desc') as SortOption);
            }}
            onSave={(name) => savedViews.saveView(name, { search, filterStatus, sortBy })}
            onDelete={savedViews.deleteView}
            onClear={() => { savedViews.setActive(null); setSearch(''); setFilterStatus('all'); setSortBy('date_desc'); }}
          />
        </div>

        <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3 mb-6">
          <div className="relative flex-1 max-w-sm">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input placeholder="Search cases..." className="pl-9" value={search} onChange={e => setSearch(e.target.value)} />
          </div>
          <div className="flex gap-2">
            <SearchableSelect
              value={filterStatus}
              onValueChange={setFilterStatus}
              options={[
                { value: "all", label: "All Status" },
                { value: "draft", label: "Draft" },
                { value: "pending", label: "Pending" },
                { value: "accepted", label: "Accepted" },
                { value: "rejected", label: "Rejected" },
                { value: "in_progress", label: "In Progress" },
                { value: "on_hold", label: "On Hold" },
                { value: "completed", label: "Completed" },
                { value: "discarded", label: "Discarded" },
              ]}
              className="w-32 h-9 text-xs"
            />
            <Select value={sortBy} onValueChange={v => setSortBy(v as SortOption)}>
              <SelectTrigger className="w-32 h-9 text-xs"><ArrowUpDown className="w-3 h-3 mr-1" /><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="date_desc">Newest</SelectItem>
                <SelectItem value="date_asc">Oldest</SelectItem>
                <SelectItem value="name_az">A-Z</SelectItem>
                <SelectItem value="name_za">Z-A</SelectItem>
              </SelectContent>
            </Select>
            {isAdmin && <Button variant="outline" size="sm" onClick={exportCSV}><Download className="w-3 h-3 mr-1" /> CSV</Button>}
            <div className="flex items-center border rounded-md overflow-hidden">
              <Button variant={viewMode === 'list' ? 'secondary' : 'ghost'} size="sm" className="h-9 rounded-none" onClick={() => setViewMode('list')}><List className="w-3 h-3" /></Button>
              <Button variant={viewMode === 'grid' ? 'secondary' : 'ghost'} size="sm" className="h-9 rounded-none" onClick={() => setViewMode('grid')}><LayoutGrid className="w-3 h-3" /></Button>
            </div>
          </div>
        </div>

        {loading ? (
          <ListSkeleton />
        ) : readError ? (
          <ReadFailure what="submitted cases" detail={readError} onRetry={() => { setLoading(true); setReloadKey(k => k + 1); }} />
        ) : filtered.length === 0 ? (
          <EmptyState icon={InboxIcon} title="No case requests found" description="Submitted cases will appear here." />
        ) : viewMode === 'list' ? (
          <div className="space-y-3">
            {filtered.map(c => (
              <Card key={c.id} className="hover:shadow-md transition-shadow">
                <CardContent className="p-4 flex items-center gap-3">
                  {(() => {
                    const firstImg = (c.attachments || []).find((a: any) => (a.type || '').startsWith('image/') && a.url);
                    const url = firstImg ? (firstImg as any).url : undefined;
                    return (
                      <EntityAvatar
                        patientId={(c as any).patient_id || c.id}
                        name={c.patient_name}
                        url={url ?? (((c as any).patient_id) ? undefined : null)}
                        size={48}
                      />
                    );
                  })()}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-sm">{c.patient_name}</span>
                      {statusBadge(c.status)}
                      {(c as any).display_id && <span className="text-[10px] text-muted-foreground font-mono">{(c as any).display_id}</span>}
                    </div>
                    <div className="text-xs text-muted-foreground mt-1">
                      {c.request_type} • {formatDate(c.created_at)}
                      {(() => {
                        const total = (c.attachments?.length || 0) + (serviceFileCounts[c.id] || 0);
                        return total > 0 ? ` • ${total} file${total !== 1 ? 's' : ''}` : null;
                      })()}

                    </div>
                    {(c as any).patient_id && (
                      <div className="mt-1">
                        <RelationalChip type="patient" id={(c as any).patient_id} label={c.patient_name} />
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-1">
                    {isAdmin && (
                      <>
                        {c.status === 'pending' && (
                          <>
                            <SubmitButton variant="ghost" size="sm" className="text-success" busy={!!rowBusy[c.id]} stage={rowBusy[c.id]} onClick={() => runRow(c.id, 'Accepting…', () => updateStatus(c.id, 'accepted'))} title="Accept">
                              <CheckCircle2 className="w-4 h-4" />
                            </SubmitButton>
                            <SubmitButton variant="ghost" size="sm" className="text-destructive" busy={!!rowBusy[c.id]} stage={rowBusy[c.id]} onClick={() => runRow(c.id, 'Rejecting…', () => updateStatus(c.id, 'rejected'))} title="Reject">
                              <XCircle className="w-4 h-4" />
                            </SubmitButton>
                          </>
                        )}
                        {c.status === 'accepted' && (
                          <SubmitButton variant="ghost" size="sm" className="text-info text-xs" busy={!!rowBusy[c.id]} stage={rowBusy[c.id]} onClick={() => runRow(c.id, 'Starting…', () => updateStatus(c.id, 'in_progress'))} title="Start">
                            <Play className="w-3 h-3 mr-0.5" /> Start
                          </SubmitButton>
                        )}
                        {(c.status === 'in_progress' || c.status === 'accepted') && (
                          <SubmitButton variant="ghost" size="sm" className="text-warning text-xs" busy={!!rowBusy[c.id]} stage={rowBusy[c.id]} onClick={() => runRow(c.id, 'Holding…', () => updateStatus(c.id, 'on_hold'))} title="Hold">
                            <Pause className="w-3 h-3 mr-0.5" /> Hold
                          </SubmitButton>
                        )}
                        {(c.status === 'in_progress' || c.status === 'on_hold') && (
                          <SubmitButton variant="ghost" size="sm" className="text-primary text-xs" busy={!!rowBusy[c.id]} stage={rowBusy[c.id]} onClick={() => runRow(c.id, 'Completing…', () => updateStatus(c.id, 'completed'))} title="Complete">
                            <CircleCheck className="w-3 h-3 mr-0.5" /> Done
                          </SubmitButton>
                        )}
                        {c.status !== 'discarded' && c.status !== 'completed' && (
                          <SubmitButton variant="ghost" size="sm" className="text-destructive" busy={!!rowBusy[c.id]} stage={rowBusy[c.id]} onClick={() => runRow(c.id, 'Discarding…', () => updateStatus(c.id, 'discarded'))} title="Discard">
                            <Ban className="w-3 h-3" />
                          </SubmitButton>
                        )}
                        {!c.patient_id && ['accepted', 'in_progress', 'completed'].includes(c.status) && (
                          <SubmitButton variant="ghost" size="sm" className="text-primary text-xs" busy={!!rowBusy[c.id]} stage={rowBusy[c.id]} onClick={() => runRow(c.id, 'Converting…', () => convertToCase(c))} title="Convert to Case">
                            <UserPlus className="w-3 h-3 mr-0.5" /> Case
                          </SubmitButton>
                        )}
                        <SubmitButton variant="ghost" size="sm" className="text-destructive" busy={!!rowBusy[c.id]} stage={rowBusy[c.id]} onClick={() => runRow(c.id, 'Deleting…', () => softDelete(c.id))} title="Delete">
                          <Trash2 className="w-3 h-3" />
                        </SubmitButton>
                      </>
                    )}
                    {c.patient_id && (
                      <Button variant="ghost" size="sm" className="text-primary text-xs" onClick={() => navigate(`/patient/${c.patient_id}`)} title="View Case">
                        <UserPlus className="w-3 h-3 mr-0.5" /> View
                      </Button>
                    )}
                    <Button variant="ghost" size="sm" onClick={() => navigate(`/case-submission/${c.id}`)}>
                      <Eye className="w-4 h-4" />
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filtered.map(c => (
              <Card key={c.id} className="hover:shadow-md transition-shadow cursor-pointer" onClick={() => navigate(`/case-submission/${c.id}`)}>
                <CardContent className="p-4 space-y-2">
                  {(() => {
                    const firstImg = (c.attachments || []).find((a: any) => (a.type || '').startsWith('image/') && a.url);
                    const url = firstImg ? (firstImg as any).url : undefined;
                    return (
                      <div className="w-full aspect-video rounded overflow-hidden bg-muted flex items-center justify-center">
                        <EntityAvatar
                          patientId={(c as any).patient_id || c.id}
                          name={c.patient_name}
                          url={url ?? (((c as any).patient_id) ? undefined : null)}
                          size={120}
                          className="rounded-none w-full h-full"
                        />
                      </div>
                    );
                  })()}
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-sm truncate">{c.patient_name}</span>
                    {statusBadge(c.status)}
                  </div>
                  <p className="text-xs text-muted-foreground">{c.request_type}</p>
                  <p className="text-[10px] text-muted-foreground">{formatDate(c.created_at)}</p>
                  {(() => {
                    const total = (c.attachments?.length || 0) + (serviceFileCounts[c.id] || 0);
                    return total > 0 ? (
                      <p className="text-[10px] text-muted-foreground">{total} file{total !== 1 ? 's' : ''}</p>
                    ) : null;
                  })()}

                  <div className="flex items-center gap-1 pt-1">
                    {isAdmin && c.status === 'pending' && (
                      <>
                        <SubmitButton variant="ghost" size="sm" className="text-success h-7" busy={!!rowBusy[c.id]} stage={rowBusy[c.id]} onClick={e => { e.stopPropagation(); void runRow(c.id, 'Accepting…', () => updateStatus(c.id, 'accepted')); }}>
                          <CheckCircle2 className="w-3 h-3" />
                        </SubmitButton>
                        <SubmitButton variant="ghost" size="sm" className="text-destructive h-7" busy={!!rowBusy[c.id]} stage={rowBusy[c.id]} onClick={e => { e.stopPropagation(); void runRow(c.id, 'Rejecting…', () => updateStatus(c.id, 'rejected')); }}>
                          <XCircle className="w-3 h-3" />
                        </SubmitButton>
                      </>
                    )}
                    {(c as any).patient_id && (
                      <div onClick={e => e.stopPropagation()}>
                        <RelationalChip type="patient" id={(c as any).patient_id} label={c.patient_name} />
                      </div>
                    )}
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
