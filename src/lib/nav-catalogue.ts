/**
 * Navigation catalogue — single source of truth for every navigable surface.
 *
 * Used by HubLiveSearch (Suggestions group), CommandHub routing, and the
 * intent-parser. Adding an entry here makes it instantly searchable across
 * the entire app — zero network, zero AI, <1ms match latency.
 *
 * `requiresPatient` triggers the two-step "Which patient?" sub-picker.
 * `suggests` lists follow-up entry IDs to surface as Next-step actions.
 */

export type NavGroup = 'module' | 'patient-tab' | 'action' | 'report';

export interface NavEntry {
  id: string;
  label: string;
  /** Lowercase keywords / synonyms / verb forms — matched as substrings. */
  keywords: string[];
  /** Static route, or function building a route from { patientId } if patient-bound. */
  route: string | ((ctx: { patientId?: string }) => string);
  group: NavGroup;
  /** When true, picking this entry triggers a Patient sub-picker first. */
  requiresPatient?: boolean;
  /** Optional follow-up entry IDs to surface as next-step actions. */
  suggests?: string[];
  /** Optional short hint for the dropdown. */
  hint?: string;
  /** lucide-react icon name to render in HubLiveSearch. */
  icon?:
    | 'patient' | 'invoice' | 'case' | 'note' | 'aligner'
    | 'module' | 'action' | 'report' | 'graph' | 'analytics'
    | 'message' | 'calendar' | 'production' | 'inventory' | 'settings';
}

