/**
 * Offline read cache (Tier C, step 2).
 *
 * Stores a small number of allow-listed, per-user read snapshots in IndexedDB so
 * "my work" screens still render something when the network is gone. Everything
 * here is read-only replay: no writes, no queue, no merge. The UI must always
 * stamp a cached render with `asOf` so the reader knows the age of what they see.
 *
 * TEARDOWN (the part that matters for PHI):
 *  - Sign-out wipes the whole database, synchronously on the sign-out path.
 *  - A different user signing in on the same device wipes it (owner mismatch).
 *  - Every snapshot carries the writer's ACCESS FINGERPRINT (role + assignment
 *    ids + circle memberships). On boot, and on any realtime role/assignment/
 *    circle event, the fingerprint is recomputed from the server; a mismatch
 *    wipes the database before anything is rendered from it.
 *  - Offline, the fingerprint cannot be recomputed, so a revoked clinician who
 *    never reconnects still sees the last snapshot until the device comes back
 *    online. This is stated plainly in docs/local-first.md; it is the residual
 *    risk of any device-side cache and is why the allow-list is narrow.
 */
import {
  OFFLINE_CACHE_DB, OFFLINE_CACHE_STORE, OFFLINE_CACHE_VERSION,
  OFFLINE_CACHE_KINDS, type OfflineCacheKind,
} from '@/lib/offline-cache-registry';
import { supabase } from '@/integrations/supabase/client';

export interface Snapshot<T = unknown> {
  key: string;
  kind: OfflineCacheKind;
  param: string;
  userId: string;
  fingerprint: string;
  savedAt: string;
  payload: T;
}

const FP_STORAGE_KEY = 'inkd.offline.fingerprint';

/** Maximum age of any offline snapshot: bounds exposure if a revoked user never reconnects. */
export const OFFLINE_SNAPSHOT_TTL_MS = 12 * 60 * 60 * 1000;

export function isExpired(savedAt: string, now: number = Date.now()): boolean {
  const t = Date.parse(savedAt);
  return !Number.isFinite(t) || now - t >= OFFLINE_SNAPSHOT_TTL_MS || t - now > 5 * 60 * 1000;
}

/** Remove every expired snapshot. Safe offline; run at boot and on reconnect. */
export async function sweepExpiredSnapshots(now: number = Date.now()): Promise<number> {
  if (!available()) return 0;
  const rows = await allSnapshots();
  const doomed = rows.filter(r => isExpired(r.savedAt, now));
  for (const d of doomed) await evictSnapshot(d.kind, d.param, d.userId);
  return doomed.length;
}

