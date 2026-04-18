import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ViewModelTypes';
import { Badge } from '@/components/ui/badge';
import { CalendarDays, Stethoscope, Factory, DollarSign, BarChart3, User, Activity } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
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
  receptionist: { title: 'Front Desk', icon: CalendarDays, tagline: 'Conversion & scheduling friction' },
  doctor: { title: 'Clinician', icon: Stethoscope, tagline: 'Diagnosis, plan & consent' },
  orthodontist: { title: 'Orthodontist', icon: Activity, tagline: 'Staging, IPR, QC & refinement' },
  technician: { title: 'Lab / Production', icon: Factory, tagline: 'Rx, queue & materials' },
  accounts: { title: 'Accounts', icon: DollarSign, tagline: 'Estimates & collections' },
  owner: { title: 'Owner', icon: BarChart3, tagline: 'Capacity, profit & bottlenecks' },
  patient: { title: 'Patient', icon: User, tagline: 'My case, simply' },
};
