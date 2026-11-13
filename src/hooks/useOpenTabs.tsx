/**
 * useOpenTabs — browser-tab style horizontal navigation store.
 *
 * Tracks open "tabs" (route snapshots) in sessionStorage so reload preserves them.
 * Each route the user visits is upserted as a tab. Re-navigating to the same
 * route activates the existing tab instead of duplicating.
 *
 * Per-tab scroll position is restored when re-activating a tab.
 *
 * Capped at MAX_TABS via LRU eviction.
 */
import { useEffect, useState, useCallback } from 'react';

export interface OpenTab {
  /** Stable id derived from route (so dedup works across reloads). */
  id: string;
  /** Full path including search/hash, e.g. "/patient/abc?tab=plans". */
  route: string;
  /** Human-friendly label shown in the tab strip. */
  title: string;
  /** Tab kind drives the icon + colour accent. */
  kind: 'patient' | 'plan' | 'invoice' | 'case' | 'job' | 'module' | 'page';
  /** Last vertical scroll position, restored on re-activation. */
  scrollY: number;
  /** Last touched (ms) — drives LRU eviction. */
  visitedAt: number;
}

const KEY = 'lov:open-tabs';
const MAX_TABS = 12;
const EVT = 'lov:open-tabs-updated';

/** Routes that should never become tabs (auth, public, kiosk). */
const EXCLUDED_PREFIXES = [
  '/auth', '/reset-password', '/unsubscribe', '/email-unsubscribe',
  '/admin-activate', '/aligner-confirm', '/install', '/p/', '/journey',
  '/report', '/phase', '/kiosk', '/consent-verify',
];

export function isTabbableRoute(pathname: string): boolean {
  if (!pathname || pathname === '/') return false;
  return !EXCLUDED_PREFIXES.some((p) => pathname.startsWith(p));
}

function read(): OpenTab[] {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch { return []; }
}

function write(tabs: OpenTab[]) {
  try { sessionStorage.setItem(KEY, JSON.stringify(tabs)); } catch { /* ignore */ }
  window.dispatchEvent(new CustomEvent(EVT));
}

/**
 * Resource-aware tab id. For known kinds (patient, plan, invoice, case, job)
 * we collapse query/sub-tab variants onto ONE tab per resource so opening
 * different sub-views of the same Project/patient updates the existing tab
 * instead of stacking duplicates.
 */
export function getRouteTabId(route: string): string {
  const [pathRaw, queryRaw = ''] = route.split('?');
  const path = (pathRaw || '').replace(/\/+$/, '') || '/';
  // Honour explicit "stay in this project tab" hint, e.g. ?from=patient:<id>
  // emitted when navigating to a sub-resource (plan, job, invoice) from a
  // patient workbench. Collapses the destination onto the existing patient
  // tab instead of spawning a new one.
  const fromMatch = /(?:^|&)from=([^&]+)/.exec(queryRaw);
  if (fromMatch) {
    const decoded = decodeURIComponent(fromMatch[1]);
    if (/^(patient|plan|invoice|case|job):[\w-]+$/.test(decoded)) return decoded;
  }
  const idMatch = (prefix: string) => {
    if (!path.startsWith(prefix + '/')) return null;
    const rest = path.slice(prefix.length + 1).split('/')[0];
    return rest || null;
  };
  const patientId = idMatch('/patient');
  if (patientId) return `patient:${patientId}`;
  const planId = idMatch('/plan');
  if (planId) return `plan:${planId}`;
  const caseId = idMatch('/case-submission');
  if (caseId) return `case:${caseId}`;
  const woId = idMatch('/work-order');
  if (woId) return `job:${woId}`;
  const prodId = idMatch('/production');
  if (prodId && prodId !== 'new' && prodId !== 'pipeline' && prodId !== 'job') return `job:${prodId}`;
  const prodJobId = idMatch('/production/job');
  if (prodJobId) return `job:${prodJobId}`;
  // billing/:invoiceId — but skip subroutes like expenses/receipts/new
  if (path.startsWith('/billing/')) {
    const seg = path.slice('/billing/'.length).split('/')[0];
    if (seg && !['expenses','receipts','new'].includes(seg)) return `invoice:${seg}`;
  }
  return route.replace(/\/+$/, '') || '/';
}

