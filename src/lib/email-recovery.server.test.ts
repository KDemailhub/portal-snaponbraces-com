import { describe, it, expect, vi, beforeEach } from 'vitest';
const state = vi.hoisted(() => ({ rows: [] as any[], calls: [] as any[], send: vi.fn() }));
vi.mock('@/lib/email-templates/send-email', () => ({ sendTemplateEmail: state.send }));
vi.mock('@/integrations/supabase/client.server', () => ({ supabaseAdmin: { from: () => new Query() } }));
class Query {
  filters: Array<[string, unknown]> = []; patch: any; one = false; columns = '';
  select(columns: string) { this.columns = columns; return this; }
  eq(key: string, value: unknown) { this.filters.push([key, value]); return this; }
  limit() { return this; } order() { return this; } maybeSingle() { this.one = true; return this; }
  update(patch: any) { this.patch = patch; return this; }
  then(resolve: (v: any) => unknown) {
    const rows = state.rows.filter(r => this.filters.every(([k,v]) => (k.startsWith('metadata->>') ? r.metadata?.[k.slice(11)] : r[k]) === v));
    if (this.patch) rows.forEach(r => Object.assign(r, this.patch));
    return Promise.resolve(resolve({ data: this.one ? rows[0] || null : rows, error: null }));
  }
}
import { actOnRecovery, requireEmailAdmin, messageEmailStatus, recordEmailDeliveryOutcome } from './email-recovery.server';
const failed = () => ({ id: 'one', template_name: 'new-message', recipient_email: 'a@example.com', status: 'failed', error_message: '403', created_at: '', metadata: { version: 1, key: 'original-event-key', templateData: { subject: 'hello' }, communicationId: 'message', retrySafe: true, attempts: 1, lastAttemptAt: '' } });
beforeEach(() => { state.rows = [failed()]; state.send.mockReset().mockResolvedValue({ sent: true }); });
describe('manual recovery actions', () => {
  it('resends once with the original template, recipient and key; subsequent clicks never send', async () => {
    await actOnRecovery(['one'], 'resend', 'admin');
    await actOnRecovery(['one'], 'resend', 'admin');
    expect(state.send).toHaveBeenCalledTimes(1);
    expect(state.send).toHaveBeenCalledWith('new-message','a@example.com', { templateData: { subject: 'hello' }, idempotencyKey: 'original-event-key' });
    expect(state.rows[0].status).toBe('sent');
  });
  it('claims a retry atomically across simultaneous actions', async () => {
    await Promise.all([actOnRecovery(['one'], 'resend', 'admin'), actOnRecovery(['one'], 'resend', 'admin')]);
    expect(state.send).toHaveBeenCalledTimes(1);
  });
  it('skips an existing accepted copy even when a failed row remains', async () => {
    state.rows.push({ ...failed(), id: 'two', status: 'sent' });
    await actOnRecovery(['one'], 'resend', 'admin');
    expect(state.send).not.toHaveBeenCalled();
  });
  it('dismisses without sending or deleting history', async () => {
    await actOnRecovery(['one'], 'dismiss', 'admin');
    expect(state.send).not.toHaveBeenCalled(); expect(state.rows).toHaveLength(1);
    expect(state.rows[0].metadata.recoveryState).toBe('dismissed'); expect(state.rows[0].metadata.dismissedBy).toBe('admin');
  });
  it('preserves uncertain failures as non-retryable', async () => {
    state.send.mockRejectedValue(new Error('network timeout'));
    await actOnRecovery(['one'], 'resend', 'admin'); await actOnRecovery(['one'], 'resend', 'admin');
    expect(state.send).toHaveBeenCalledTimes(1); expect(state.rows[0].metadata.retrySafe).toBe(false);
  });
  it('returns counts without recipient data for sender status', async () => {
    expect(await messageEmailStatus('message')).toEqual({ total: 1, accepted: 0, failed: 1, dismissed: 0, pending: 0 });
  });
  it('links a bounce to the exact accepted message and deduplicates webhook redelivery', async () => {
    state.rows[0].message_id = 'provider-id'; state.rows[0].status = 'sent';
    await recordEmailDeliveryOutcome('event-id', 'a@example.com', 'provider-id', 'bounced', 'Address rejected');
    await recordEmailDeliveryOutcome('event-id', 'a@example.com', 'provider-id', 'bounced', 'Address rejected');
    expect(state.rows).toHaveLength(1); expect(state.rows[0].status).toBe('bounced');
    expect((await messageEmailStatus('message')).failed).toBe(1);
  });
  it('refuses non-admins and failed role checks', async () => {
    const client = { from: () => ({ select: () => ({ eq: () => ({ eq: () => ({ limit: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) }) }) }) };
    await expect(requireEmailAdmin(client as never, 'user')).rejects.toThrow('Only administrators');
  });
});
