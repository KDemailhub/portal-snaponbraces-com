/**
 * ProductionStatusStrip — compact bidirectional view of the production_jobs
 * spawned from a treatment plan. Shows current stage, due date, and links to
 * the job page. Hidden when the plan has no linked jobs.
 */
import { useEffect, useState } from 'react';
import { useNavigate } from '@/lib/router-compat';
import { supabase } from '@/integrations/supabase/client';
import { Badge } from '@/components/ui/badge';
import { Factory, ExternalLink, Calendar } from 'lucide-react';
import { formatDate } from '@/lib/utils';

interface JobRow {
  id: string;
  display_id: string | null;
  job_type: string | null;
  current_stage: string | null;
  status: string | null;
  due_date: string | null;
  expected_ship_date: string | null;
}

const STAGE_LABEL: Record<string, string> = {
  queued: 'Queued',
  in_progress: 'In Progress',
  qc: 'QC',
  ready_dispatch: 'Ready Dispatch',
  dispatched: 'Dispatched',
  delivered: 'Delivered',
};

const STAGE_TONE: Record<string, string> = {
  queued: 'bg-muted text-muted-foreground',
  in_progress: 'bg-blue-500/15 text-blue-700 dark:text-blue-300',
  qc: 'bg-yellow-500/15 text-yellow-700 dark:text-yellow-300',
  ready_dispatch: 'bg-orange-500/15 text-orange-700 dark:text-orange-300',
  dispatched: 'bg-primary/15 text-primary',
  delivered: 'bg-green-500/15 text-green-700 dark:text-green-300',
};

export default function ProductionStatusStrip({ planId }: { planId: string }) {
  const navigate = useNavigate();
  const [jobs, setJobs] = useState<JobRow[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { data } = await supabase
        .from('production_jobs')
        .select('id, display_id, job_type, current_stage, status, due_date, expected_ship_date')
        .eq('treatment_plan_id', planId)
        .eq('is_deleted', false)
        .order('created_at', { ascending: false });
      if (!cancelled) {
        setJobs((data || []) as JobRow[]);
        setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [planId]);

  if (loading || jobs.length === 0) return null;

  return (
    <div className="mt-2 flex sm:flex-wrap items-center gap-2 rounded-md border border-dashed border-border/60 bg-muted/30 px-2 py-1.5 overflow-x-auto sm:overflow-visible snap-x [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden">
      <span className="shrink-0 flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
        <Factory className="h-3 w-3" /> Production
      </span>
      {jobs.map((j) => {
        const stage = j.current_stage || 'queued';
        const due = j.due_date || j.expected_ship_date;
        return (
          <button
            key={j.id}
            onClick={(e) => { e.stopPropagation(); navigate(`/production/job/${j.id}`); }}
            className="shrink-0 snap-start group inline-flex items-center gap-1.5 rounded-full border border-border/60 bg-background px-2 py-0.5 text-[11px] hover:border-primary/40 hover:bg-accent/50 transition-colors"
            title="Open production job"
          >
            {j.display_id && <span className="font-mono text-muted-foreground">{j.display_id}</span>}
            {j.job_type && <span className="capitalize">{j.job_type}</span>}
            <Badge variant="secondary" className={`text-[9px] px-1.5 py-0 h-4 ${STAGE_TONE[stage] || ''}`}>
              {STAGE_LABEL[stage] || stage}
            </Badge>
            {due && (
              <span className="flex items-center gap-0.5 text-muted-foreground">
                <Calendar className="h-2.5 w-2.5" />{formatDate(due)}
              </span>
            )}
            <ExternalLink className="h-2.5 w-2.5 opacity-0 group-hover:opacity-60" />
          </button>
        );
      })}
    </div>
  );
}
