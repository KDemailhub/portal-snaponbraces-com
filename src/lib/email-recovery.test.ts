import { describe, it, expect } from 'vitest';
import { canDismissEmail, canRetryEmail, emailFailureReason, isSafeEmailRejection, updateEmailSelection, type EmailRecoveryRow } from './email-recovery';
const row: EmailRecoveryRow = { id: 'x', template_name: 'new-message', recipient_email: 'a@example.com', status: 'failed', error_message: '403', created_at: '2026-12-15T00:00:00Z', metadata: { version: 1, key: 'event-123', templateData: { subject: 'Hello' }, attempts: 1, lastAttemptAt: '2026-12-15T00:00:00Z', retrySafe: true } };
describe('notification recovery safety', () => {
  it('allows a tracked, definitively rejected recipient', () => expect(canRetryEmail(row)).toBe(true));
  it.each(['sent','suppressed','bounced','complained','dismissed','sending','retrying'])('never retries %s', status => expect(canRetryEmail({ ...row, status })).toBe(false));
  it('does not guess replay data for historical failures', () => expect(canRetryEmail({ ...row, metadata: null })).toBe(false));
  it('refuses uncertain sending outcomes', () => expect(canRetryEmail({ ...row, metadata: { ...(row.metadata as object), retrySafe: false } })).toBe(false));
  it('waits for the rate limit before retrying', () => {
    const delayed = { ...row, metadata: { ...(row.metadata as object), retryAfter: '2026-12-15T01:00:00Z' } };
    expect(canRetryEmail(delayed, Date.parse('2026-12-15T00:59:59Z'))).toBe(false);
    expect(canRetryEmail(delayed, Date.parse('2026-12-15T01:00:00Z'))).toBe(true);
  });
  it('treats a network timeout or server failure as unknown, not rejected', () => {
    expect(isSafeEmailRejection(new Error('network timeout'))).toBe(false);
    expect(isSafeEmailRejection({ status: 500 })).toBe(false);
    expect(isSafeEmailRejection({ status: 403 })).toBe(true);
  });
  it('allows dismissing an abandoned unknown send but never retrying it', () => {
    const stale = { ...row, status: 'sending' };
    expect(canDismissEmail(stale, Date.parse('2026-12-15T00:01:00Z'))).toBe(false);
    expect(canDismissEmail(stale, Date.parse('2026-12-15T00:10:00Z'))).toBe(true);
    expect(canRetryEmail(stale)).toBe(false);
  });
  it('gives admins a useful explanation for the reported key issue', () => expect(emailFailureReason('LOVABLE_API_KEY is not registered')).toContain('sending access'));
});

describe('email recovery selection', () => {
  const ids = ['one', 'two', 'three', 'four'];

  it('selects every row on the current page', () => {
    expect(updateEmailSelection([], ids, null, null, true)).toEqual(ids);
    expect(updateEmailSelection(ids, ids, null, null, false)).toEqual([]);
  });

  it('selects a forward Shift-click range', () => {
    expect(updateEmailSelection(['one'], ids, 'one', 'three', true)).toEqual(['one', 'two', 'three']);
  });

  it('selects a backward Shift-click range', () => {
    expect(updateEmailSelection([], ids, 'four', 'two', true)).toEqual(['two', 'three', 'four']);
  });

  it('clears only the chosen range', () => {
    expect(updateEmailSelection(ids, ids, 'two', 'three', false)).toEqual(['one', 'four']);
  });
});
