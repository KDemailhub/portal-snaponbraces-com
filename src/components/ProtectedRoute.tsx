import { ReactNode, useEffect, useState } from 'react';
import { Navigate, useLocation } from '@/lib/router-compat';
import { useAuth } from '@/hooks/useAuth';
import { useRole, AppRole } from '@/hooks/useRole';
import { ModuleAccessContext, ModuleAccess } from '@/hooks/useModuleAccess';
import { usePermissions, PermModule, PermAction } from '@/hooks/usePermissions';
import { RouteErrorBoundary } from '@/components/RouteErrorBoundary';
import { canSee, ModuleKey } from '@/lib/role-modules';
import { routeKeyFor, routeModule } from '@/lib/route-access';
import { permModuleForNav } from '@/lib/org-modules';
import { useOrgModules } from '@/hooks/useOrgModules';
import { useOrgRole } from '@/hooks/useOrgRole';
import { supabase } from '@/integrations/supabase/client';
import NoAccessScreen from '@/components/NoAccessScreen';
import { moduleLabel } from '@/lib/module-labels';

import { decideAdminAal } from '@/lib/admin-aal';

/** Plain verbs for permission actions shown on the no-access screen. */
const ACTION_WORDS: Record<string, string> = {
  view: 'see', create: 'add to', edit: 'change', approve: 'approve', delete: 'delete from',
  export: 'download from', administer: 'manage', review: 'review', manage: 'manage',
  open: 'open', download: 'download from', assign: 'hand over', receive: 'receive into',
};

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

  // Admin sign-in strength gate.
  // - `admin_mfa_required`  (existing): admin must have ENROLLED an authenticator.
  // - `admin_aal2_required` (new, off unless the flag row exists and is on):
  //   THIS session must have passed the code (AAL2). Without it, Google and
  //   email-link sign-ins skip the code entirely. While off, the check only
  //   reports what it would do (console), so it can be tested before enforcing.
  const [mfaCheckDone, setMfaCheckDone] = useState(false);
  const [mfaEnforcementRedirect, setMfaEnforcementRedirect] = useState<null | 'enroll' | 'challenge'>(null);
  useEffect(() => {
    let cancelled = false;
    if (!user || !isAdmin) { setMfaCheckDone(true); return; }
    // Skip the gate when the user is *already on* /profile so they can enroll.
    if (location.pathname.startsWith('/profile')) { setMfaCheckDone(true); return; }
    (async () => {
      try {
        const [{ data: flags }, { data: factors }, { data: aal }] = await Promise.all([
          supabase.from('app_feature_flags').select('name, enabled').in('name', ['admin_mfa_required', 'admin_aal2_required']).limit(2),
          supabase.auth.mfa.listFactors(),
          supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
        ]);
        if (cancelled) return;
        const on = (n: string) => Boolean(flags?.find((f: any) => f.name === n)?.enabled);
        const verified = (factors?.totp || []).some(f => f.status === 'verified');
        const decision = decideAdminAal({
          isAdmin: true,
          enforce: on('admin_aal2_required'),
          currentLevel: aal?.currentLevel as any,
          hasVerifiedFactor: verified,
        });
        if (decision === 'would_challenge' || decision === 'would_enroll') {
          console.warn(`[admin-aal] not enforced; would ${decision.replace('would_', '')} (session ${aal?.currentLevel ?? 'unknown'})`);
        }
        if (decision === 'challenge') setMfaEnforcementRedirect('challenge');
        else if (decision === 'enroll' || (on('admin_mfa_required') && !verified)) setMfaEnforcementRedirect('enroll');
        else setMfaEnforcementRedirect(null);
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
  if (mfaEnforcementRedirect === 'enroll') return <Navigate to="/profile?enroll_mfa=1" replace />;
  if (mfaEnforcementRedirect === 'challenge')
    return <Navigate to={`/auth?mfa=1&next=${encodeURIComponent(location.pathname)}`} replace />;

  // Tenant module enablement — refused BEFORE role/permission checks, so a
  // disabled module is unreachable by direct URL, not just hidden in nav.
  const gatedModule = requirePermission?.module ?? (module ? permModuleForNav(module) : null);
  if (gatedModule && !isModuleEnabled(gatedModule)) {
    return (
      <NoAccessScreen area={moduleLabel(gatedModule)} orgOff />
    );
  }

  if (requireAdmin && !isAdmin) return <NoAccessScreen area="this admin area" requirement="needs an administrator account" />;
  if (requireOrgLead && !isAdmin && !isAnyOrgLead)
    return (
      <NoAccessScreen
        area="organisation setup"
        requirement="needs an organisation owner or admin"
      />
    );
  // Page access comes from the saved permissions grid. Every page the grid
  // describes is decided by its `route.open.<page>` switch, so what an
  // administrator saves in Roles & Permissions is what actually opens — the
  // role lists below stay only for pages the grid does not describe yet.
  const routeKey = isAdmin ? null : routeKeyFor(location.pathname);
  if (routeKey) {
    if (!can('route', 'open', routeKey)) {
      // Same decision as before; only the wording differs when the page's
      // area is switched off for the person's organisation.
      const owner = routeModule(routeKey);
      if (owner && !isModuleEnabled(owner)) return <NoAccessScreen area={moduleLabel(owner)} orgOff />;
      return <NoAccessScreen area="this section" />;
    }
  } else {
    if (allowedRoles && role && !allowedRoles.includes(role) && !isAdmin)
      return <NoAccessScreen area="this section" />;
    if (module && !canSee(role, module))
      return <NoAccessScreen area={moduleLabel(permModuleForNav(module) ?? module)} />;
  }

  // Permission-driven gate (additive — admin auto-passes via can())
  if (requirePermission && !can(requirePermission.module, requirePermission.action)) {
    return (
      <NoAccessScreen
        area={moduleLabel(requirePermission.module)}
        requirement={`needs permission to ${ACTION_WORDS[requirePermission.action] ?? requirePermission.action} it`}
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
