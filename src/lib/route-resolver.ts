/**
 * route-resolver — Single-source-of-truth lookup for module → route mapping.
 *
 * Used by CommandHub and intent-parser. Wraps the nav-catalogue so we don't
 * hand-maintain duplicate moduleRoutes maps in multiple files.
 */
import { NAV_CATALOGUE, resolveRoute, type NavEntry } from './nav-catalogue';

/** Common short keys ↔ catalogue entry IDs. */
const MODULE_KEY_TO_ID: Record<string, string> = {
  billing: 'm.billing', invoices: 'm.billing',
  estimates: 'm.estimates.list', estimate: 'm.estimates.list', quotes: 'm.estimates.list', quotation: 'm.estimates.list',
  'new estimate': 'm.estimates.new',
  storefront: 'm.storefront', catalog: 'm.storefront', products: 'm.storefront',
  expenses: 'm.expenses', receipts: 'm.receipts',
  messages: 'm.messages', chat: 'm.messages',
  notifications: 'm.notifications',
  kanban: 'm.kanban', cases: 'm.kanban',
  dashboard: 'm.dashboard',
  appointments: 'm.appointments', calendar: 'm.appointments',
  inventory: 'm.inventory',
  assets: 'm.assets', files: 'm.assets',
  crm: 'm.crm',
  team: 'm.team',
  settings: 'm.settings',
  presets: 'm.presets',
  consents: 'm.consents', 'consent forms': 'm.consents',
  production: 'm.production',
  'production pipeline': 'm.production-pipeline',
  dispatch: 'm.dispatch',
  finance: 'm.finance', financial: 'm.finance',
  reports: 'm.analytics', analytics: 'm.analytics',
  graph: 'm.graph', relationships: 'm.graph',
  command: 'm.command', hub: 'm.command',
  archives: 'm.archives',
};

/** Resolve a short module key (e.g. "billing", "kanban") to its route. */
export function routeForModuleKey(key: string, ctx: { patientId?: string } = {}): string | null {
  const id = MODULE_KEY_TO_ID[key.toLowerCase().trim()];
  if (!id) return null;
  const entry = NAV_CATALOGUE.find((e) => e.id === id);
  return entry ? resolveRoute(entry, ctx) : null;
}

export function moduleEntries(): NavEntry[] {
  return NAV_CATALOGUE.filter((e) => e.group === 'module');
}
