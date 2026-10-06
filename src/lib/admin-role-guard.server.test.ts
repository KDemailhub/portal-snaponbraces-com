import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  roles: [] as string[],
  queryError: false,
  createUser: vi.fn(),
  from: vi.fn(),
}));

vi.mock('@/integrations/supabase/client.server', () => ({
  supabaseAdmin: { from: mocks.from, auth: { admin: { createUser: mocks.createUser } } },
}));
vi.mock('@/lib/send-transactional-email.server', () => ({ handleSendTransactionalEmail: vi.fn() }));
vi.mock('@/lib/rate-limit.server', () => ({ checkRateLimit: vi.fn(async () => ({ ok: true })), RateLimitError: Error }));

import { handleCreateUser } from './create-user.server';
import { handleAssetDedupBackfill } from './asset-dedup-backfill.server';
import { handleCleanupLegacyDummyUsers } from './cleanup-legacy-dummy-users.server';
import { handleSeedClinicalCatalog } from './seed-clinical-catalog.server';

const handlers = [
  ['create user', () => handleCreateUser({ email: 'test@example.com', password: 'temporary-test', role: 'user' }, { userId: 'caller' })],
  ['asset deduplication', () => handleAssetDedupBackfill({ dry_run: true }, { userId: 'caller' })],
  ['legacy cleanup', () => handleCleanupLegacyDummyUsers({ dry_run: true }, { userId: 'caller' })],
  ['clinical catalogue', () => handleSeedClinicalCatalog({ userId: 'caller' })],
] as const;

beforeEach(() => {
  vi.clearAllMocks();
  mocks.roles = [];
  mocks.queryError = false;
  mocks.createUser.mockRejectedValue(new Error('AUTHORIZED_BOUNDARY'));
  mocks.from.mockImplementation((table: string) => {
    if (table !== 'user_roles') throw new Error('AUTHORIZED_BOUNDARY');
    let selectedRoles = [...mocks.roles];
    const query = {
      select: () => query,
      eq: (column: string, value: string) => {
        if (column === 'role') selectedRoles = selectedRoles.filter((role) => role === value);
        return query;
      },
      limit: () => query,
      single: async () => selectedRoles.length === 1 && !mocks.queryError
        ? { data: { role: selectedRoles[0] }, error: null }
        : { data: null, error: { message: 'role lookup failed' } },
      maybeSingle: async () => selectedRoles.length <= 1 && !mocks.queryError
        ? { data: selectedRoles.length ? { role: selectedRoles[0] } : null, error: null }
        : { data: null, error: { message: 'role lookup failed' } },
    };
    return query;
  });
});

describe.each(handlers)('%s administrator authorization', (_name, call) => {
  it('allows an admin who also holds another role', async () => {
    mocks.roles = ['accounts', 'admin'];
    await expect(call()).rejects.toThrow('AUTHORIZED_BOUNDARY');
  });
  it('allows a single-role admin', async () => {
    mocks.roles = ['admin'];
    await expect(call()).rejects.toThrow('AUTHORIZED_BOUNDARY');
  });
  it('refuses a multi-role non-admin before privileged work', async () => {
    mocks.roles = ['accounts', 'clinic'];
    await expect(call()).rejects.not.toThrow('AUTHORIZED_BOUNDARY');
    expect(mocks.createUser).not.toHaveBeenCalled();
  });
  it('fails closed when the role lookup fails', async () => {
    mocks.roles = ['admin'];
    mocks.queryError = true;
    await expect(call()).rejects.not.toThrow('AUTHORIZED_BOUNDARY');
    expect(mocks.createUser).not.toHaveBeenCalled();
  });
});