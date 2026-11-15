import { describe, expect, it, vi } from 'vitest';

vi.mock('@/integrations/supabase/client.server', () => ({ supabaseAdmin: {} }));

import { isInReplyThread } from '@/lib/message-reply.server';

describe('direct reply thread isolation', () => {
  const root = '00000000-0000-4000-8000-000000000001';
  const other = '00000000-0000-4000-8000-000000000002';
  const third = '00000000-0000-4000-8000-000000000003';

  it('includes the root message', () => {
    expect(isInReplyThread({ id: root, related_id: null }, root)).toBe(true);
  });

  it('includes replies explicitly linked to the root', () => {
    expect(isInReplyThread({ id: other, related_id: root }, root)).toBe(true);
  });

  it('excludes a different conversation even when the subject is identical', () => {
    expect(isInReplyThread({ id: other, related_id: null }, root)).toBe(false);
    expect(isInReplyThread({ id: third, related_id: other }, root)).toBe(false);
  });
});
