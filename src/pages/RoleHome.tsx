/**
 * RoleHome — single canonical landing page that renders the right dashboard
 * for the active role. The actual dashboard files (DoctorDashboard,
 * ClientDashboard, ProductionDashboard, etc.) remain unchanged and reachable
 * at their classic URLs; this is just one switchboard so the rest of the app
 * (sidebar, deep links, hub fallbacks) can point at /home instead of
 * branching everywhere.
 *
 * Patients/admins keep using the conversational hub (Index → CommandHub).
 * This page only short-circuits the role-specific role variants.
 */
import { lazy, Suspense } from 'react';
import { Navigate } from '@/lib/router-compat';
import { useAuth } from '@/hooks/useAuth';
import { useRole } from '@/hooks/useRole';
import TodayStrip from '@/components/TodayStrip';
import ZeroAccessGate from '@/components/ZeroAccessGate';

const CommandHub          = lazy(() => import('@/pages/CommandHub'));
const DoctorDashboard     = lazy(() => import('@/pages/DoctorDashboard'));
const ClientDashboard     = lazy(() => import('@/pages/ClientDashboard'));
const UserDashboard       = lazy(() => import('@/pages/UserDashboard'));
const ProductionDashboard = lazy(() => import('@/pages/ProductionDashboard'));
const DispatchDashboard   = lazy(() => import('@/pages/DispatchDashboard'));
const FinancialDashboard  = lazy(() => import('@/pages/FinancialDashboard'));
const PatientPortal       = lazy(() => import('@/pages/PatientPortal'));

export default function RoleHome() {
  const { user, loading: authLoading } = useAuth();
  const { role, loading: roleLoading, isPatient, isAdmin } = useRole();

  if (authLoading || roleLoading) {
    return <div className="p-6 text-sm text-muted-foreground">Loading…</div>;
  }
  if (!user) return <Navigate to="/auth" replace />;

  // Patients have their own simplified portal — never hit the hub.
  if (isPatient) return wrap(<PatientPortal />);
  // Admins keep the full conversational hub (the front-door for power users).
  if (isAdmin) return wrap(<CommandHub />, true);

  switch (role) {
    case 'doctor':
      return wrap(<DoctorDashboard />, true);
    case 'clinic':
    case 'lab':
      return wrap(<ClientDashboard />, true);
    case 'production':
    case 'designer':
      return wrap(<ProductionDashboard />, true);
    case 'dispatch':
      return wrap(<DispatchDashboard />, true);
    case 'accounts':
      return wrap(<FinancialDashboard />, true);
    case 'user':
    case 'sales':
    case 'coordinator':
    case 'customer_agent':
    case 'receptionist':
      return wrap(<UserDashboard />, true);
    default:
      // Unknown / new role → fall back to the hub which is universally safe.
      return wrap(<CommandHub />, true);
  }
}

function wrap(node: React.ReactNode, withToday = false) {
  return (
    <Suspense fallback={<div className="p-6 text-sm text-muted-foreground">Loading…</div>}>
      <ZeroAccessGate>
        {withToday && (
          <div className="px-4 pt-4 md:px-6">
            <TodayStrip />
          </div>
        )}
        {node}
      </ZeroAccessGate>
    </Suspense>
  );
}
