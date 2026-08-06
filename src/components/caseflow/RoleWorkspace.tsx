import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { safeNum } from '@/lib/money';
import { Badge } from '@/components/ui/badge';
import { CalendarDays, Stethoscope, Factory, DollarSign, BarChart3, User, Activity, ArrowRight } from 'lucide-react';
import { useNavigate } from '@/lib/router-compat';
import { Stage, StageId } from '@/lib/careflow-stages';

export type LensRole = 'receptionist' | 'doctor' | 'orthodontist' | 'technician' | 'accounts' | 'owner' | 'patient';

interface Props {
  lens: LensRole;
  patientId: string;
  patientName: string;
  stages: Stage[];
  currentStageId: StageId;
  kpis: { balanceDue: number; daysInCurrentStage: number; openTasks: number; completedStages: number; totalStages: number };
}

const ROLE_META: Record<LensRole, { title: string; icon: React.ElementType; tagline: string }> = {
  receptionist: { title: 'Front Desk lens', icon: CalendarDays, tagline: 'Conversion & scheduling friction' },
  doctor: { title: 'Clinician lens', icon: Stethoscope, tagline: 'Diagnosis, plan & consent' },
  orthodontist: { title: 'Orthodontist lens', icon: Activity, tagline: 'Staging, IPR, QC & refinement' },
  technician: { title: 'Lab / Production lens', icon: Factory, tagline: 'Rx, queue & materials' },
  accounts: { title: 'Accounts lens', icon: DollarSign, tagline: 'Estimates & collections' },
  owner: { title: 'Owner lens', icon: BarChart3, tagline: 'Capacity, profit & bottlenecks' },
  patient: { title: 'Patient lens', icon: User, tagline: 'My case, simply' },
};

const Stat = ({ label, value, accent }: { label: string; value: string | number; accent?: 'good' | 'warn' | 'bad' }) => {
  const tone = accent === 'bad' ? 'text-destructive' : accent === 'warn' ? 'text-amber-600 dark:text-amber-500' : accent === 'good' ? 'text-emerald-600 dark:text-emerald-500' : 'text-foreground';
  return (
    <div className="rounded-lg border bg-card p-3">
      <p className="text-[10px] uppercase tracking-wider text-muted-foreground">{label}</p>
      <p className={`text-xl font-semibold mt-1 ${tone}`}>{value}</p>
    </div>
  );
};

export default function RoleWorkspace({ lens, patientId, patientName, stages, currentStageId, kpis }: Props) {
  const nav = useNavigate();
  const meta = ROLE_META[lens];
  const Icon = meta.icon;
  const currentStage = stages.find((s) => s.id === currentStageId);

  const renderRolePanel = () => {
    switch (lens) {
      case 'receptionist':
        return (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <Stat label="Open tasks" value={kpis.openTasks} accent={kpis.openTasks > 0 ? 'warn' : 'good'} />
            <Stat label="Days in stage" value={`${kpis.daysInCurrentStage}d`} accent={kpis.daysInCurrentStage > 3 ? 'bad' : undefined} />
            <Stat label="Balance" value={kpis.balanceDue > 0 ? `$${safeNum(kpis.balanceDue).toFixed(0)}` : 'Clear'} accent={kpis.balanceDue > 0 ? 'warn' : 'good'} />
            <Stat label="Stage" value={`${kpis.completedStages}/${kpis.totalStages}`} />
          </div>
        );
      case 'doctor':
      case 'orthodontist':
        return (
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-3">
              <Stat label="Findings" value={kpis.completedStages > 3 ? '✓' : '—'} />
              <Stat label="Plan" value={stages.find((s) => s.id === 'approval')?.status === 'done' ? 'Approved' : 'Pending'} accent={stages.find((s) => s.id === 'approval')?.status === 'done' ? 'good' : 'warn'} />
              <Stat label="Consent" value={stages.find((s) => s.id === 'consent')?.status === 'done' ? 'Signed' : 'Open'} accent={stages.find((s) => s.id === 'consent')?.status === 'done' ? 'good' : 'warn'} />
            </div>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" onClick={() => nav(`/clinical-notes/${patientId}`)}>Open clinical notes</Button>
              <Button size="sm" variant="outline" onClick={() => nav(`/procedures/${patientId}`)}>Procedures</Button>
              <Button size="sm" variant="outline" onClick={() => nav(`/patient/${patientId}`)}>Treatment plan</Button>
            </div>
          </div>
        );
      case 'technician':
        return (
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-3">
              <Stat label="Rx ready" value={stages.find((s) => s.id === 'rx')?.status === 'done' ? 'Yes' : 'No'} accent={stages.find((s) => s.id === 'rx')?.status === 'done' ? 'good' : 'warn'} />
              <Stat label="Mfg" value={stages.find((s) => s.id === 'manufacturing')?.meta || 'Pending'} />
              <Stat label="Days in stage" value={`${kpis.daysInCurrentStage}d`} accent={kpis.daysInCurrentStage > 7 ? 'bad' : undefined} />
            </div>
            <Button size="sm" onClick={() => nav('/production')}>Open production queue <ArrowRight className="h-3.5 w-3.5 ml-1.5" /></Button>
          </div>
        );
      case 'accounts':
        return (
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-3">
              <Stat label="Estimate" value={stages.find((s) => s.id === 'estimate')?.meta || '—'} />
              <Stat label="Balance due" value={kpis.balanceDue > 0 ? `$${safeNum(kpis.balanceDue).toFixed(0)}` : 'Paid'} accent={kpis.balanceDue > 0 ? 'bad' : 'good'} />
              <Stat label="Stage" value={currentStage?.label || '—'} />
            </div>
            <div className="flex gap-2">
              <Button size="sm" onClick={() => nav('/billing')}>Open billing</Button>
              <Button size="sm" variant="outline" onClick={() => nav('/billing/new')}>New invoice</Button>
            </div>
          </div>
        );
      case 'owner':
        return (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <Stat label="Progress" value={`${Math.round((kpis.completedStages / kpis.totalStages) * 100)}%`} />
            <Stat label="Days in stage" value={`${kpis.daysInCurrentStage}d`} accent={kpis.daysInCurrentStage > 5 ? 'bad' : undefined} />
            <Stat label="Balance" value={kpis.balanceDue > 0 ? `$${safeNum(kpis.balanceDue).toFixed(0)}` : 'Paid'} accent={kpis.balanceDue > 0 ? 'warn' : 'good'} />
            <Stat label="Open tasks" value={kpis.openTasks} accent={kpis.openTasks > 2 ? 'bad' : undefined} />
          </div>
        );
      case 'patient':
        return (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">Your treatment is currently in <span className="font-semibold text-foreground">{currentStage?.label}</span>.</p>
            {kpis.balanceDue > 0 && <p className="text-sm">Outstanding balance: <span className="font-semibold">${safeNum(kpis.balanceDue).toFixed(0)}</span></p>}
          </div>
        );
    }
  };

  return (
    <div className="h-full overflow-y-auto p-4 space-y-4">
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <Icon className="h-4 w-4 text-primary" />
            {meta.title}
            <Badge variant="secondary" className="ml-auto text-[10px]">{currentStage?.label}</Badge>
          </CardTitle>
          <p className="text-xs text-muted-foreground">{meta.tagline} • <span className="font-medium text-foreground">{patientName}</span></p>
        </CardHeader>
        <CardContent>{renderRolePanel()}</CardContent>
      </Card>
    </div>
  );
}
