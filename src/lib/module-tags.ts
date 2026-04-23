/**
 * Canonical module tags for visual guides. Each tag is paired with the route
 * prefixes it covers, so a given location can be mapped to its module tag.
 */

export interface ModuleTag {
  id: string;
  label: string;
  /** Route prefixes (lowercase) that belong to this module. */
  routes: string[];
}

export const MODULE_TAGS: ModuleTag[] = [
  { id: 'general', label: 'General', routes: [] },
  { id: 'dashboard', label: 'Dashboard', routes: ['/', '/dashboard', '/doctor-dashboard', '/client-dashboard', '/user-dashboard'] },
  { id: 'command', label: 'Command Hub', routes: ['/command'] },
  { id: 'patients', label: 'Patients / Projects', routes: ['/patient', '/case', '/graph'] },
  { id: 'case-submission', label: 'Case Submission', routes: ['/case-submission', '/submitted-cases', '/work-order'] },
  { id: 'plan-editor', label: 'Plan Editor', routes: ['/plan'] },
  { id: 'kanban', label: 'Kanban Board', routes: ['/kanban'] },
  { id: 'billing', label: 'Billing', routes: ['/billing', '/finance'] },
  { id: 'production', label: 'Production', routes: ['/production'] },
  { id: 'dispatch', label: 'Dispatch', routes: ['/dispatch'] },
  { id: 'inventory', label: 'Inventory', routes: ['/inventory'] },
  { id: 'crm', label: 'CRM Hub', routes: ['/crm'] },
  { id: 'messaging', label: 'Messaging', routes: ['/messages', '/notifications', '/inbox'] },
  { id: 'appointments', label: 'Appointments', routes: ['/appointments', '/kiosk'] },
  { id: 'clinical', label: 'Clinical', routes: ['/clinical-notes', '/consent-forms', '/procedures'] },
  { id: 'assets', label: 'Assets', routes: ['/assets'] },
  { id: 'analytics', label: 'Analytics', routes: ['/analytics'] },
  { id: 'admin', label: 'Admin Tools', routes: ['/team', '/settings', '/preset-forms', '/admin', '/archives', '/audit-logs', '/notification-settings', '/agent'] },
  { id: 'profile', label: 'Profile & Account', routes: ['/profile', '/auth', '/reset-password'] },
];

/** Resolve a route pathname to its best-matching module tag id. */
export function moduleTagForRoute(pathname: string): string {
  if (!pathname) return 'general';
  const lc = pathname.toLowerCase();
  // Find the longest-matching route prefix across modules.
  let best: { tag: string; len: number } = { tag: 'general', len: 0 };
  for (const m of MODULE_TAGS) {
    for (const r of m.routes) {
      if (r === '/' && lc === '/') {
        if (best.len < 1) best = { tag: m.id, len: 1 };
        continue;
      }
      if (r !== '/' && (lc === r || lc.startsWith(r + '/'))) {
        if (r.length > best.len) best = { tag: m.id, len: r.length };
      }
    }
  }
  return best.tag;
}

export function moduleTagLabel(id: string): string {
  return MODULE_TAGS.find((m) => m.id === id)?.label ?? id;
}

/** Roles that can be assigned in `visible_roles`. */
export const GUIDE_ROLES = [
  'all',
  'admin',
  'doctor',
  'clinic',
  'lab',
  'production',
  'coordinator',
  'dispatch',
  'designer',
  'customer_agent',
  'accounts',
  'sales',
  'receptionist',
  'patient',
  'user',
] as const;
export type GuideRole = (typeof GUIDE_ROLES)[number];
