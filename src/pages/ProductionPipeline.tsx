import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ScrollArea } from '@/components/ui/scroll-area';
import { supabase } from '@/integrations/supabase/client';
import { format } from 'date-fns';
import { ArrowLeft, Package, Clock, AlertTriangle } from 'lucide-react';
import { toast } from 'sonner';

interface ProductionJob {
  id: string;
  job_type: string;
  arch: string;
  stage_count: number;
  current_stage: string;
  priority: string;
  status: string;
  expected_ship_date: string | null;
  display_id: string | null;
  notes: string | null;
  created_at: string;
  material: string | null;
  patient_id: string | null;
  case_request_id: string | null;
  case_requests?: { patient_name: string } | null;
  patients?: { patient_name: string } | null;
}

const PIPELINE_STAGES = [
  { key: 'scan_received', label: 'Scan Received', color: 'bg-slate-100 dark:bg-slate-800' },
  { key: 'design', label: 'Design', color: 'bg-blue-50 dark:bg-blue-900/20' },
  { key: 'design_approval', label: 'Design Approval', color: 'bg-indigo-50 dark:bg-indigo-900/20' },
  { key: 'printing', label: 'Printing', color: 'bg-purple-50 dark:bg-purple-900/20' },
  { key: 'thermoforming', label: 'Thermoforming', color: 'bg-pink-50 dark:bg-pink-900/20' },
  { key: 'trimming', label: 'Trimming', color: 'bg-amber-50 dark:bg-amber-900/20' },
  { key: 'qc', label: 'QC', color: 'bg-orange-50 dark:bg-orange-900/20' },
  { key: 'packing', label: 'Packing', color: 'bg-teal-50 dark:bg-teal-900/20' },
  { key: 'ready_dispatch', label: 'Ready', color: 'bg-green-50 dark:bg-green-900/20' },
];

const PRIORITY_COLORS: Record<string, string> = {
  normal: 'border-l-muted',
  rush: 'border-l-orange-500',
  urgent: 'border-l-destructive',
};