/* ---------- Top-level modules ---------- */
const MODULES: NavEntry[] = [
  { id: 'm.command', label: 'Search & Ask', keywords: ['command', 'hub', 'home', 'start', 'search', 'ask', 'assistant'],
    route: '/command', group: 'module', icon: 'module' },
  { id: 'm.dashboard', label: 'Dashboard', keywords: ['dashboard', 'overview', 'home'],
    route: '/dashboard', group: 'module', icon: 'module' },
  { id: 'm.analytics', label: 'Business Overview', keywords: ['analytics', 'business overview', 'insights', 'metrics', 'kpi', 'stats', 'reports dashboard'],
    route: '/analytics', group: 'module', icon: 'analytics',
    suggests: ['r.financial', 'r.aligner-adherence', 'r.production-throughput'] },
  { id: 'm.vendor-performance', label: 'Vendor Reports', keywords: ['vendor reports', 'vendor', 'vendors', 'supplier', 'suppliers', 'vendor performance', 'lab performance'],
    route: '/analytics/vendors', group: 'module', icon: 'analytics' },
  { id: 'm.vendors', label: 'Vendors', keywords: ['vendor', 'vendors', 'supplier', 'suppliers', 'subcontractor', 'outsource', 'add vendor', 'setup vendor'],
    route: '/crm?kind=vendor', group: 'module', icon: 'module' },
  { id: 'm.practice-reports', label: 'Practice Reports', keywords: ['practice reports', 'doctor wise', 'doctor report', 'service wise', 'service report', 'commission report', 'clinic trends'],
    route: '/practice-reports', group: 'module', icon: 'analytics' },
  { id: 'm.admin-share-audit', label: 'Shared Link Views', keywords: ['shared links', 'share audit', 'share link audit', 'shared link views', 'audit shares'],
    route: '/admin/share-audit', group: 'module', icon: 'settings' },
  { id: 'm.billing', label: 'Billing & Invoices', keywords: ['billing', 'invoice', 'invoices', 'bills', 'finance'],
    route: '/billing', group: 'module', icon: 'invoice',
    suggests: ['a.invoice-overdue', 'a.invoice-draft', 'r.financial'] },
  { id: 'm.estimates.new', label: 'New Estimate', keywords: ['estimate', 'estimates', 'quote', 'quotation', 'proforma'],
    route: '/billing/estimate/new', group: 'module', icon: 'invoice' },
  { id: 'm.estimates.list', label: 'Estimates', keywords: ['estimate', 'estimates', 'quotes', 'quotations', 'register'],
    route: '/billing/estimates', group: 'module', icon: 'invoice' },
  { id: 'm.storefront', label: 'Shop Products', keywords: ['shop products', 'manage shop', 'storefront', 'products', 'catalog', 'variants', 'shop', 'sellable'],
    route: '/storefront', group: 'module', icon: 'module' },
  { id: 'm.my-orders', label: 'My orders', keywords: ['my orders', 'orders', 'basket', 'estimate', 'shop', 'purchases'],
    route: '/my-orders', group: 'module', icon: 'invoice' },
  { id: 'm.expenses', label: 'Expenses', keywords: ['expense', 'expenses', 'spend', 'spending', 'costs'],
    route: '/billing/expenses', group: 'module', icon: 'invoice' },
  { id: 'm.receipts', label: 'Receipts', keywords: ['receipt', 'receipts', 'paid', 'payments'],
    route: '/billing/receipts', group: 'module', icon: 'invoice' },
  { id: 'm.inventory', label: 'Inventory', keywords: ['inventory', 'stock', 'supplies', 'items'],
    route: '/inventory', group: 'module', icon: 'inventory' },
  { id: 'm.production', label: 'Production', keywords: ['production', 'jobs', 'lab', 'manufacturing', 'pipeline', 'kanban'],
    route: '/production', group: 'module', icon: 'production',
    suggests: ['a.job-overdue'] },
  { id: 'm.dispatch', label: 'Dispatch', keywords: ['dispatch', 'shipping', 'delivery', 'courier'],
    route: '/dispatch', group: 'module', icon: 'module' },
  { id: 'm.appointments', label: 'Appointments', keywords: ['appointment', 'appointments', 'calendar', 'schedule', 'today'],
    route: '/appointments', group: 'module', icon: 'calendar' },
  { id: 'm.kanban', label: 'Status Board', keywords: ['status board', 'status', 'kanban', 'cases', 'board', 'workflow'],
    route: '/kanban', group: 'module', icon: 'case' },
  { id: 'm.cases', label: 'Case Requests (sent & drafts)', keywords: ['lab cases', 'drafts', 'submitted cases', 'case requests', 'requests'],
    route: '/submitted-cases', group: 'module', icon: 'case' },
  { id: 'm.case-submission', label: 'Send a New Case', keywords: ['send case', 'lab', 'new case', 'submit case', 'case submission', 'add case'],
    route: '/case-submission', group: 'module', icon: 'case' },
  { id: 'm.crm', label: 'Contacts', keywords: ['contacts', 'vendors', 'address book', 'crm', 'clients', 'clinics', 'doctors', 'companies', 'labs'],
    route: '/crm', group: 'module', icon: 'module' },
  { id: 'm.messages', label: 'Messages', keywords: ['message', 'messages', 'chat', 'inbox', 'communication'],
    route: '/messages', group: 'module', icon: 'message',
    suggests: ['a.messages-patient'] },
  { id: 'm.notifications', label: 'Notifications', keywords: ['notification', 'notifications', 'alerts', 'bell'],
    route: '/notifications', group: 'module', icon: 'module' },
  { id: 'm.assets', label: 'All Files', keywords: ['all files', 'photos', 'asset', 'assets', 'files', 'media', 'images', 'documents'],
    route: '/assets', group: 'module', icon: 'module' },
  { id: 'm.consents', label: 'Consent Forms', keywords: ['consent', 'consents', 'consent forms', 'forms'],
    route: '/consent-forms', group: 'module', icon: 'note' },
  { id: 'm.graph', label: 'Connections Map', keywords: ['connections', 'graph', 'relationships', 'links', 'network', 'map'],
    route: '/graph', group: 'module', icon: 'graph' },
  { id: 'm.finance', label: 'Finance Overview', keywords: ['finance overview', 'finance', 'financial', 'revenue', 'income'],
    route: '/finance', group: 'module', icon: 'analytics',
    suggests: ['r.financial', 'm.analytics'] },
  { id: 'm.contribution', label: 'Earnings & Shares', keywords: ['earnings and shares', 'contribution', 'ledger', 'share', 'consultant share', 'commission', 'payout', 'earnings'],
    route: '/finance/ledger', group: 'module', icon: 'analytics',
    suggests: ['m.rate-cards', 'm.finance'] },
  { id: 'm.rate-cards', label: 'Share Rates & Terms', keywords: ['share rates', 'terms', 'rate card', 'rates', 'fee schedule', 'settlement', 'tds', 'gst', 'share model', 'commission rate'],
    route: '/finance/rate-cards', group: 'module', icon: 'analytics',
    suggests: ['m.contribution'] },
  { id: 'm.audit', label: 'Activity History', keywords: ['activity history', 'audit', 'logs', 'history', 'activity log', 'compliance'],
    route: '/audit-logs', group: 'module', icon: 'note' },
  { id: 'm.team', label: 'Team', keywords: ['team management', 'team', 'users', 'members', 'staff'],
    route: '/team', group: 'module', icon: 'module' },
  { id: 'm.settings', label: 'Settings', keywords: ['settings', 'preferences', 'config'],
    route: '/settings', group: 'module', icon: 'settings' },
  { id: 'm.presets', label: 'Forms & Lists', keywords: ['forms and lists', 'lists', 'procedures list', 'preset', 'presets', 'templates', 'preset forms'],
    route: '/preset-forms', group: 'module', icon: 'settings' },
  { id: 'm.archives', label: 'Archived Items', keywords: ['archived items', 'archive', 'archives', 'deleted', 'trash'],
    route: '/archives', group: 'module', icon: 'module' },
];

