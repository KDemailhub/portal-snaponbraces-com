/**
 * route-access — one place that answers "can this role actually OPEN this page?"
 *
 * Why this file exists: every page gate lives in `src/routes/_shell/*.tsx` as
 * `<ProtectedRoute allowedRoles={[...]}>`, but the places that *offer* a
 * destination (command palette, live-search suggestions, notification links,
 * activity feed) each hand-rolled their own `isAdmin || isFoo` literals. They
 * drifted, so roles were offered links that answered "No access to this
 * section" — e.g. the palette offered Kanban and Global Assets to every role,
 * and appointment notifications pointed a clinic at a page it cannot open.
 *
 * ROUTE_ROLES below mirrors the route files exactly and is verified by
 * `scripts/lint-route-access.mjs`. Paths with `$param` segments match any
 * single segment. Routes gated some other way (admin-only guards, org
 * ownership, permission checks) are intentionally absent: `canOpenRoute`
 * returns true for anything it does not know about, so this never hides more
 * than it can prove.
 */
import type { AppRole } from '@/hooks/useRole';

/** GENERATED from src/routes/_shell — keep in sync (lint-route-access.mjs). */
export const ROUTE_ROLES: Record<string, AppRole[]> = {
  '/analytics': ['admin', 'accounts', 'coordinator'],
  '/analytics/vendors': ['admin', 'accounts', 'coordinator'],
  '/appointments': ['admin', 'coordinator', 'receptionist', 'doctor'],
  '/assets': ['admin', 'coordinator', 'production', 'designer', 'customer_agent', 'lab', 'clinic', 'doctor', 'user'],
  '/audit-logs': ['admin', 'coordinator', 'production', 'designer', 'dispatch', 'accounts', 'customer_agent'],
  '/billing': ['admin', 'accounts', 'sales', 'coordinator', 'customer_agent', 'receptionist', 'lab', 'clinic', 'doctor', 'user'],
  '/billing/$invoiceId': ['admin', 'accounts', 'sales', 'coordinator', 'customer_agent', 'receptionist', 'lab', 'clinic', 'doctor', 'user'],
  '/billing/estimate/$estimateId': ['admin', 'accounts', 'receptionist', 'sales', 'coordinator'],
  '/billing/estimate/new': ['admin', 'accounts', 'receptionist', 'sales'],
  '/billing/estimates': ['admin', 'accounts', 'receptionist', 'sales', 'coordinator'],
  '/billing/expenses': ['admin', 'accounts', 'coordinator'],
  '/billing/new': ['admin', 'accounts', 'receptionist'],
  '/billing/receipts': ['admin', 'accounts', 'coordinator', 'lab', 'clinic', 'doctor', 'user'],
  '/my-orders': ['admin', 'accounts', 'receptionist', 'sales', 'coordinator', 'doctor', 'clinic', 'lab', 'user'],
  '/case-submission': ['admin', 'coordinator', 'doctor', 'customer_agent', 'sales', 'receptionist', 'lab', 'clinic', 'user'],
  '/case-submission/$id': ['admin', 'coordinator', 'doctor', 'customer_agent', 'sales', 'receptionist', 'lab', 'clinic', 'user'],
  '/case/$patientId': ['admin', 'coordinator', 'doctor', 'customer_agent', 'sales', 'receptionist', 'lab', 'clinic', 'user'],
  '/clinical-notes': ['admin', 'coordinator', 'doctor'],
  '/clinical-notes/$patientId': ['admin', 'coordinator', 'doctor'],
  '/command': ['admin', 'coordinator', 'doctor', 'customer_agent', 'sales', 'production', 'designer', 'dispatch', 'accounts', 'receptionist', 'lab', 'clinic', 'user'],
  '/consent-forms': ['admin', 'coordinator', 'receptionist', 'doctor'],
  '/crm': ['admin', 'sales', 'customer_agent', 'coordinator'],
  '/dashboard': ['admin', 'coordinator', 'doctor', 'customer_agent', 'sales', 'receptionist', 'accounts', 'lab', 'clinic', 'user'],
  '/dispatch': ['admin', 'dispatch', 'coordinator', 'production', 'accounts', 'customer_agent'],
  '/finance': ['admin', 'accounts', 'coordinator'],
  '/finance/ledger': ['admin', 'accounts'],
  '/finance/rate-cards': ['admin', 'accounts', 'clinic', 'lab'],
  '/inventory': ['admin', 'production', 'coordinator', 'dispatch', 'accounts'],
  '/kanban': ['admin', 'coordinator', 'customer_agent', 'sales', 'doctor', 'receptionist', 'accounts'],
  '/kanban/board': ['admin', 'coordinator', 'customer_agent', 'sales'],
  '/messages': ['admin', 'coordinator', 'doctor', 'customer_agent', 'sales', 'receptionist', 'production', 'designer', 'dispatch', 'accounts', 'lab', 'clinic', 'user'],
  '/notifications': ['admin', 'coordinator', 'doctor', 'customer_agent', 'sales', 'receptionist', 'production', 'designer', 'dispatch', 'accounts', 'lab', 'clinic', 'user'],
  '/patient/$id': ['admin', 'coordinator', 'doctor', 'customer_agent', 'sales', 'receptionist', 'production', 'designer', 'dispatch', 'accounts', 'lab', 'clinic', 'user'],
  '/plan/$id': ['admin', 'coordinator', 'doctor'],
  '/procedures/$patientId': ['admin', 'coordinator', 'doctor'],
  '/production': ['admin', 'production', 'coordinator', 'designer', 'dispatch', 'accounts', 'customer_agent'],
  '/production/$id': ['admin', 'production', 'coordinator', 'designer', 'dispatch', 'accounts', 'customer_agent'],
  '/production/job/$id': ['admin', 'production', 'coordinator', 'designer', 'dispatch', 'accounts', 'customer_agent'],
  '/production/new': ['admin', 'production', 'coordinator'],
  '/shop': ['admin', 'accounts', 'receptionist', 'sales', 'coordinator', 'doctor', 'clinic', 'lab', 'user'],
  '/storefront': ['admin', 'accounts', 'receptionist', 'sales'],
  '/submitted-cases': ['admin', 'coordinator', 'doctor', 'customer_agent', 'sales', 'receptionist', 'lab', 'clinic', 'user'],
  '/visit/$appointmentId': ['admin', 'coordinator', 'receptionist', 'doctor'],
  '/work-order/$id': ['admin', 'coordinator', 'doctor', 'customer_agent', 'sales', 'production', 'designer', 'lab', 'clinic', 'user'],
};