/** Heuristics — derive tab kind + nice title from a route + optional override. */
export function deriveTabMeta(route: string, overrideTitle?: string): { kind: OpenTab['kind']; title: string } {
  const path = route.split('?')[0];
  if (path.startsWith('/patient/')) return { kind: 'patient', title: overrideTitle || 'Project' };
  if (path.startsWith('/plan/')) return { kind: 'plan', title: overrideTitle || 'Plan' };
  if (path.startsWith('/billing/') && !['/billing/expenses', '/billing/receipts', '/billing/new'].includes(path)) {
    return { kind: 'invoice', title: overrideTitle || 'Invoice' };
  }
  if (path.startsWith('/case-submission')) return { kind: 'case', title: overrideTitle || 'Case' };
  if (path.startsWith('/case/')) return { kind: 'case', title: overrideTitle || 'Case' };
  if (path.startsWith('/work-order/')) return { kind: 'job', title: overrideTitle || 'Work Order' };
  if (path.startsWith('/production/new')) return { kind: 'job', title: overrideTitle || 'New Job' };

  // Module pages
  const moduleTitles: Record<string, string> = {
    '/dashboard': 'Dashboard', '/kanban': 'Status Board', '/billing': 'Billing',
    '/billing/expenses': 'Expenses', '/billing/receipts': 'Receipts', '/billing/new': 'New Invoice',
    '/messages': 'Messages', '/assets': 'Files', '/crm': 'Contacts',
    '/production': 'Production', '/production?view=kanban': 'Production Board',
    '/dispatch': 'Dispatch', '/inventory': 'Inventory',
    '/appointments': 'Appointments', '/clinical-notes': 'Clinical Notes',
    '/consent-forms': 'Consents', '/notifications': 'Notifications',
    '/settings': 'Settings', '/team': 'Team', '/profile': 'Profile',
    '/preset-forms': 'Forms & Lists', '/notification-settings': 'Email & Alert Templates',
    '/audit-logs': 'Activity History', '/archives': 'Archived Items',
    '/analytics': 'Business Overview', '/financial': 'Finance', '/inbox': 'My To-Do',
    '/inbox/all': "Everyone's To-Do", '/inbox/next': 'To do', '/search': 'Search',
    '/command': 'Search & Ask', '/graph': 'Connections Map', '/tools': 'Tools',
    '/admin/health': 'Health', '/admin/exports': 'Exports',
    '/admin/automation': 'Automation', '/admin/permissions': 'Permissions',
    '/admin/visual-guides': 'Visual Guides',
  };
  return { kind: 'module', title: overrideTitle || moduleTitles[path] || path.replace(/^\//, '') || 'Page' };
}

export function upsertTab(route: string, overrideTitle?: string) {
  if (!isTabbableRoute(route)) return;
  const id = getRouteTabId(route);
  const tabs = read();
  const existing = tabs.find((t) => t.id === id);
  const meta = deriveTabMeta(route, overrideTitle);
  if (existing) {
    existing.visitedAt = Date.now();
    // Refresh the stored route so re-clicking the tab returns to the latest sub-view (?tab=…).
    existing.route = route;
    if (overrideTitle) existing.title = overrideTitle;
    else if (meta.title && existing.kind === 'module') existing.title = meta.title;
    write(tabs);
    return;
  }
  const newTab: OpenTab = {
    id, route, title: meta.title, kind: meta.kind,
    scrollY: 0, visitedAt: Date.now(),
  };
  let next = [...tabs, newTab];
  // Evict oldest if over cap (LRU)
  if (next.length > MAX_TABS) {
    next = next.sort((a, b) => b.visitedAt - a.visitedAt).slice(0, MAX_TABS);
  }
  write(next);
}

export function closeTab(id: string) {
  write(read().filter((t) => t.id !== id));
}

export function closeOtherTabs(keepId: string) {
  write(read().filter((t) => t.id === keepId));
}

export function closeAllTabs() {
  write([]);
}

export function setTabTitle(route: string, title: string) {
  const id = getRouteTabId(route);
  const tabs = read();
  const t = tabs.find((x) => x.id === id);
  if (t && t.title !== title) {
    t.title = title;
    write(tabs);
  }
}

export function setTabScroll(route: string, scrollY: number) {
  const id = getRouteTabId(route);
  const tabs = read();
  const t = tabs.find((x) => x.id === id);
  if (t) {
    t.scrollY = scrollY;
    // Don't broadcast — scroll updates shouldn't re-render tab bar
    try { sessionStorage.setItem(KEY, JSON.stringify(tabs)); } catch { /* ignore */ }
  }
}

export function getTabScroll(route: string): number {
  const id = getRouteTabId(route);
  return read().find((t) => t.id === id)?.scrollY ?? 0;
}

export function useOpenTabs() {
  const [tabs, setTabs] = useState<OpenTab[]>(() => read());

  useEffect(() => {
    const refresh = () => setTabs(read());
    window.addEventListener(EVT, refresh);
    window.addEventListener('storage', refresh);
    return () => {
      window.removeEventListener(EVT, refresh);
      window.removeEventListener('storage', refresh);
    };
  }, []);

  const close = useCallback((id: string) => closeTab(id), []);
  const closeOthers = useCallback((id: string) => closeOtherTabs(id), []);
  const closeAll = useCallback(() => closeAllTabs(), []);

  return { tabs, close, closeOthers, closeAll };
}
