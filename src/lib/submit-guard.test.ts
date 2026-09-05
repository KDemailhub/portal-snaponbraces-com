/**
 * @vitest-environment jsdom
 *
 * Regression cover for the stuck "Create organisation" button.
 *
 * The guard's `mounted` flag was only ever set to false (effect teardown) and
 * never re-armed on setup, so after React's development remount the `finally`
 * block skipped `setBusy(false)` — the request succeeded and the button span
 * forever. These tests assert the button is released on all three outcomes:
 * success, a returned database error, and a thrown request failure.
 */
import { describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useSubmitGuard } from './submit-guard';

vi.mock('sonner', () => ({ toast: { error: vi.fn(), warning: vi.fn(), success: vi.fn() } }));
vi.mock('@/hooks/useConnectionStatus', () => ({ reportRequestOutcome: vi.fn() }));

describe('useSubmitGuard', () => {
  it('releases busy after a successful request', async () => {
    const { result } = renderHook(() => useSubmitGuard());
    await act(async () => { await result.current.run(async () => 'created'); });
    expect(result.current.busy).toBe(false);
  });

  it('releases busy when the database returns an error object', async () => {
    const { result } = renderHook(() => useSubmitGuard());
    let returned: unknown;
    await act(async () => {
      returned = await result.current.run(async () => ({ error: { message: 'permission denied' } }));
    });
    expect(returned).toEqual({ error: { message: 'permission denied' } });
    expect(result.current.busy).toBe(false);
  });

  it('releases busy when the request throws', async () => {
    const { result } = renderHook(() => useSubmitGuard());
    await act(async () => {
      await expect(result.current.run(async () => { throw new Error('network down'); })).rejects.toThrow('network down');
    });
    expect(result.current.busy).toBe(false);
  });

  it('still drops a second click while one request is in flight', async () => {
    const { result } = renderHook(() => useSubmitGuard());
    const calls: number[] = [];
    let release: (() => void) | undefined;
    const slow = new Promise<void>((r) => { release = r; });
    await act(async () => {
      const first = result.current.run(async () => { calls.push(1); await slow; return 'ok'; });
      const second = result.current.run(async () => { calls.push(2); return 'ok'; });
      expect(await second).toBeUndefined();
      release?.();
      await first;
    });
    expect(calls).toEqual([1]);
    expect(result.current.busy).toBe(false);
  });
});
