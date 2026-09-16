import { ReactNode, useEffect, useState } from 'react';
import { Navigate, useLocation } from '@/lib/router-compat';
import { useAuth } from '@/hooks/useAuth';
import { useRole, AppRole } from '@/hooks/useRole';
import { ModuleAccessContext, ModuleAccess } from '@/hooks/useModuleAccess';
import { usePermissions, PermModule, PermAction } from '@/hooks/usePermissions';
import { RouteErrorBoundary } from '@/components/RouteErrorBoundary';
import { canSee, ModuleKey } from '@/lib/role-modules';
import { routeKeyFor } from '@/lib/route-access';
import { permModuleForNav } from '@/lib/org-modules';
import { useOrgModules } from '@/hooks/useOrgModules';
import { useOrgRole } from '@/hooks/useOrgRole';
import { supabase } from '@/integrations/supabase/client';
import NoAccessScreen from '@/components/NoAccessScreen';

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
  /**
   * Organisation-lead gate. Passes for a platform admin OR for anyone who is
   * owner/admin of at least one organisation. Per-organisation scoping is done
   * inside the screen (and enforced again in the database).
   */
  requireOrgLead?: boolean;
}

export default function ProtectedRoute({
  children,
  requireAdmin,
  allowedRoles,
  moduleAccess,
  requirePermission,
  module,
  requireOrgLead,
}: Props) {
  const { user, loading: authLoading } = useAuth();
  const { isAdmin, role, loading: roleLoading } = useRole();
  const { can, loading: permLoading } = usePermissions();
  const { isModuleEnabled, loading: modulesLoading } = useOrgModules();
  const { isAnyOrgLead, loading: orgRoleLoading } = useOrgRole();
  const location = useLocation();

  // Admin MFA enforcement gate. When the `admin_mfa_required` feature flag
  // is enabled, every admin must have a verified TOTP factor before they can
  // reach any protected route. Until enrolled we force them to /profile.
  const [mfaCheckDone, setMfaCheckDone] = useState(false);
  const [mfaEnforcementRedirect, setMfaEnforcementRedirect] = useState(false);
  useEffect(() => {
    let cancelled = false;
    if (!user || !isAdmin) { setMfaCheckDone(true); return; }
    // Skip the gate when the user is *already on* /profile so they can enroll.
    if (location.pathname.startsWith('/profile')) { setMfaCheckDone(true); return; }
    (async () => {
      try {
        const [{ data: flag }, { data: factors }] = await Promise.all([
          supabase.from('app_feature_flags').select('enabled').eq('name', 'admin_mfa_required').maybeSingle(),
          supabase.auth.mfa.listFactors(),
        ]);
        if (cancelled) return;
        const required = Boolean(flag?.enabled);
        const verified = (factors?.totp || []).some(f => f.status === 'verified');
        setMfaEnforcementRedirect(required && !verified);
      } catch {
        // Fail-open: never lock admins out due to a flag-check error.
      } finally {
        if (!cancelled) setMfaCheckDone(true);
      }
    })();
    return () => { cancelled = true; };
  }, [user, isAdmin, location.pathname]);

  // While auth/role/perms resolve, render nothing — the App-level <Suspense>
  // PageLoader (or the parent Layout shell) covers the screen so we don't
  // flash multiple loaders.
  if (authLoading || roleLoading || permLoading || modulesLoading || !mfaCheckDone) return null;
  if (requireOrgLead && orgRoleLoading) return null;

  if (!user) return <Navigate to="/auth" replace />;
  if (mfaEnforcementRedirect) return <Navigate to="/profile?enroll_mfa=1" replace />;

  // Tenant module enablement — refused BEFORE role/permission checks, so a
  // disabled module is unreachable by direct URL, not just hidden in nav.
  const gatedModule = requirePermission?.module ?? (module ? permModuleForNav(module) : null);
  if (gatedModule && !isModuleEnabled(gatedModule)) {
    return (
      <NoAccessScreen
        area={gatedModule.replace(/_/g, ' ')}
        requirement="is not enabled for this organisation"
      />
    );
  }

  if (requireAdmin && !isAdmin) return <NoAccessScreen area="this admin area" requirement="requires an administrator account" />;
  if (requireOrgLead && !isAdmin && !isAnyOrgLead)
    return (
      <NoAccessScreen
        area="workspace setup"
        requirement="requires being an owner or admin of an organisation"
      />
    );
  // Page access comes from the saved permissions grid. Every page the grid
  // describes is decided by its `route.open.<page>` switch, so what an
  // administrator saves in Roles & Permissions is what actually opens — the
  // role lists below stay only for pages the grid does not describe yet.
  const routeKey = isAdmin ? null : routeKeyFor(location.pathname);
  if (routeKey) {
    if (!can('route', 'open', routeKey)) return <NoAccessScreen area="this section" />;
  } else {
    if (allowedRoles && role && !allowedRoles.includes(role) && !isAdmin)
      return <NoAccessScreen area="this section" />;
    if (module && !canSee(role, module))
      return <NoAccessScreen area={module.replace(/-/g, ' ')} />;
  }

  // Permission-driven gate (additive — admin auto-passes via can())
  if (requirePermission && !can(requirePermission.module, requirePermission.action)) {
    return (
      <NoAccessScreen
        area={requirePermission.module.replace(/_/g, ' ')}
        requirement={`requires the ${requirePermission.module} · ${requirePermission.action} permission`}
      />
    );
  }

  // Determine the access level for the current role.
  // A role that already passed the page gate above but has no level listed here
  // is a wiring gap, not a refusal: fall back to view-only instead of locking
  // the page (that gap is what refused coordinators on Files and the board).
  let access: ModuleAccess = 'full';
  if (moduleAccess && role && !isAdmin) {
    const listed = moduleAccess[role];
    if (listed === 'none') return <NoAccessScreen area="this section" />;
    access = listed || 'read';
  }

  return (
    <ModuleAccessContext.Provider value={{ access }}>
      <RouteErrorBoundary label={location.pathname}>
        {children}
      </RouteErrorBoundary>
    </ModuleAccessContext.Provider>
  );
}
