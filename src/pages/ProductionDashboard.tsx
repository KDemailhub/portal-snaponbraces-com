import { useEffect, useState, useMemo } from 'react';
import { useNavigate, useSearchParams } from '@/lib/router-compat';
import { ExportMenu } from '@/components/ExportMenu';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { supabase } from '@/integrations/supabase/client';
import { useRole } from '@/hooks/useRole';
import { useModuleAccess } from '@/hooks/useModuleAccess';
import { format } from 'date-fns';
import { Factory, Clock, AlertTriangle, CheckCircle, Package, Plus, Search, List, Columns3 } from 'lucide-react';
import { useIsMobile } from '@/hooks/use-mobile';
import PipelineKanban from '@/components/production/PipelineKanban';
import ShipmentsPanel from '@/components/production/ShipmentsPanel';
import { EmptyState } from '@/components/ui/empty-state';
import { ReadFailure } from '@/components/ui/read-failure';
import { readErrorMessage } from '@/lib/read-error';

import RoleDashboardOverview from '@/components/dashboard/RoleDashboardOverview';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import PageQuickFab from '@/components/PageQuickFab';

interface ProductionJob {
  id: string;
  job_type: string;
  arch: string;
  stage_count: number;
  current_stage: string;
  priority: string;
  status: string;
  expected_ship_date: string | null;
  patient_id: string | null;
  display_id: string | null;
  notes: string | null;
  created_at: string;
  material: string | null;
  case_request_id: string | null;
  case_requests?: { patient_name: string } | null;
  patients?: { patient_name: string } | null;
}

const ALL_STAGE_LABELS: Record<string, string> = {
  scan_received: 'Scan Received',
  design: 'Design',
  design_approval: 'Design Approval',
  printing: 'Printing',
  thermoforming: 'Thermoforming',
  trimming: 'Trimming',
  qc: 'Quality Check',
  packing: 'Packing',
  ready_dispatch: 'Ready for Dispatch',
  dispatched: 'Dispatched',
};

const DESIGN_STAGES = ['scan_received', 'design', 'design_approval'];
const PRODUCTION_STAGES = ['printing', 'thermoforming', 'trimming', 'qc', 'packing', 'ready_dispatch'];

const PRIORITY_COLORS: Record<string, string> = {
  normal: 'bg-muted text-muted-foreground',
  rush: 'bg-warning/10 text-warning',
  urgent: 'bg-destructive/10 text-destructive',
};