/* ---------- Patient workbench tabs (require a patient context) ---------- */
const PATIENT_TABS: NavEntry[] = [
  { id: 'pt.workbench', label: 'Project Overview', keywords: ['project overview', 'workbench', 'plans', 'phases', 'overview'],
    route: ({ patientId }) => `/patient/${patientId}?tab=workbench`,
    group: 'patient-tab', requiresPatient: true, icon: 'patient' },
  { id: 'pt.medical', label: 'Medical History', keywords: ['medical', 'medical history', 'health'],
    route: ({ patientId }) => `/patient/${patientId}?tab=medical`,
    group: 'patient-tab', requiresPatient: true, icon: 'patient' },
  { id: 'pt.dental', label: 'Dental History', keywords: ['dental', 'dental history', 'teeth'],
    route: ({ patientId }) => `/patient/${patientId}?tab=dental`,
    group: 'patient-tab', requiresPatient: true, icon: 'patient' },
  { id: 'pt.clinical', label: 'Findings & Procedures', keywords: ['findings and procedures', 'workflow', 'clinical', 'findings', 'notes', 'soap', 'clinical notes'],
    route: ({ patientId }) => `/patient/${patientId}?tab=procedures`,
    group: 'patient-tab', requiresPatient: true, icon: 'note' },
  { id: 'pt.assets', label: 'Project Files', keywords: ['project files', 'assets', 'files', 'photos', 'images', 'patient files'],
    route: ({ patientId }) => `/patient/${patientId}?tab=assets`,
    group: 'patient-tab', requiresPatient: true, icon: 'patient' },
  { id: 'pt.communication', label: 'Project Chat', keywords: ['project chat', 'chat', 'messages', 'communication', 'remarks'],
    route: ({ patientId }) => `/patient/${patientId}?tab=communication`,
    group: 'patient-tab', requiresPatient: true, icon: 'message' },
  { id: 'pt.tasks', label: 'Project Tasks', keywords: ['project tasks', 'tasks', 'todo', 'todos'],
    route: ({ patientId }) => `/patient/${patientId}?tab=tasks`,
    group: 'patient-tab', requiresPatient: true, icon: 'patient' },
  { id: 'pt.production', label: 'Project Lab Work', keywords: ['project lab work', 'production', 'jobs', 'lab work'],
    route: ({ patientId }) => `/patient/${patientId}?tab=production`,
    group: 'patient-tab', requiresPatient: true, icon: 'production' },
  { id: 'pt.timeline', label: 'Project Timeline', keywords: ['project timeline', 'timeline', 'history', 'audit'],
    route: ({ patientId }) => `/patient/${patientId}?tab=timeline`,
    group: 'patient-tab', requiresPatient: true, icon: 'patient' },
  { id: 'pt.billing', label: 'Project Billing', keywords: ['project billing', 'billing', 'invoices', 'payments'],
    route: ({ patientId }) => `/patient/${patientId}?tab=billing`,
    group: 'patient-tab', requiresPatient: true, icon: 'invoice' },
  { id: 'pt.appointments', label: 'Project Appointments', keywords: ['project appointments', 'appointments', 'visits', 'schedule'],
    route: ({ patientId }) => `/patient/${patientId}?tab=appointments`,
    group: 'patient-tab', requiresPatient: true, icon: 'calendar' },
  { id: 'pt.aligners', label: 'Aligner Tracking', keywords: ['aligner', 'aligners', 'aligner tracking', 'orthodontic', 'tracking'],
    route: ({ patientId }) => `/patient/${patientId}?tab=aligners`,
    group: 'patient-tab', requiresPatient: true, icon: 'aligner',
    suggests: ['a.start-aligners', 'a.aligner-progress'] },
  { id: 'pt.graph', label: 'Project Connections', keywords: ['project connections', 'graph', 'relationships'],
    route: ({ patientId }) => `/graph/${patientId}`,
    group: 'patient-tab', requiresPatient: true, icon: 'graph' },
  { id: 'pt.clinical-notes', label: 'Clinical Notes', keywords: ['notes', 'clinical notes', 'soap notes'],
    route: ({ patientId }) => `/clinical-notes/${patientId}`,
    group: 'patient-tab', requiresPatient: true, icon: 'note' },
  { id: 'pt.procedures', label: 'Procedures Done', keywords: ['procedures done', 'record procedure', 'procedure', 'procedures', 'execution'],
    route: ({ patientId }) => `/procedures/${patientId}`,
    group: 'patient-tab', requiresPatient: true, icon: 'note' },
];

