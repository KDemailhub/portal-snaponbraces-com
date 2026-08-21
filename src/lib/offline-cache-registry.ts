/**
 * Offline read-cache registry — THE ALLOW-LIST.
 *
 * A surface is offline-readable ONLY if it is listed here. Anything not listed
 * is offline-invisible by default, which is the fail-safe direction: a new
 * query someone adds tomorrow does not silently land in IndexedDB on a shared
 * machine. Guard #7 (scripts/lint-offline-cache.mjs) enforces that every
 * `saveSnapshot`/`readSnapshot` call site uses a kind declared in this file.
 *
 * RULES for adding a kind:
 *  - "My work" reads only. Never money documents (invoices, receipts, credit
 *    notes, estimates, ledgers), never audit logs, never staff directories,
 *    never anything cross-tenant.
 *  - Bounded. Every kind declares maxEntries; project details are LRU-capped.
 *  - Server-derived only. Never cache anything the server did not just return
 *    for THIS user under THIS user's RLS.
 */

export const OFFLINE_CACHE_DB = 'inkd-offline-reads';
export const OFFLINE_CACHE_STORE = 'snapshots';
export const OFFLINE_CACHE_VERSION = 1;

export type OfflineCacheKind =
  | 'inbox'
  | 'projects-list'
  | 'project-detail'
  | 'appointments-week';

interface KindSpec {
  /** Human label used in the "as of" strip. */
  label: string;
  /** Hard cap on retained entries of this kind, per user. Oldest evicted first. */
  maxEntries: number;
  /** Refuse to persist a payload larger than this (serialized JSON bytes). */
  maxBytes: number;
}

export const OFFLINE_CACHE_KINDS: Record<OfflineCacheKind, KindSpec> = {
  'inbox': { label: 'Inbox', maxEntries: 1, maxBytes: 512_000 },
  'projects-list': { label: 'Projects', maxEntries: 1, maxBytes: 2_000_000 },
  'project-detail': { label: 'Project', maxEntries: 10, maxBytes: 1_000_000 },
  'appointments-week': { label: 'Appointments', maxEntries: 3, maxBytes: 1_000_000 },
};

export const OFFLINE_CACHE_KIND_LIST = Object.keys(OFFLINE_CACHE_KINDS) as OfflineCacheKind[];

export function isOfflineCacheKind(v: string): v is OfflineCacheKind {
  return Object.prototype.hasOwnProperty.call(OFFLINE_CACHE_KINDS, v);
}
