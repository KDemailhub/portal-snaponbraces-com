import { beforeEach, describe, expect, it, vi } from 'vitest';
const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { rpc } }));
import { updateMessageInbox } from './message-inbox';

beforeEach(() => { rpc.mockReset(); rpc.mockResolvedValue({ data: 1, error: null }); });
describe('organisation inbox operations', () => {
  it('requires an explicit organisation rather than a global cleanup', async () => {
    await expect(updateMessageInbox('', ['message-1'], 'archive')).rejects.toThrow();
    expect(rpc).not.toHaveBeenCalled();
  });
  it('archives only the explicitly selected messages in the named organisation', async () => {
    await updateMessageInbox('org-1', ['message-1'], 'archive');
    expect(rpc).toHaveBeenCalledWith('manage_message_inbox', { _org: 'org-1', _ids: ['message-1'], _action: 'archive', _tag: '' });
  });
  it('restores via the overlay instead of deleting communications', async () => {
    await updateMessageInbox('org-1', ['message-1'], 'restore');
    expect(rpc).toHaveBeenCalledWith('manage_message_inbox', { _org: 'org-1', _ids: ['message-1'], _action: 'restore', _tag: '' });
  });
  it('reports a server permission refusal rather than claiming success', async () => {
    rpc.mockResolvedValue({ data: null, error: new Error('Inbox management is not permitted') });
    await expect(updateMessageInbox('org-1', ['message-1'], 'archive')).rejects.toThrow('Inbox management is not permitted');
  });
});