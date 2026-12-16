import { describe, expect, it } from 'vitest';
import { communicationActivityContent, communicationEmailKey, htmlToParagraphs } from './communication-activity';

describe('chat activity content', () => {
  it('turns rich text into readable email paragraphs', () => {
    expect(htmlToParagraphs('<p>First line<br>Second &amp; final</p>')).toEqual(['First line', 'Second & final']);
  });

  it('describes an attachment-only post instead of sending an empty alert', () => {
    const result = communicationActivityContent('', [
      { name: 'Upper scan.stl' },
      { name: 'Treatment notes.pdf' },
    ]);
    expect(result.paragraphs).toEqual(['2 files shared: Upper scan.stl, Treatment notes.pdf']);
    expect(result.attachmentCount).toBe(2);
  });

  it('keeps the written message and adds file names', () => {
    const result = communicationActivityContent('Please review these.', [{ name: 'Photo.jpg' }]);
    expect(result.paragraphs).toEqual(['Please review these.', '1 file shared: Photo.jpg']);
    expect(result.preview).toContain('Please review these.');
  });

  it('ignores malformed attachment entries', () => {
    expect(communicationActivityContent(null, [null, {}, 'not-an-attachment']).paragraphs).toEqual(['New chat activity']);
  });

  it('uses a stable recipient key without logging an email address', () => {
    const key = communicationEmailKey('message-123', 'user-456');
    expect(key).toBe('communication-message-message-123-user-456');
    expect(communicationEmailKey('message-123', 'user-456')).toBe(key);
    expect(key).not.toContain('@');
  });
});
