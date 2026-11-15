// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import MessageAttachmentItem from './MessageAttachmentItem';
import { normaliseAttachment } from '@/lib/message-attachment-view';

const resolve = vi.hoisted(() => vi.fn((input: string | null | undefined) => input ? 'https://files.example/signed-image' : null));

vi.mock('@/hooks/useAssetUrl', () => ({
  useResolvedAssetUrl: (input: string | null | undefined) => ({ url: resolve(input), loading: false, error: false }),
}));

vi.mock('@/integrations/supabase/client', () => ({
  supabase: { from: vi.fn() },
}));

describe('message attachment resolution', () => {
  it('resolves a stored URL/path instead of rendering it as an unsigned image', () => {
    const attachment = normaliseAttachment({
      name: 'photo.png',
      url: 'user/project/photo.png',
      type: 'image/png',
      size: 10,
    }, 0);

    const { container } = render(<MessageAttachmentItem attachment={attachment} onPreview={vi.fn()} />);

    expect(resolve).toHaveBeenCalledWith('user/project/photo.png');
    expect(container.querySelector('img')?.getAttribute('src')).toBe('https://files.example/signed-image');
  });
});
