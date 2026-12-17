import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('@/integrations/supabase/client.server', () => ({
  supabaseAdmin: { rpc: mocks.rpc },
}));

import { handleBackupManifest, handleRestoreTxn } from './backup-restore.server';

const context = { userId: 'caller', claims: {} };
const input = { payload: { patients: [] }, mode: 'merge' as const, dryRun: true, schemaVersion: 'test-version' };
const handlers = [
  ['backup manifest', 'backup_manifest', () => handleBackupManifest(null, context)],
  ['transactional restore', 'restore_transactional', () => handleRestoreTxn(input, context)],
] as const;

beforeEach(() => vi.resetAllMocks());

describe.each(handlers)('%s server boundary', (_label, rpcName, call) => {
  it('denies a non-administrator before the privileged operation', async () => {
    mocks.rpc.mockResolvedValueOnce({ data: false, error: null });
    await expect(call()).rejects.toThrow('admin only');
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
    expect(mocks.rpc).toHaveBeenCalledWith('has_role', { _user_id: 'caller', _role: 'admin' });
  });

  it('fails closed when administrator verification is unavailable', async () => {
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { message: 'lookup failed' } });
    await expect(call()).rejects.toThrow('admin only');
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
  });

  it('retains the verified administrator server operation', async () => {
    const result = { ok: true };
    mocks.rpc.mockResolvedValueOnce({ data: true, error: null }).mockResolvedValueOnce({ data: result, error: null });
    await expect(call()).resolves.toEqual(result);
    expect(mocks.rpc).toHaveBeenNthCalledWith(2, rpcName, rpcName === 'backup_manifest' ? { _tables: null } : {
      _payload: input.payload, _mode: 'merge', _dry_run: true, _manifest_schema_version: 'test-version',
    });
  });

  it('reports operation failures instead of claiming success', async () => {
    mocks.rpc.mockResolvedValueOnce({ data: true, error: null }).mockResolvedValueOnce({ data: null, error: { message: 'operation failed' } });
    await expect(call()).rejects.toThrow('operation failed');
  });
});