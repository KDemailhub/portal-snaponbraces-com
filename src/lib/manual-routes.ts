/**
 * Maps the current route path to module/action hints used to filter the
 * help manual to topics relevant on that screen.
 *
 * The manual page uses `route_hints` for prefix matching and (module, action)
 * for permission filtering. This file is a single source of truth so the
 * "open contextual help" button surfaces the right starting list.
 */
import type { PermModule, PermAction } from '@/hooks/usePermissions';

export interface RouteContext {
  module?: PermModule;
  action?: PermAction;
  /** Route prefixes used to match `manual_topics.route_hints`. */
  routes: string[];
}

const RULES: Array<{ test: (path: string) => boolean; ctx: RouteContext }> = [
  { test: p => p === '/' || p === '/dashboard', ctx: { routes: ['/'] } },
  { test: p => p.startsWith('/case-submission'), ctx: { module: 'kanban', action: 'create', routes: ['/case-submission'] } },
  { test: p => p.startsWith('/submitted-cases'), ctx: { module: 'kanban', action: 'view', routes: ['/submitted-cases'] } },
  { test: p => p.startsWith('/billing/expenses'), ctx: { module: 'invoicing', action: 'create', routes: ['/billing/expenses', '/billing'] } },
  { test: p => p.startsWith('/billing/receipts'), ctx: { module: 'invoicing', action: 'create', routes: ['/billing/receipts', '/billing'] } },
  { test: p => p.startsWith('/billing'), ctx: { module: 'invoicing', action: 'view', routes: ['/billing'] } },
  { test: p => p.startsWith('/production'), ctx: { module: 'production', action: 'view', routes: ['/production'] } },
  { test: p => p.startsWith('/dispatch'), ctx: { module: 'dispatch', action: 'view', routes: ['/dispatch'] } },
  { test: p => p.startsWith('/inventory'), ctx: { module: 'production', action: 'edit', routes: ['/inventory'] } },
  { test: p => p.startsWith('/messages'), ctx: { module: 'communications', action: 'view', routes: ['/messages'] } },
  { test: p => p.startsWith('/assets'), ctx: { module: 'assets', action: 'view', routes: ['/assets'] } },
  { test: p => p.startsWith('/crm'), ctx: { module: 'crm', action: 'view', routes: ['/crm'] } },
  { test: p => p.startsWith('/team'), ctx: { module: 'settings', action: 'administer', routes: ['/team'] } },
  { test: p => p.startsWith('/admin/exports'), ctx: { module: 'audit', action: 'export', routes: ['/admin/exports'] } },
  { test: p => p.startsWith('/admin/archives') || p.startsWith('/archives'), ctx: { module: 'settings', action: 'administer', routes: ['/admin/archives'] } },
  { test: p => p.startsWith('/calendar') || p.startsWith('/appointments'), ctx: { routes: ['/calendar'] } },
];

export function routeContextFor(pathname: string): RouteContext {
  const found = RULES.find(r => r.test(pathname));
  return found ? found.ctx : { routes: [] };
}
