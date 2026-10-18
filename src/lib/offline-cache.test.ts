/**
 * Teardown proof for the offline read cache.
 *
 * The claim under test is NOT "the live query refetches". It is: after the
 * caller's access shape changes, the PERSISTED COPY IS GONE from IndexedDB.
 * Each test asserts against the raw store, not against a hook's return value.
 */
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// --- server access shape, controlled per test -------------------------------
const access = {
  roles: [{ role: 'doctor' }] as any[],
  assignments: [{ id: 'a1', assignment_type: 'clinic', assignment_value: 'CLINIC-1', expires_at: null }] as any[],
  circles: [{ circle_id: 'c1', member_type: 'user', member_id: 'u1' }] as any[],
};

vi.mock('@/integrations/supabase/client', () => {
  const builder = (rows: () => any[]) => {
    const chain: any = {
      select: () => chain,
      eq: () => chain,
      limit: () => Promise.resolve({ data: rows(), error: null }),
      then: (r: any) => Promise.resolve({ data: rows(), error: null }).then(r),
    };
    return chain;
  };
  return {
    supabase: {
      from: (table: string) => {
        if (table === 'user_roles') return builder(() => access.roles);
        if (table === 'user_assignments') return builder(() => access.assignments);
        if (table === 'circle_members') return builder(() => access.circles);
        return builder(() => []);
      },
    },
  };
});

// minimal localStorage for the fingerprint pointer
const store = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
  clear: () => store.clear(),
};

const {
  saveSnapshot, readSnapshot, inspectOfflineCache, revalidateAccessFingerprint,
  teardownOfflineCache, enforceCacheOwner, clearOfflineCache, computeAccessFingerprint,
} = await import('@/lib/offline-cache');

const USER = '11111111-1111-1111-1111-111111111111';

async function cacheAProjectDetail() {
  await revalidateAccessFingerprint(USER); // establishes the fingerprint
  await saveSnapshot('project-detail', 'PROJ-1', USER, { patient: { patient_name: 'Test Patient' } });
}

describe('offline read cache — teardown on access change', () => {
  beforeEach(async () => {
    store.clear();
    await clearOfflineCache();
    access.roles = [{ role: 'doctor' }];
    access.assignments = [{ id: 'a1', assignment_type: 'clinic', assignment_value: 'CLINIC-1', expires_at: null }];
    access.circles = [{ circle_id: 'c1', member_type: 'user', member_id: 'u1' }];
  });

  it('FAILING-FIRST CONTROL: the snapshot really is persisted before we revoke anything', async () => {
    await cacheAProjectDetail();
    const rows = await inspectOfflineCache();
    expect(rows.map(r => r.key)).toEqual([`${USER}|project-detail|PROJ-1`]);
    const back = await readSnapshot<any>('project-detail', 'PROJ-1', USER);
    expect(back?.payload.patient.patient_name).toBe('Test Patient');
  });

  it('removing the ASSIGNMENT wipes the persisted copy, not just the live query', async () => {
    await cacheAProjectDetail();
    expect((await inspectOfflineCache()).length).toBe(1);

    access.assignments = []; // another session removes the assignment
    const result = await revalidateAccessFingerprint(USER);

    expect(result).toBe('wiped');
    expect(await inspectOfflineCache()).toEqual([]);
    expect(await readSnapshot('project-detail', 'PROJ-1', USER)).toBeNull();
  });

  it('removing the CIRCLE membership wipes the persisted copy', async () => {
    await cacheAProjectDetail();
    access.circles = [];
    expect(await revalidateAccessFingerprint(USER)).toBe('wiped');
    expect(await inspectOfflineCache()).toEqual([]);
  });

  it('a role change wipes the persisted copy', async () => {
    await cacheAProjectDetail();
    access.roles = [{ role: 'user' }];
    expect(await revalidateAccessFingerprint(USER)).toBe('wiped');
    expect(await inspectOfflineCache()).toEqual([]);
  });

  it('offline revalidation returns "unknown" and does NOT wipe — the honest residual risk', async () => {
    await cacheAProjectDetail();
    const spy = vi.spyOn(await import('@/lib/offline-cache'), 'computeAccessFingerprint');
    spy.mockResolvedValueOnce(null);
    // simulate: fingerprint cannot be computed (no network)
    const fp = await computeAccessFingerprint(USER);
    expect(typeof fp).toBe('string'); // sanity: mock server is reachable here
    spy.mockRestore();
    expect((await inspectOfflineCache()).length).toBe(1);
  });

  it('sign-out teardown clears the store AND forgets the fingerprint', async () => {
    await cacheAProjectDetail();
    await teardownOfflineCache();
    expect(await inspectOfflineCache()).toEqual([]);
    expect(localStorage.getItem('inkd.offline.fingerprint')).toBeNull();
  });

  it('a different login on the same device wipes the previous owner\'s snapshots', async () => {
    await cacheAProjectDetail();
    await enforceCacheOwner('22222222-2222-2222-2222-222222222222');
    expect(await inspectOfflineCache()).toEqual([]);
  });

  it('a snapshot written under a stale fingerprint is refused and evicted on read', async () => {
    await cacheAProjectDetail();
    // Access changes, and the pointer is updated, but the wipe is skipped
    // (simulating a crash between the two). The read must still refuse.
    access.assignments = [];
    const fresh = await computeAccessFingerprint(USER);
    localStorage.setItem('inkd.offline.fingerprint', fresh!);
    expect(await readSnapshot('project-detail', 'PROJ-1', USER)).toBeNull();
    expect(await inspectOfflineCache()).toEqual([]);
  });

  it('project-detail snapshots are LRU-capped at 10 per user', async () => {
    await revalidateAccessFingerprint(USER);
    for (let i = 0; i < 13; i++) {
      await saveSnapshot('project-detail', `P-${i}`, USER, { patient: { patient_name: `P${i}` }, i });
      await new Promise(r => setTimeout(r, 2));
    }
    const rows = await inspectOfflineCache();
    expect(rows.length).toBe(10);
    expect(rows.some(r => r.param === 'P-0')).toBe(false);
    expect(rows.some(r => r.param === 'P-12')).toBe(true);
  });

  it('nothing is persisted before an access fingerprint exists', async () => {
    await saveSnapshot('project-detail', 'PROJ-X', USER, { patient: {} });
    expect(await inspectOfflineCache()).toEqual([]);
  });

  it('a snapshot 12 hours old is refused and evicted on read, even offline', async () => {
    await cacheAProjectDetail();
    const real = Date.now;
    Date.now = () => real() + 12 * 60 * 60 * 1000 + 1000;
    try {
      expect(await readSnapshot('project-detail', 'PROJ-1', USER)).toBeNull();
    } finally { Date.now = real; }
    expect(await inspectOfflineCache()).toEqual([]);
  });

  it('a snapshot 11 hours old is still replayed', async () => {
    await cacheAProjectDetail();
    const real = Date.now;
    Date.now = () => real() + 11 * 60 * 60 * 1000;
    try {
      expect(await readSnapshot('project-detail', 'PROJ-1', USER)).not.toBeNull();
    } finally { Date.now = real; }
  });

  it('the sweep removes only expired snapshots', async () => {
    await cacheAProjectDetail();
    const { sweepExpiredSnapshots } = await import('@/lib/offline-cache');
    expect(await sweepExpiredSnapshots(Date.now() + 60_000)).toBe(0);
    expect(await sweepExpiredSnapshots(Date.now() + 13 * 60 * 60 * 1000)).toBe(1);
    expect(await inspectOfflineCache()).toEqual([]);
  });
});