export default function ProductionDashboard() {
  const navigate = useNavigate();
  const { isAdmin, isDesigner, isProduction, isCustomerAgent, isAccounts, isDispatch } = useRole();
  const { access } = useModuleAccess();
  const isMobile = useIsMobile();
  const [jobs, setJobs] = useState<ProductionJob[]>([]);
  const [loading, setLoading] = useState(true);
  const [readError, setReadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const [searchParams, setSearchParams] = useSearchParams();
  const [searchQuery, setSearchQuery] = useState('');
  const [filterStatus, setFilterStatus] = useState<string>(searchParams.get('status') || 'all');
  const [filterPriority, setFilterPriority] = useState<string>(searchParams.get('priority') || 'all');
  const [filterStage, setFilterStage] = useState<string>(searchParams.get('stage') || 'all');
  const view = (searchParams.get('view') as 'list' | 'kanban') || (isMobile ? 'list' : 'kanban');
  const tab = (searchParams.get('tab') as 'pipeline' | 'shipments') || 'pipeline';
  const setView = (v: 'list' | 'kanban') => {
    const next = new URLSearchParams(searchParams);
    if (v === 'list') next.delete('view'); else next.set('view', v);
    setSearchParams(next, { replace: true });
  };
  const setTab = (t: 'pipeline' | 'shipments') => {
    const next = new URLSearchParams(searchParams);
    if (t === 'pipeline') next.delete('tab'); else next.set('tab', t);
    setSearchParams(next, { replace: true });
  };
  useEffect(() => {
    setFilterStatus(searchParams.get('status') || 'all');
    setFilterPriority(searchParams.get('priority') || 'all');
    setFilterStage(searchParams.get('stage') || 'all');
  }, [searchParams]);

  const isReadOnly = access === 'read';
  const isExternalView = isCustomerAgent || isAccounts || isDispatch;

  // Role-filtered stage labels
  const STAGE_LABELS = (() => {
    if (isAdmin) return ALL_STAGE_LABELS;
    if (isDesigner && access === 'domain') {
      return Object.fromEntries(DESIGN_STAGES.map(k => [k, ALL_STAGE_LABELS[k]]));
    }
    if (isProduction && !isAdmin) {
      return Object.fromEntries(PRODUCTION_STAGES.map(k => [k, ALL_STAGE_LABELS[k]]));
    }
    return ALL_STAGE_LABELS;
  })();

  useEffect(() => {
    const fetchJobs = async () => {
      setReadError(null);
      const { data, error } = await supabase
        .from('production_jobs')
        .select('*, case_requests(patient_name), patients(patient_name)')
        .eq('is_deleted', false)
        .order('created_at', { ascending: false })
        .limit(200);
      // A failed job read must not read as "no production jobs yet".
      if (error) { setReadError(readErrorMessage(error)); setLoading(false); return; }
      setJobs((data as any) || []);
      setLoading(false);
    };
    fetchJobs();
  }, [reloadKey]);


  const displayJobs = useMemo(() => {
    return jobs.filter(j => {
      if (searchQuery) {
        const q = searchQuery.toLowerCase();
        const name = ((j as any).patients?.patient_name || (j as any).case_requests?.patient_name || j.display_id || '').toLowerCase();
        if (!name.includes(q) && !(j.display_id || '').toLowerCase().includes(q)) return false;
      }
      if (filterStatus !== 'all' && j.status !== filterStatus) return false;
      if (filterPriority !== 'all' && j.priority !== filterPriority) return false;
      if (filterStage !== 'all' && j.current_stage !== filterStage) return false;
      return true;
    });
  }, [jobs, searchQuery, filterStatus, filterPriority, filterStage]);

  const activeJobs = displayJobs.filter(j => !['completed', 'cancelled'].includes(j.status));
  const overdueJobs = activeJobs.filter(j => j.expected_ship_date && new Date(j.expected_ship_date) < new Date());
  const urgentJobs = activeJobs.filter(j => j.priority === 'urgent');
  const completedToday = displayJobs.filter(j => j.status === 'completed' && format(new Date(j.created_at), 'yyyy-MM-dd') === format(new Date(), 'yyyy-MM-dd'));

  const stageCounts = activeJobs.reduce((acc, j) => {
    acc[j.current_stage] = (acc[j.current_stage] || 0) + 1;
    return acc;
  }, {} as Record<string, number>);

  if (loading) {
    return (
      <div className="p-6 flex items-center justify-center min-h-[50vh]">
        <div className="animate-pulse text-muted-foreground">Loading production data...</div>
      </div>
    );
  }

  return (
    <div className="p-4 md:p-6 space-y-6 max-w-7xl mx-auto">
      <RoleDashboardOverview />
      <Tabs value={tab} onValueChange={(v) => setTab(v as 'pipeline' | 'shipments')}>
        <TabsList>
          <TabsTrigger value="pipeline">Job Stages</TabsTrigger>
          <TabsTrigger value="shipments">Shipments</TabsTrigger>
        </TabsList>
        <TabsContent value="shipments" className="mt-4">
          <ShipmentsPanel />
        </TabsContent>
        <TabsContent value="pipeline" className="mt-4 space-y-6">

      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">Production Dashboard</h1>
          <p className="text-sm text-muted-foreground">
            {isDesigner && access === 'domain' ? 'Design workflow overview' :
             isExternalView ? 'Production status overview' :
             'Track production jobs and their progress'}
          </p>
        </div>
        <div className="flex gap-2 flex-wrap">
          <div className="relative">
            <Search className="absolute left-2 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input placeholder="Search jobs..." className="pl-8 h-9 text-xs w-48" value={searchQuery} onChange={e => setSearchQuery(e.target.value)} />
          </div>
          <Select value={filterStatus} onValueChange={setFilterStatus}>
            <SelectTrigger className="w-28 h-9 text-xs"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Status</SelectItem>
              <SelectItem value="pending">Pending</SelectItem>
              <SelectItem value="in_progress">In Progress</SelectItem>
              <SelectItem value="completed">Completed</SelectItem>
              <SelectItem value="cancelled">Cancelled</SelectItem>
            </SelectContent>
          </Select>
          <Select value={filterPriority} onValueChange={setFilterPriority}>
            <SelectTrigger className="w-28 h-9 text-xs"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Priority</SelectItem>
              <SelectItem value="urgent">Urgent</SelectItem>
              <SelectItem value="rush">Rush</SelectItem>
              <SelectItem value="normal">Normal</SelectItem>
            </SelectContent>
          </Select>
          {!isReadOnly && !isExternalView && (
            <div className="flex rounded-md border overflow-hidden h-9">
              <Button variant={view === 'list' ? 'default' : 'ghost'} size="sm" className="rounded-none h-full px-3" onClick={() => setView('list')}>
                <List className="h-4 w-4 mr-1" /> List
              </Button>
              <Button variant={view === 'kanban' ? 'default' : 'ghost'} size="sm" className="rounded-none h-full px-3" onClick={() => setView('kanban')}>
                <Columns3 className="h-4 w-4 mr-1" /> Board
              </Button>
            </div>
          )}
          {!isReadOnly && !isExternalView && !isDesigner && (
            <Button onClick={() => navigate('/production/new')}>
              <Plus className="h-4 w-4 mr-2" /> New Job
            </Button>
          )}
          <ExportMenu
            title="Production Jobs"
            rows={jobs.map(j => ({
              ...j,
              patient_name: j.case_requests?.patient_name || j.patients?.patient_name || '',
            }))}
            columns={[
              { key: 'display_id', label: 'Job #' },
              { key: 'patient_name', label: 'Patient' },
              { key: 'job_type', label: 'Type' },
              { key: 'arch', label: 'Arch' },
              { key: 'current_stage', label: 'Stage' },
              { key: 'status', label: 'Status' },
              { key: 'priority', label: 'Priority' },
              { key: 'material', label: 'Material' },
              { key: 'expected_ship_date', label: 'Expected Ship' },
              { key: 'created_at', label: 'Created' },
            ]}
          />
        </div>
      </div>

      {/* Stats Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Card>
          <CardContent className="p-4 flex items-center gap-3">
            <div className="p-2 rounded-lg bg-primary/10">
              <Factory className="h-5 w-5 text-primary" />
            </div>
            <div>
              <p className="text-2xl font-bold">{activeJobs.length}</p>
              <p className="text-xs text-muted-foreground">Active Jobs</p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 flex items-center gap-3">
            <div className="p-2 rounded-lg bg-destructive/10">
              <AlertTriangle className="h-5 w-5 text-destructive" />
            </div>
            <div>
              <p className="text-2xl font-bold">{overdueJobs.length}</p>
              <p className="text-xs text-muted-foreground">Overdue</p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 flex items-center gap-3">
            <div className="p-2 rounded-lg bg-warning/10">
              <Clock className="h-5 w-5 text-warning" />
            </div>
            <div>
              <p className="text-2xl font-bold">{urgentJobs.length}</p>
              <p className="text-xs text-muted-foreground">Urgent</p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 flex items-center gap-3">
            <div className="p-2 rounded-lg bg-success/10">
              <CheckCircle className="h-5 w-5 text-success" />
            </div>
            <div>
              <p className="text-2xl font-bold">{completedToday.length}</p>
              <p className="text-xs text-muted-foreground">Completed Today</p>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Kanban view — embedded board (column headers carry stage names + counts, no separate stage card) */}
      {view === 'kanban' && !isExternalView && (
        <PipelineKanban filterPriority={filterPriority} filterType="all" searchQuery={searchQuery} />
      )}

      {/* Recent Jobs (list view) */}
      {(view === 'list' || isExternalView) && (
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Recent Jobs</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <div className="divide-y">
            {displayJobs.slice(0, 20).map(job => (
              <div key={job.id} className={`flex items-center gap-3 p-4 hover:bg-muted/50 cursor-pointer transition-colors ${
                job.expected_ship_date && new Date(job.expected_ship_date) < new Date() && !['completed','cancelled'].includes(job.status) ? 'border-l-4 border-l-destructive' : ''
              }`}
                onClick={() => navigate(`/production/${job.id}`)}>
                <Package className="h-4 w-4 text-muted-foreground shrink-0" />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium truncate">
                      {(job as any).patients?.patient_name || (job as any).case_requests?.patient_name || job.display_id || 'Unnamed Job'}
                    </span>
                    <Badge variant="outline" className="text-[10px] shrink-0">{job.job_type}</Badge>
                    <Badge className={`text-[10px] shrink-0 ${PRIORITY_COLORS[job.priority]}`}>{job.priority}</Badge>
                  </div>
                  {!isExternalView && (
                    <div className="flex gap-1 mt-0.5 flex-wrap">
                      {job.patient_id && (
                        <Badge variant="outline" className="text-[9px] cursor-pointer hover:bg-muted" onClick={(e) => { e.stopPropagation(); navigate(`/patient/${job.patient_id}`); }}>
                          👤 Project
                        </Badge>
                      )}
                      {job.case_request_id && (
                        <Badge variant="outline" className="text-[9px] cursor-pointer hover:bg-muted" onClick={(e) => { e.stopPropagation(); navigate(`/work-order/${job.case_request_id}`); }}>
                          📋 Case
                        </Badge>
                      )}
                    </div>
                  )}
                  <p className="text-xs text-muted-foreground mt-0.5">
                    {isExternalView
                      ? `Stage: ${ALL_STAGE_LABELS[job.current_stage] || job.current_stage}`
                      : `${job.arch} arch · ${job.stage_count} stages · ${ALL_STAGE_LABELS[job.current_stage] || job.current_stage}`
                    }
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <Badge variant={job.status === 'completed' ? 'default' : job.status === 'cancelled' ? 'destructive' : 'secondary'} className="text-[10px]">
                    {String(job.status ?? '').replace(/_/g, ' ')}
                  </Badge>
                  {job.expected_ship_date && (
                    <p className={`text-[10px] mt-1 ${new Date(job.expected_ship_date) < new Date() ? 'text-destructive font-medium' : 'text-muted-foreground'}`}>
                      Ship: {format(new Date(job.expected_ship_date), 'dd/MM/yyyy')}
                    </p>
                  )}
                </div>
              </div>
            ))}
            {readError ? (
              <div className="p-6">
                <ReadFailure what="production jobs" detail={readError} onRetry={() => { setLoading(true); setReloadKey((k) => k + 1); }} />
              </div>
            ) : displayJobs.length === 0 && (
              <div className="p-6">
                <EmptyState
                  icon={Factory}
                  title={searchQuery ? 'No matching jobs' : 'No production jobs yet'}
                  description={searchQuery ? 'Try a different search or clear filters.' : 'Create a job to start tracking its progress.'}
                  action={!searchQuery ? <Button size="sm" onClick={() => navigate('/production/new')}><Plus className="h-3.5 w-3.5 mr-1" />New job</Button> : undefined}
                />
              </div>
            )}

          </div>
        </CardContent>
      </Card>
      )}
        </TabsContent>
      </Tabs>
      {!isReadOnly && !isExternalView && !isDesigner && (
        <PageQuickFab id="production-new-job" label="New Job" icon={Plus} onClick={() => navigate('/production/new')} />
      )}
    </div>
  );
}