function available(): boolean {
  return typeof indexedDB !== 'undefined';
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(OFFLINE_CACHE_DB, OFFLINE_CACHE_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(OFFLINE_CACHE_STORE)) {
        db.createObjectStore(OFFLINE_CACHE_STORE, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function tx<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDb().then(db => new Promise<T>((resolve, reject) => {
    const t = db.transaction(OFFLINE_CACHE_STORE, mode);
    const req = fn(t.objectStore(OFFLINE_CACHE_STORE));
    req.onsuccess = () => resolve(req.result as T);
    req.onerror = () => reject(req.error);
    t.oncomplete = () => db.close();
  }));
}

function cacheKey(userId: string, kind: OfflineCacheKind, param: string) {
  return `${userId}|${kind}|${param}`;
}

/* ------------------------------------------------------------------ *
 * Access fingerprint
 * ------------------------------------------------------------------ */

/**
 * Recompute the caller's access fingerprint from the server. Returns null when
 * it cannot be computed (offline, or the session is gone) — callers must treat
 * null as "unknown", never as "changed".
 */
export async function computeAccessFingerprint(userId: string): Promise<string | null> {
  try {
    const [roles, assignments, circles] = await Promise.all([
      supabase.from('user_roles').select('role').eq('user_id', userId).limit(50),
      supabase.from('user_assignments').select('id, assignment_type, assignment_value, expires_at').eq('user_id', userId).limit(500),
      // circle_members is polymorphic: member_type/member_id, not user_id.
      supabase.from('circle_members').select('circle_id, member_type, member_id')
        .eq('member_type', 'user').eq('member_id', userId).limit(500),
    ]);
    if (roles.error || assignments.error || circles.error) return null;
    const parts = [
      (roles.data ?? []).map(r => r.role).sort().join(','),
      (assignments.data ?? []).map(a => `${a.assignment_type}:${a.assignment_value ?? ''}:${a.expires_at ?? ''}`).sort().join(','),
      (circles.data ?? []).map(c => `${c.circle_id}:${c.member_type}`).sort().join(','),
    ];
    return await sha256(parts.join('|'));
  } catch {
    return null;
  }
}

async function sha256(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('');
}

/** The fingerprint the cache was last known to be valid for. */
export function knownFingerprint(): string | null {
  try { return localStorage.getItem(FP_STORAGE_KEY); } catch { return null; }
}

function rememberFingerprint(fp: string) {
  try { localStorage.setItem(FP_STORAGE_KEY, fp); } catch { /* private mode */ }
}

/**
 * Compare the stored fingerprint with the server's. Wipes the cache on any
 * change. Called at boot and whenever a role/assignment/circle event arrives.
 * Returns 'unchanged' | 'wiped' | 'unknown'.
 */
export async function revalidateAccessFingerprint(userId: string): Promise<'unchanged' | 'wiped' | 'unknown'> {
  const fresh = await computeAccessFingerprint(userId);
  if (!fresh) return 'unknown';
  const known = knownFingerprint();
  if (known && known !== fresh) {
    await clearOfflineCache();
    rememberFingerprint(fresh);
    return 'wiped';
  }
  rememberFingerprint(fresh);
  return 'unchanged';
}

/* ------------------------------------------------------------------ *
 * Read / write / evict
 * ------------------------------------------------------------------ */

export async function saveSnapshot<T>(
  kind: OfflineCacheKind, param: string, userId: string, payload: T,
): Promise<void> {
  if (!available() || !userId) return;
  const spec = OFFLINE_CACHE_KINDS[kind];
  if (!spec) return;
  let serialized: string;
  try { serialized = JSON.stringify(payload); } catch { return; }
  if (!serialized || serialized.length > spec.maxBytes) return;

  const fingerprint = knownFingerprint();
  if (!fingerprint) return; // never persist before access is established

  const entry: Snapshot<T> = {
    key: cacheKey(userId, kind, param),
    kind, param, userId, fingerprint,
    savedAt: new Date().toISOString(),
    payload,
  };
  try {
    await tx('readwrite', s => s.put(entry) as IDBRequest<IDBValidKey>);
    await enforceCap(kind, userId, spec.maxEntries);
  } catch { /* quota or private mode — caching is best-effort */ }
}

export async function readSnapshot<T>(
  kind: OfflineCacheKind, param: string, userId: string,
): Promise<Snapshot<T> | null> {
  if (!available() || !userId) return null;
  try {
    const row = await tx<Snapshot<T> | undefined>('readonly', s => s.get(cacheKey(userId, kind, param)) as IDBRequest<Snapshot<T> | undefined>);
    if (!row) return null;
    if (row.userId !== userId) { await evictSnapshot(kind, param, userId); return null; }
    // Snapshots older than the TTL are never replayed, even fully offline.
    if (isExpired(row.savedAt)) { await evictSnapshot(kind, param, userId); return null; }
    const fp = knownFingerprint();
    // A snapshot written under a different access shape is never replayed.
    if (fp && row.fingerprint !== fp) { await evictSnapshot(kind, param, userId); return null; }
    return row;
  } catch { return null; }
}

export async function evictSnapshot(kind: OfflineCacheKind, param: string, userId: string): Promise<void> {
  if (!available() || !userId) return;
  try { await tx('readwrite', s => s.delete(cacheKey(userId, kind, param)) as unknown as IDBRequest<undefined>); } catch { /* noop */ }
}

async function allSnapshots(): Promise<Snapshot[]> {
  try { return (await tx<Snapshot[]>('readonly', s => s.getAll() as IDBRequest<Snapshot[]>)) ?? []; } catch { return []; }
}

async function enforceCap(kind: OfflineCacheKind, userId: string, maxEntries: number) {
  const rows = (await allSnapshots()).filter(r => r.kind === kind && r.userId === userId);
  if (rows.length <= maxEntries) return;
  rows.sort((a, b) => a.savedAt.localeCompare(b.savedAt));
  const doomed = rows.slice(0, rows.length - maxEntries);
  for (const d of doomed) await evictSnapshot(d.kind, d.param, d.userId);
}

/** Wipe everything. Used on sign-out, owner change, and access change. */
export async function clearOfflineCache(): Promise<void> {
  if (!available()) return;
  try { await tx('readwrite', s => s.clear() as unknown as IDBRequest<undefined>); } catch { /* noop */ }
}

/** Wipe everything AND forget the fingerprint (full sign-out teardown). */
export async function teardownOfflineCache(): Promise<void> {
  await clearOfflineCache();
  try { localStorage.removeItem(FP_STORAGE_KEY); } catch { /* noop */ }
}

/** Drop any snapshot not owned by `userId` (a different login on this device). */
export async function enforceCacheOwner(userId: string): Promise<void> {
  const rows = await allSnapshots();
  const foreign = rows.filter(r => r.userId !== userId);
  if (foreign.length === 0) return;
  await clearOfflineCache();
  try { localStorage.removeItem(FP_STORAGE_KEY); } catch { /* noop */ }
}

/** Inspection helper used by the verification script and Admin diagnostics. */
export async function inspectOfflineCache(): Promise<Array<Omit<Snapshot, 'payload'> & { bytes: number }>> {
  const rows = await allSnapshots();
  return rows.map(({ payload, ...rest }) => ({
    ...rest,
    bytes: (() => { try { return JSON.stringify(payload).length; } catch { return 0; } })(),
  }));
}
