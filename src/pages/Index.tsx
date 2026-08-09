import { useAuth } from '@/hooks/useAuth';
import { useRole } from '@/hooks/useRole';
import { Navigate } from '@/lib/router-compat';
import { lazy, Suspense } from 'react';
import PatientPortal from './PatientPortal';

// Hub-first landing: every non-patient role lands on the Conversational
// Command Hub. Old role-specific dashboards remain reachable at their
// classic URLs (/dashboard, /doctor-dashboard, /production, etc.).
const CommandHub = lazy(() => import('./CommandHub'));

const Index = () => {
  const { user, loading: authLoading } = useAuth();
  const { role, loading: roleLoading, isPatient } = useRole();

  if (authLoading || roleLoading) return null;
  if (!user) return <Navigate to="/auth" replace />;

  // Patients keep the simplified portal — never see the command bar
  if (isPatient) return <PatientPortal />;

  // Everyone else gets the Conversational Clinical OS as the front door.
  return (
    <Suspense fallback={<div className="p-6 text-sm text-muted-foreground">Loading hub…</div>}>
      <CommandHub />
    </Suspense>
  );
};

export default Index;
