import { useAuth } from '@/hooks/useAuth';
import { useRole } from '@/hooks/useRole';
import { Navigate } from 'react-router-dom';
import Dashboard from './Dashboard';
import ClientDashboard from './ClientDashboard';
import PatientPortal from './PatientPortal';
import DoctorDashboard from './DoctorDashboard';

const Index = () => {
  const { user, loading: authLoading } = useAuth();
  const { role, loading: roleLoading, isAdmin, isClient, isProduction, isCoordinator, isDispatch, isDesigner, isAccounts, isCustomerAgent, isSales, isReceptionist, isPatient, isDoctor } = useRole();

  if (authLoading || roleLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="animate-pulse text-muted-foreground">Loading...</div>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/auth" replace />;
  }

  // Production roles → Production Dashboard
  if (isProduction || isCoordinator || isDesigner) {
    return <Navigate to="/production" replace />;
  }

  // Dispatch role → Dispatch Dashboard
  if (isDispatch) {
    return <Navigate to="/dispatch" replace />;
  }

  // Accounts role → Billing
  if (isAccounts) {
    return <Navigate to="/billing" replace />;
  }

  // Receptionist role → Appointments
  if (isReceptionist) {
    return <Navigate to="/appointments" replace />;
  }

  // Customer agent / Sales → Submitted Cases
  if (isCustomerAgent || isSales) {
    return <Navigate to="/submitted-cases" replace />;
  }

  // Patient role sees PatientPortal
  if (isPatient) {
    return <PatientPortal />;
  }

  // Doctor role sees DoctorDashboard
  if (isDoctor) {
    return <DoctorDashboard />;
  }

  // Clients (lab, clinic, user) see ClientDashboard
  if (isClient) {
    return <ClientDashboard />;
  }

  // Admin sees full Dashboard
  return <Dashboard />;
};

export default Index;
