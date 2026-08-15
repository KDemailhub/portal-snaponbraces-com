/**
 * View-as (impersonation) session — the module-level mirror of the React context.
 *
 * Why a module store as well as context: audit writing happens in plain
 * functions (`logAction`, services) that are not React components. Those must
 * still record BOTH identities, so they read the active session from here.
 *
 * Nothing is persisted. No localStorage, no sessionStorage, no cookie — a
 * reload or a new tab is a normal admin session again, so a view-as session can
 * never leak past the tab that opened it.
 */
export type ViewAsSession = {
  sessionId: string;
  adminUserId: string;
  targetUserId: string;
  targetName: string;
  targetRole: string;
  writesEnabled: boolean;
};

let current: ViewAsSession | null = null;

export function setViewAsSession(s: ViewAsSession | null) { current = s; }
export function getViewAsSession(): ViewAsSession | null { return current; }
export function isViewingAs(): boolean { return current !== null; }
/** True when a write must be refused because the session is read-only. */
export function viewAsBlocksWrites(): boolean { return current !== null && !current.writesEnabled; }