/** Strip query/hash and any trailing slash (except the root). */
function normalise(path: string): string {
  const clean = path.split('?')[0]!.split('#')[0]!;
  return clean.length > 1 ? clean.replace(/\/+$/, '') : clean;
}

function segmentsMatch(pattern: string, actual: string): boolean {
  const p = pattern.split('/');
  const a = actual.split('/');
  if (p.length !== a.length) return false;
  return p.every((seg, i) => (seg.startsWith('$') ? !!a[i] : seg === a[i]));
}

/**
 * The grid key for a path, e.g. '/billing/9f0b' → '/billing/$invoiceId'.
 * Each key has exactly one `route.open.<key>` permission row, so opening a
 * section for a role is a switch in Roles & Permissions rather than a code
 * change. Returns null for paths the grid does not describe.
 */
const GRID_ALIASES: Record<string, string> = {
  '/clinical-notes': '/clinical-notes/$patientId',
};

export function routeKeyFor(path: string): string | null {
  const target = normalise(path);
  // List pages share their detail page's grid switch, so one saved setting decides both.
  if (GRID_ALIASES[target]) return GRID_ALIASES[target];
  if (ROUTE_ROLES[target]) return target;
  for (const pattern of Object.keys(ROUTE_ROLES)) {
    if (pattern.includes('$') && segmentsMatch(pattern, target)) return pattern;
  }
  return null;
}

/** True when the path is an admin-only area, which the grid never describes. */
export function isAdminOnlyPath(path: string): boolean {
  return normalise(path).startsWith('/admin/');
}

/**
 * Grid-backed answer to "can this person open this page?".
 * `isGranted` is asked only for paths the grid describes; unknown paths return
 * true, so this hides dead ends and never invents new restrictions.
 */
export function canOpenRouteWithGrants(
  role: AppRole | null | undefined,
  path: string,
  isGranted: (routeKey: string) => boolean,
): boolean {
  if (!role) return false;
  if (role === 'admin') return true;
  if (isAdminOnlyPath(path)) return false;
  const key = routeKeyFor(path);
  if (!key) return true;
  return isGranted(key);
}

/**
 * Role-table fallback, used only while the grid is still loading (and by the
 * build-time guard). ROUTE_ROLES mirrors the page gates; the grid is seeded
 * from exactly these sets.
 */
export function canOpenRoute(role: AppRole | null | undefined, path: string): boolean {
  return canOpenRouteWithGrants(role, path, (key) => ROUTE_ROLES[key]!.includes(role!));
}

/**
 * The service module that owns a page (mirrors SQL public.route_module). When
 * that module is switched off for the person's organisation the page is hidden.
 * null = structural page, always available.
 */
export function routeModule(key: string | null | undefined): string | null {
  if (!key) return null;
  const k = key;
  const starts = (x: string) => k === x || k.startsWith(`${x}/`);
  if (starts('/analytics')) return 'analytics';
  if (starts('/appointments') || k.startsWith('/visit/')) return 'appointments';
  if (k === '/assets') return 'assets';
  if (k === '/audit-logs') return 'audit';
  if (starts('/billing')) return 'invoicing';
  if (k === '/shop' || k === '/my-orders') return 'storefront';
  if (starts('/case-submission') || k === '/submitted-cases' || k.startsWith('/case/') || k.startsWith('/plan/')) return 'case_planning';
  if (starts('/clinical-notes') || k.startsWith('/procedures/') || k === '/consent-forms') return 'clinical';
  if (k === '/crm') return 'crm';
  if (k === '/dispatch') return 'dispatch';
  if (starts('/finance')) return 'finance';
  if (k === '/inventory') return 'inventory';
  if (starts('/kanban')) return 'kanban';
  if (k === '/messages') return 'communications';
  if (starts('/production')) return 'production';
  if (k.startsWith('/work-order/')) return 'aligner_manufacturing';
  return null;
}
