import { ReactNode } from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '@/hooks/useAuth';
import { useRole, AppRole } from '@/hooks/useRole';
import { ModuleAccessContext, ModuleAccess } from '@/hooks/useModuleAccess';

interface Props {
  children: ReactNode;
  requireAdmin?: boolean;
  allowedRoles?: AppRole[];
  /** Module-level access: full (CRUD), read (view only), domain (role-scoped subset) */
  moduleAccess?: Partial<Record<AppRole, ModuleAccess>>;
}

export default function ProtectedRoute({ children, requireAdmin, allowedRoles, moduleAccess }: Props) {
  const { user, loading: authLoading } = useAuth();
  const { isAdmin, role, loading: roleLoading } = useRole();

  if (authLoading || roleLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="animate-pulse text-muted-foreground">Loading...</div>
      </div>
    );
  }

  if (!user) return <Navigate to="/auth" replace />;
  if (requireAdmin && !isAdmin) return <Navigate to="/" replace />;
  if (allowedRoles && role && !allowedRoles.includes(role) && !isAdmin) return <Navigate to="/" replace />;

  // Determine the access level for the current role
  let access: ModuleAccess = 'full';
  if (moduleAccess && role && !isAdmin) {
    access = moduleAccess[role] || 'none';
    if (access === 'none') return <Navigate to="/" replace />;
  }

  return (
    <ModuleAccessContext.Provider value={{ access }}>
      {children}
    </ModuleAccessContext.Provider>
  );
}
