// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAssetUrl } from '@/hooks/useAssetUrl';
import { getAssetUrl } from '@/lib/asset-url';

vi.mock('@/lib/asset-url', () => ({ getAssetUrl: vi.fn() }));

describe('useAssetUrl', () => {
  beforeEach(() => vi.mocked(getAssetUrl).mockReset());
  afterEach(() => cleanup());

  it('clears the previous file while a new reference resolves', async () => {
    vi.mocked(getAssetUrl).mockResolvedValueOnce('https://signed.test/one').mockResolvedValueOnce('https://signed.test/two');
    const { result, rerender } = renderHook(({ src }) => useAssetUrl(src), { initialProps: { src: 'one.jpg' } });
    await waitFor(() => expect(result.current).toBe('https://signed.test/one'));
    rerender({ src: 'two.jpg' });
    expect(result.current).toBeNull();
    await waitFor(() => expect(result.current).toBe('https://signed.test/two'));
  });

  it('resolves again on window focus so an old page does not keep an expired link', async () => {
    vi.mocked(getAssetUrl).mockResolvedValueOnce('https://signed.test/old').mockResolvedValueOnce('https://signed.test/new');
    const { result } = renderHook(() => useAssetUrl('photo.jpg'));
    await waitFor(() => expect(result.current).toBe('https://signed.test/old'));
    await act(async () => { window.dispatchEvent(new Event('focus')); await Promise.resolve(); });
    await waitFor(() => expect(result.current).toBe('https://signed.test/new'));
    expect(getAssetUrl).toHaveBeenCalledTimes(2);
  });
});
