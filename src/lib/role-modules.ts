/**
 * role-modules — single source of truth describing which top-level modules
 * each role can see in navigation, and the default Quick Capture target for
 * that role. Server-side enforcement still flows through `usePermissions.can`
 * (RBAC table); this file exists so Sidebar/MoreDrawer/FloatingDock/RoleHome
 * stop hand-rolling `isAdmin || isFoo` literals.
 *
 * Keep this in sync with the `role_permissions` seed migrations.
 */
import type { AppRole } from '@/hooks/useRole';

export type ModuleKey =
  | 'dashboard' | 'patients' | 'kanban' | 'appointments' | 'consents'
  | 'cases' | 'submitted-cases' | 'messages' | 'inbox' | 'notifications'
  | 'assets' | 'crm' | 'audit' | 'tools'
  | 'production' | 'production-pipeline' | 'dispatch' | 'inventory'
  | 'billing' | 'estimates' | 'storefront' | 'shop' | 'finance' | 'analytics' | 'vendor-performance'
  | 'team' | 'settings' | 'archives' | 'presets' | 'visual-guides'
  | 'permissions-matrix' | 'health' | 'automation' | 'export'
  | 'knowledge-base' | 'critical-transitions' | 'kiosk';

/** Default Quick Capture target hint per role. Used by FloatingDock when on a generic route. */
export const ROLE_DEFAULT_CAPTURE: Partial<Record<AppRole, string>> = {
  doctor: 'clinical',
  coordinator: 'clinical',
  receptionist: 'appointment',
  customer_agent: 'communications',
  sales: 'crm',
  production: 'production',
  designer: 'design',
  dispatch: 'dispatch',
  accounts: 'invoicing',
};

/** Modules each role can see in nav. Unlisted roles see nothing extra. */
const MATRIX: Record<AppRole, ModuleKey[]> = {
  admin: [
    'dashboard','patients','kanban','appointments','consents','cases','submitted-cases',
    'messages','inbox','notifications','assets','crm','audit','tools',
    'production','production-pipeline','dispatch','inventory',
    'billing','estimates','storefront','shop','finance','analytics','vendor-performance',
    'team','settings','archives','presets','visual-guides','permissions-matrix',
    'health','automation','export','knowledge-base','critical-transitions','kiosk',
  ],
  doctor: [
    'dashboard','patients','appointments','consents','cases','submitted-cases',
    'messages','inbox','notifications','assets','crm','billing','shop','tools','knowledge-base',
  ],
  coordinator: [
    'dashboard','patients','kanban','appointments','consents','cases','submitted-cases',
    'messages','inbox','notifications','assets','crm','audit','tools',
    'production','production-pipeline','dispatch','inventory','billing','estimates','storefront','shop','finance','analytics',
    'knowledge-base',
  ],
  receptionist: [
    'dashboard','patients','appointments','consents','submitted-cases',
    'messages','inbox','notifications','tools','kiosk','billing','estimates','storefront','shop',
  ],
  customer_agent: [
    'dashboard','patients','kanban','submitted-cases','messages','inbox','notifications',
    'assets','crm','audit','tools','knowledge-base',
  ],
  sales: [
    'dashboard','patients','submitted-cases','messages','inbox','notifications','crm','tools','estimates','storefront','shop',
  ],
  production: [
    'dashboard','production','production-pipeline','dispatch','inventory','assets',
    'messages','inbox','notifications','audit','tools',
  ],
  designer: [
    'dashboard','production','assets','messages','inbox','notifications','tools',
  ],
  dispatch: [
    'dashboard','dispatch','production','inventory','messages','inbox','notifications','tools',
  ],
  accounts: [
    'dashboard','billing','estimates','storefront','shop','finance','analytics','vendor-performance','crm','audit',
    'messages','inbox','notifications','tools',
  ],
  lab: ['dashboard','submitted-cases','messages','notifications','assets','shop'],
  clinic: ['dashboard','patients','submitted-cases','messages','notifications','billing','assets','shop'],
  user: ['dashboard','patients','submitted-cases','messages','notifications','billing','assets','shop'],
  patient: ['dashboard','messages','notifications'],
};

export function rolesForModule(module: ModuleKey): AppRole[] {
  return (Object.keys(MATRIX) as AppRole[]).filter((r) => MATRIX[r].includes(module));
}

export function canSee(role: AppRole | null | undefined, module: ModuleKey): boolean {
  if (!role) return false;
  if (role === 'admin') return true;
  return MATRIX[role]?.includes(module) ?? false;
}

export function modulesFor(role: AppRole | null | undefined): ModuleKey[] {
  if (!role) return [];
  return MATRIX[role] ?? [];
}