/* ---------- Quick actions (intent-driven) ---------- */
const ACTIONS: NavEntry[] = [
  { id: 'a.add-patient', label: 'Add a new project', keywords: ['add project', 'new project', 'add patient', 'new patient', 'create patient', 'register patient'],
    route: '/case-submission', group: 'action', icon: 'action', hint: 'Opens the new case form' },
  { id: 'a.create-invoice', label: 'Create invoice', keywords: ['new invoice', 'create invoice', 'draft invoice', 'bill'],
    route: '/billing/new', group: 'action', icon: 'action' },
  { id: 'a.invoice-overdue', label: 'View overdue invoices', keywords: ['overdue', 'overdue invoice', 'unpaid', 'late'],
    route: '/billing?status=overdue', group: 'action', icon: 'invoice' },
  { id: 'a.invoice-draft', label: 'View draft invoices', keywords: ['draft', 'draft invoice', 'pending invoice'],
    route: '/billing?status=draft', group: 'action', icon: 'invoice' },
  { id: 'a.start-aligners', label: 'Start aligner treatment', keywords: ['start aligner', 'plan aligner', 'begin aligner'],
    route: '/command', group: 'action', requiresPatient: true, icon: 'aligner', hint: 'Opens in Search & Ask' },
  { id: 'a.aligner-progress', label: 'Check aligner progress', keywords: ['aligner progress', 'check aligner', 'aligner status'],
    route: ({ patientId }) => `/patient/${patientId}?tab=aligners`,
    group: 'action', requiresPatient: true, icon: 'aligner' },
  { id: 'a.log-finding', label: 'Log clinical finding', keywords: ['log finding', 'add finding', 'record finding', 'clinical observation'],
    route: ({ patientId }) => `/patient/${patientId}?tab=procedures`,
    group: 'action', requiresPatient: true, icon: 'note' },
  { id: 'a.book-appointment', label: 'Book appointment', keywords: ['book appointment', 'schedule appointment', 'new appointment'],
    route: '/appointments', group: 'action', icon: 'calendar' },
  { id: 'a.new-job', label: 'New production job', keywords: ['new job', 'new production', 'start job'],
    route: '/production/new', group: 'action', icon: 'production' },
  { id: 'a.job-overdue', label: 'Overdue production jobs', keywords: ['overdue jobs', 'overdue production', 'late jobs'],
    route: '/production?status=overdue', group: 'action', icon: 'production' },
  { id: 'a.messages-global', label: 'Global messages', keywords: ['global messages', 'all messages'],
    route: '/messages', group: 'action', icon: 'message' },
  { id: 'a.messages-patient', label: 'Messages for a project', keywords: ['project messages', 'patient messages', 'patient chat'],
    route: ({ patientId }) => `/patient/${patientId}?tab=communication`,
    group: 'action', requiresPatient: true, icon: 'message' },
  { id: 'a.generate-report', label: 'Make a project report', keywords: ['project report', 'generate report', 'patient report', 'case report', 'pdf report'],
    route: ({ patientId }) => `/patient/${patientId}?tab=workbench`,
    group: 'action', requiresPatient: true, icon: 'report' },
];