export default function ProductionPipeline() {
  const navigate = useNavigate();
  const [jobs, setJobs] = useState<ProductionJob[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterPriority, setFilterPriority] = useState<string>('all');
  const [filterType, setFilterType] = useState<string>('all');

  const fetchJobs = async () => {
    const { data } = await supabase
      .from('production_jobs')
      .select('*, case_requests(patient_name), patients(patient_name)')
      .eq('is_deleted', false)
      .not('status', 'in', '("completed","cancelled")')
      .order('priority', { ascending: true })
      .order('expected_ship_date', { ascending: true });
    setJobs((data as any) || []);
    setLoading(false);
  };

  useEffect(() => { fetchJobs(); }, []);

  // Realtime subscription
  useEffect(() => {
    const channel = supabase
      .channel('production-pipeline')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'production_jobs' }, () => fetchJobs())
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, []);

  const moveToNextStage = async (job: ProductionJob) => {
    const stageKeys = PIPELINE_STAGES.map(s => s.key);
    const currentIdx = stageKeys.indexOf(job.current_stage);
    if (currentIdx < 0 || currentIdx >= stageKeys.length - 1) return;

    const nextStage = stageKeys[currentIdx + 1];
    const { error } = await supabase
      .from('production_jobs')
      .update({ current_stage: nextStage, updated_at: new Date().toISOString() })
      .eq('id', job.id);

    if (error) {
      toast.error('Failed to move job');
    } else {
      toast.success(`Moved to ${PIPELINE_STAGES[currentIdx + 1].label}`);
      // Also create a stage record
      await supabase.from('production_stages').insert({
        job_id: job.id,
        stage_name: nextStage,
        stage_order: currentIdx + 1,
        status: 'in_progress',
        started_at: new Date().toISOString(),
      });
      fetchJobs();
    }
  };

  const filteredJobs = jobs.filter(j => {
    if (filterPriority !== 'all' && j.priority !== filterPriority) return false;
    if (filterType !== 'all' && j.job_type !== filterType) return false;
    return true;
  });

  if (loading) {
    return (
      <div className="p-6 flex items-center justify-center min-h-[50vh]">
        <div className="animate-pulse text-muted-foreground">Loading pipeline...</div>
      </div>
    );
  }

  return (
    <div className="p-4 md:p-6 space-y-4 max-w-full">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="icon" onClick={() => navigate('/production')}>
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <h1 className="text-xl font-bold">Production Pipeline</h1>
          <Badge variant="secondary">{filteredJobs.length} jobs</Badge>
        </div>
        <div className="flex gap-2">
          <Select value={filterPriority} onValueChange={setFilterPriority}>
            <SelectTrigger className="w-32 h-8 text-xs">
              <SelectValue placeholder="Priority" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Priority</SelectItem>
              <SelectItem value="urgent">Urgent</SelectItem>
              <SelectItem value="rush">Rush</SelectItem>
              <SelectItem value="normal">Normal</SelectItem>
            </SelectContent>
          </Select>
          <Select value={filterType} onValueChange={setFilterType}>
            <SelectTrigger className="w-32 h-8 text-xs">
              <SelectValue placeholder="Type" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Types</SelectItem>
              <SelectItem value="aligner">Aligner</SelectItem>
              <SelectItem value="retainer">Retainer</SelectItem>
              <SelectItem value="splint">Splint</SelectItem>
              <SelectItem value="model">Model</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* Pipeline Columns */}
      <ScrollArea className="w-full">
        <div className="flex gap-3 min-w-max pb-4">
          {PIPELINE_STAGES.map(stage => {
            const stageJobs = filteredJobs.filter(j => j.current_stage === stage.key);
            return (
              <div key={stage.key} className={`w-64 shrink-0 rounded-lg ${stage.color} border`}>
                <div className="p-3 border-b flex items-center justify-between">
                  <span className="text-xs font-semibold">{stage.label}</span>
                  <Badge variant="secondary" className="text-[10px]">{stageJobs.length}</Badge>
                </div>
                <div className="p-2 space-y-2 min-h-[200px] max-h-[70vh] overflow-y-auto">
                  {stageJobs.map(job => {
                    const isOverdue = job.expected_ship_date && new Date(job.expected_ship_date) < new Date();
                    return (
                      <Card key={job.id} className={`border-l-4 ${PRIORITY_COLORS[job.priority]} cursor-pointer hover:shadow-md transition-shadow`}>
                        <CardContent className="p-3 space-y-2">
                          <div className="flex items-start justify-between">
                            <span className="text-xs font-medium truncate flex-1">
                              {(job as any).patients?.patient_name || (job as any).case_requests?.patient_name || job.display_id || 'Job'}
                            </span>
                            </span>
                            {isOverdue && <AlertTriangle className="h-3 w-3 text-destructive shrink-0" />}
                          </div>
                          <div className="flex flex-wrap gap-1">
                            <Badge variant="outline" className="text-[9px]">{job.job_type}</Badge>
                            <Badge variant="outline" className="text-[9px]">{job.arch}</Badge>
                            {job.material && <Badge variant="outline" className="text-[9px]">{job.material}</Badge>}
                          </div>
                          <div className="flex items-center justify-between">
                            {job.expected_ship_date && (
                              <span className={`text-[10px] flex items-center gap-1 ${isOverdue ? 'text-destructive font-medium' : 'text-muted-foreground'}`}>
                                <Clock className="h-3 w-3" />
                                {format(new Date(job.expected_ship_date), 'dd MMM')}
                              </span>
                            )}
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-6 text-[10px] px-2 ml-auto"
                              onClick={(e) => { e.stopPropagation(); moveToNextStage(job); }}
                            >
                              Next →
                            </Button>
                          </div>
                        </CardContent>
                      </Card>
                    );
                  })}
                  {stageJobs.length === 0 && (
                    <p className="text-[10px] text-muted-foreground text-center py-4">No jobs</p>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </ScrollArea>
    </div>
  );
}
