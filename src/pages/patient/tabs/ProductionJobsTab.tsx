/**
 * ProductionJobsTab — lists production jobs linked to a patient (project).
 * Extracted from PatientDetail.tsx as part of the god-file split.
 */
import { useEffect, useState } from 'react';
import { format } from 'date-fns';
import { Factory, Plus } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';

const STAGE_LABELS: Record<string, string> = {
  scan_received: 'Scan Received', design: 'Design', design_approval: 'Design Approval',
  printing: 'Printing', thermoforming: 'Thermoforming', trimming: 'Trimming',
  qc: 'QC', packing: 'Packing', ready_dispatch: 'Ready', dispatched: 'Dispatched',
};

interface Props {
  patientId: string;
  navigate: (path: string) => void;
}

export default function ProductionJobsTab({ patientId, navigate }: Props) {
  const [jobs, setJobs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    supabase
      .from('production_jobs')
      .select('*')
      .eq('patient_id', patientId)
      .eq('is_deleted', false)
      .order('created_at', { ascending: false })
      .then(({ data }) => {
        setJobs(data || []);
        setLoading(false);
      });
  }, [patientId]);

  if (loading) return <div className="text-sm text-muted-foreground animate-pulse py-8 text-center">Loading production jobs...</div>;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-bold">Production Jobs</h2>
        <Button size="sm" variant="outline" onClick={() => navigate('/production/new')}>
          <Plus className="h-3 w-3 mr-1" /> New Job
        </Button>
      </div>
      {jobs.length === 0 ? (
        <Card><CardContent className="p-8 text-center text-sm text-muted-foreground">No production jobs linked to this project.</CardContent></Card>
      ) : (
        <div className="space-y-3">
          {jobs.map(job => (
            <Card key={job.id} className="cursor-pointer hover:shadow-md transition-shadow" onClick={() => navigate(`/production/${job.id}`)}>
              <CardContent className="p-4 flex items-center gap-4">
                <Factory className="h-5 w-5 text-muted-foreground shrink-0" />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-medium text-sm">{job.display_id || 'Production Job'}</span>
                    <Badge variant="outline" className="text-[10px] capitalize">{job.job_type}</Badge>
                    <Badge variant="secondary" className="text-[10px] capitalize">{job.status}</Badge>
                  </div>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    {job.arch} arch · {job.stage_count} stages · {STAGE_LABELS[job.current_stage] || job.current_stage}
                  </p>
                </div>
                {job.expected_ship_date && (
                  <span className={`text-xs ${new Date(job.expected_ship_date) < new Date() ? 'text-destructive font-medium' : 'text-muted-foreground'}`}>
                    Ship: {format(new Date(job.expected_ship_date), 'dd/MM/yyyy')}
                  </span>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