/* ---------- Report shortcuts ---------- */
const REPORTS: NavEntry[] = [
  { id: 'r.financial', label: 'Financial report', keywords: ['financial report', 'revenue report', 'income report', 'sales report'],
    route: '/analytics?tab=financial', group: 'report', icon: 'report' },
  { id: 'r.aligner-adherence', label: 'Aligner wear report', keywords: ['aligner wear', 'aligner adherence', 'aligner compliance', 'aligner report'],
    route: '/analytics?tab=aligners', group: 'report', icon: 'report' },
  { id: 'r.production-throughput', label: 'Lab work output report', keywords: ['lab output', 'throughput', 'production throughput', 'production report', 'jobs report'],
    route: '/analytics?tab=production', group: 'report', icon: 'report' },
  { id: 'r.clinical', label: 'Clinical activity report', keywords: ['clinical report', 'findings report', 'consent report'],
    route: '/analytics?tab=clinical', group: 'report', icon: 'report' },
  { id: 'r.operations', label: 'Operations report', keywords: ['operations report', 'appointments report', 'no-show'],
    route: '/analytics?tab=operations', group: 'report', icon: 'report' },
];

export const NAV_CATALOGUE: NavEntry[] = [...MODULES, ...PATIENT_TABS, ...ACTIONS, ...REPORTS];

const INDEX_BY_ID: Record<string, NavEntry> = Object.fromEntries(NAV_CATALOGUE.map((e) => [e.id, e]));
export function getEntry(id: string): NavEntry | undefined { return INDEX_BY_ID[id]; }

/** Resolve an entry's route given an optional patient context. */
export function resolveRoute(entry: NavEntry, ctx: { patientId?: string } = {}): string {
  return typeof entry.route === 'function' ? entry.route(ctx) : entry.route;
}

/* ---------- Fuzzy matcher (zero dep, <1ms) ---------- */
export interface CatalogueHit { entry: NavEntry; score: number }

/** Score `query` against an entry. Higher = better. 0 = no match. */
function scoreEntry(entry: NavEntry, q: string): number {
  if (!q) return 0;
  const lc = q.toLowerCase();
  const label = entry.label.toLowerCase();
  let score = 0;
  if (label === lc) score += 100;
  else if (label.startsWith(lc)) score += 60;
  else if (label.includes(lc)) score += 35;
  for (const kw of entry.keywords) {
    if (kw === lc) score += 80;
    else if (kw.startsWith(lc)) score += 40;
    else if (kw.includes(lc)) score += 20;
    else if (lc.includes(kw)) score += 15;
  }
  // Token overlap (rough word-by-word)
  const qTokens = lc.split(/\s+/).filter(Boolean);
  if (qTokens.length > 1) {
    let hits = 0;
    for (const t of qTokens) {
      if (label.includes(t) || entry.keywords.some((k) => k.includes(t))) hits++;
    }
    score += hits * 8;
  }
  return score;
}

export function matchCatalogue(query: string, limit = 6, groups?: NavGroup[]): CatalogueHit[] {
  const q = query.trim();
  if (q.length < 2) return [];
  const pool = groups ? NAV_CATALOGUE.filter((e) => groups.includes(e.group)) : NAV_CATALOGUE;
  const hits: CatalogueHit[] = [];
  for (const entry of pool) {
    const score = scoreEntry(entry, q);
    if (score > 0) hits.push({ entry, score });
  }
  hits.sort((a, b) => b.score - a.score);
  return hits.slice(0, limit);
}

/* ---------- Recents (sessionStorage, capped at 50) ---------- */
const RECENTS_KEY = 'hub.recents.v1';
export interface RecentPick {
  kind: 'catalogue' | 'record';
  id: string;
  label: string;
  route?: string;
  recordType?: string;
  patientId?: string;
  ts: number;
}
export function getRecents(): RecentPick[] {
  try {
    const raw = sessionStorage.getItem(RECENTS_KEY);
    return raw ? (JSON.parse(raw) as RecentPick[]) : [];
  } catch { return []; }
}
export function pushRecent(pick: Omit<RecentPick, 'ts'>): void {
  try {
    const list = getRecents().filter((r) => !(r.kind === pick.kind && r.id === pick.id));
    list.unshift({ ...pick, ts: Date.now() });
    sessionStorage.setItem(RECENTS_KEY, JSON.stringify(list.slice(0, 50)));
  } catch { /* ignore quota errors */ }
}
