/**
 * Single source of truth for "what comms have I already seen".
 * Backed by localStorage so it survives reloads, scoped to user id.
 *
 * A "key" identifies a conversation:
 *   • direct messages → `direct:<related_id>`
 *   • project-level   → `project:<case_id>`
 *   • plan / phase    → `<related_type>:<related_id>` (still under project umbrella)
 *
 * The value is the ISO timestamp of the last read. Anything newer = unread.
 */

type ReadMap = Record<string, string>; // key -> ISO timestamp

const storeKey = (userId: string) => `comm_read_${userId}`;

function load(userId: string): ReadMap {
  try {
    const raw = localStorage.getItem(storeKey(userId));
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function save(userId: string, map: ReadMap) {
  try {
    localStorage.setItem(storeKey(userId), JSON.stringify(map));
    // Same-tab listeners
    window.dispatchEvent(new CustomEvent('comm-read-state-change'));
  } catch {/* ignore */}
}

export function commKey(opts: {
  isDirect?: boolean;
  caseId?: string | null;
  relatedType?: string | null;
  relatedId?: string | null;
}): string {
  if (opts.isDirect && opts.relatedId) return `direct:${opts.relatedId}`;
  if (opts.relatedType && opts.relatedId && opts.relatedType !== 'case') {
    return `${opts.relatedType}:${opts.relatedId}`;
  }
  if (opts.caseId) return `project:${opts.caseId}`;
  return `unknown:${opts.relatedId || ''}`;
}

export function getReadAt(userId: string, key: string): string | null {
  return load(userId)[key] || null;
}

export function markRead(userId: string, key: string, at: Date = new Date()) {
  const map = load(userId);
  map[key] = at.toISOString();
  save(userId, map);
}

export function markManyRead(userId: string, keys: string[], at: Date = new Date()) {
  const map = load(userId);
  const iso = at.toISOString();
  keys.forEach(k => { map[k] = iso; });
  save(userId, map);
}

export function getAllReadMap(userId: string): ReadMap {
  return load(userId);
}

export function subscribeReadChanges(cb: () => void): () => void {
  const handler = () => cb();
  window.addEventListener('comm-read-state-change', handler);
  window.addEventListener('storage', handler);
  return () => {
    window.removeEventListener('comm-read-state-change', handler);
    window.removeEventListener('storage', handler);
  };
}
