import { describe, expect, it, vi } from 'vitest';

vi.mock('@/integrations/supabase/client.server', () => ({ supabaseAdmin: {} }));
vi.mock('@/lib/send-transactional-email.server', () => ({ handleSendTransactionalEmail: vi.fn() }));
vi.mock('@/lib/recipient-resolution', () => ({ preferredEntityEmailRoute: vi.fn() }));
vi.mock('@/lib/message-reply.server', () => ({ mintReplyToken: vi.fn(), replyLinkFor: vi.fn() }));

import { buildReplyAttachmentLinks } from '@/lib/direct-message-email.server';

describe('direct-message email attachment links', () => {
  it('uses a fresh token-checked download route instead of a stored signed URL', () => {
    const messageId = '00000000-0000-4000-8000-000000000001';
    const [link] = buildReplyAttachmentLinks([
      { name: 'photo.jpg', url: 'https://expired.example/photo.jpg?token=old', size: 1024 * 1024 },
    ], 'new raw token', messageId, 'https://portal.example');
    expect(link.url).toBe(`https://portal.example/api/public/message-reply-attachment?token=new%20raw%20token&messageId=${messageId}&index=0`);
    expect(link.url).not.toContain('expired.example');
    expect(link.size_label).toBe('1.0 MB');
  });

  it('omits attachment links when no reply token could be issued', () => {
    expect(buildReplyAttachmentLinks([{ name: 'private.pdf' }], '', '00000000-0000-4000-8000-000000000001')).toEqual([]);
  });
});
