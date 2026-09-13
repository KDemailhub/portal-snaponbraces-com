import { describe, it, expect } from 'vitest';
import { normaliseAttachments, attachmentKind } from './message-attachment-view';

describe('message attachment normalisation', () => {
  it('accepts the direct-message shape that used to crash the thread', () => {
    const [a] = normaliseAttachments([
      { asset_id: 'a1', name: 'scan.pdf', mime: 'application/pdf', size: 10, storage_path: 'messages/global/x.pdf' },
    ]);
    expect(a!.type).toBe('application/pdf');
    expect(a!.path).toBe('messages/global/x.pdf');
    expect(a!.unavailable).toBe(false);
    expect(attachmentKind(a!.type)).toBe('pdf');
  });

  it('accepts the chat shape', () => {
    const [a] = normaliseAttachments([{ name: 'x.png', url: 'https://e/x.png', type: 'image/png', size: 2 }]);
    expect(attachmentKind(a!.type)).toBe('image');
    expect(a!.url).toBe('https://e/x.png');
  });

  it('marks a pointerless row unavailable instead of throwing', () => {
    const [a] = normaliseAttachments([{ name: 'gone.dat' }]);
    expect(a!.unavailable).toBe(true);
    expect(a!.type).toBe('');
    expect(attachmentKind(a!.type)).toBe('file');
  });

  it('never throws on junk', () => {
    expect(normaliseAttachments(null)).toEqual([]);
    expect(() => normaliseAttachments([null, 5, 'x'])).not.toThrow();
    expect(normaliseAttachments([null])[0]!.name).toBe('Attachment');
  });
});
