import { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '@/hooks/useAuth';
import { useRole, AppRole } from '@/hooks/useRole';
import { ModuleAccessContext, ModuleAccess } from '@/hooks/useModuleAccess';
import { usePermissions, PermModule, PermAction } from '@/hooks/usePermissions';
import { RouteErrorBoundary } from '@/components/RouteErrorBoundary';
import { canSee, ModuleKey } from '@/lib/role-modules';

interface Props {
  children: ReactNode;
  requireAdmin?: boolean;
  allowedRoles?: AppRole[];
  /** Module-level access: full (CRUD), read (view only), domain (role-scoped subset) */
  moduleAccess?: Partial<Record<AppRole, ModuleAccess>>;
  /** Data-driven permission gate. When set, user must have this (module,action). */
  requirePermission?: { module: PermModule; action: PermAction };
  /**
   * Visibility-matrix gate. When set, only roles listed in MATRIX[role].includes(module)
   * may access this route. Use this as the preferred way to gate routes — it shares the
   * single source of truth with the sidebar and MoreDrawer.
   */
  module?: ModuleKey;
}

export default function ProtectedRoute({
  children,
  requireAdmin,
  allowedRoles,
  moduleAccess,
  requirePermission,
  module,
}: Props) {
  const { user, loading: authLoading } = useAuth();
  const { isAdmin, role, loading: roleLoading } = useRole();
  const { can, loading: permLoading } = usePermissions();
  const location = useLocation();

  // While auth/role/perms resolve, render nothing — the App-level <Suspense>
  // PageLoader (or the parent Layout shell) covers the screen so we don't
  // flash multiple loaders.
  if (authLoading || roleLoading || permLoading) return null;

  if (!user) return <Navigate to="/auth" replace />;
  if (requireAdmin && !isAdmin) return <Navigate to="/" replace />;
  if (allowedRoles && role && !allowedRoles.includes(role) && !isAdmin) return <Navigate to="/" replace />;
  if (module && !canSee(role, module)) return <Navigate to="/" replace />;

  // Permission-driven gate (additive — admin auto-passes via can())
  if (requirePermission && !can(requirePermission.module, requirePermission.action)) {
    return <Navigate to="/" replace />;
  }

  // Determine the access level for the current role
  let access: ModuleAccess = 'full';
  if (moduleAccess && role && !isAdmin) {
    access = moduleAccess[role] || 'none';
    if (access === 'none') return <Navigate to="/" replace />;
  }

  return (
    <ModuleAccessContext.Provider value={{ access }}>
      <RouteErrorBoundary label={location.pathname}>
        {children}
      </RouteErrorBoundary>
    </ModuleAccessContext.Provider>
  );
}
