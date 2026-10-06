/**
 * org-modules — the SINGLE source of truth for per-organisation module
 * enablement on the client. It mirrors the SQL resolver
 * `public.org_module_enabled(_org, _module)` exactly:
 *
 *   - absence of a row means ENABLED (a newly introduced module must never
 *     silently vanish for an existing tenant);
 *   - 'settings' is never gateable, so an admin can always get back in to
 *     re-enable a module they switched off.
 *
 * Nothing else may hold a second copy of this list. Navigation
 * (`Sidebar` → `usePermissions.can`), route guards (`ProtectedRoute`) and the
 * database (`has_permission`) all read this same resolver.
 *
 * Relationship to `org_claim_types`: modules answer "does this tenant see
 * Finance at all"; `org_claim_types` configures which contribution claim
 * types an org uses INSIDE an enabled Finance module. The module gate
 * short-circuits first, so disabling Finance implicitly hides claim types
 * without mutating their own flags — re-enabling restores the previous
 * configuration and never touches existing claims or postings.
 */
import type { PermModule } from '@/hooks/usePermissions';
import type { ModuleKey } from '@/lib/role-modules';

/**
 * Modules that can never be disabled (escape hatch for re-enablement).
 * 'route' holds the per-page "can open" switches, so switching it off wholesale
 * would lock everyone out of every page — it is decided switch by switch.
 */
export const NON_GATEABLE_MODULES: readonly PermModule[] = ['settings', 'route'];

export function isGateableModule(module: string): boolean {
  return !NON_GATEABLE_MODULES.includes(module as PermModule);
}

/**
 * Nav module key → permission module. Used so a route gated only by
 * `module={navKey}` is subject to the same enablement gate as a route gated by
 * `requirePermission`. `null` = structural nav (always available).
 */
export const NAV_TO_PERM_MODULE: Record<ModuleKey, PermModule | null> = {
  dashboard: null,
  patients: 'clinical',
  kanban: 'kanban',
  appointments: 'appointments',
  consents: 'clinical',
  cases: 'case_planning',
  'submitted-cases': 'case_planning',
  messages: 'communications',
  inbox: null,
  notifications: null,
  assets: 'assets',
  crm: 'crm',
  audit: 'audit',
  tools: 'tools',
  production: 'production',
  'production-pipeline': 'production',
  dispatch: 'dispatch',
  inventory: 'inventory',
  billing: 'invoicing',
  estimates: 'invoicing',
  storefront: 'invoicing',
  shop: 'storefront',
  finance: 'finance',
  analytics: 'analytics',
  'vendor-performance': 'vendor',
  team: null,
  settings: 'settings',
  archives: null,
  presets: 'presets',
  'visual-guides': 'presets',
  'permissions-matrix': null,
  health: null,
  automation: null,
  export: null,
  'knowledge-base': 'knowledge',
  'critical-transitions': 'critical_transitions',
  kiosk: 'kiosk',
};

export function permModuleForNav(navKey: ModuleKey): PermModule | null {
  return NAV_TO_PERM_MODULE[navKey] ?? null;
}
