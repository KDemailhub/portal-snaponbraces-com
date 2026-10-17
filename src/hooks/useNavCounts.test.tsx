// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';

const state = vi.hoisted(() => ({
  admin: true,
  options: [] as Array<{ queryKey: unknown[]; enabled?: boolean; queryFn: () => Promise<number> }>,
  select: vi.fn(),
  eq: vi.fn(),
}));
vi.mock('@tanstack/react-query', () => ({
  useQuery: (options: typeof state.options[number]) => {
    state.options.push(options);
    return { data: options.queryKey[1] === 'identity-reviews' ? 7 : 0 };
  },
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
}));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'caller' } }) }));
vi.mock('@/hooks/useRole', () => ({ useRole: () => ({ isAdmin: state.admin }) }));
vi.mock('@/hooks/useNotifications', () => ({ useNotifications: () => ({ unreadCount: 0 }) }));
vi.mock('@/hooks/useQuickCaptures', () => ({ usePendingCaptureCount: () => ({ data: 0 }) }));
vi.mock('@/lib/comm-read-state', () => ({
  commKey: vi.fn(), getAllReadMap: vi.fn(), subscribeReadChanges: () => () => {},
}));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from: vi.fn(() => ({ select: state.select })),
    channel: () => {
      const channel = { on: () => channel, subscribe: () => channel };
      return channel;
    },
    removeChannel: vi.fn(),
  },
}));
import { useNavCounts } from './useNavCounts';

describe('identity review count contract', () => {
  beforeEach(() => {
    state.admin = true;
    state.options = [];
    state.select.mockReturnValue({ eq: state.eq });
    state.eq.mockResolvedValue({ count: 7, error: null });
  });

  it('counts only open rows using an exact RLS read', async () => {
    const { result } = renderHook(() => useNavCounts());
    const query = state.options.find(x => x.queryKey[1] === 'identity-reviews');
    expect(query).toBeDefined();
    if (!query) throw new Error('Missing identity query');
    expect(await query.queryFn()).toBe(7);
    expect(state.select).toHaveBeenCalledWith('id', { count: 'exact', head: true });
    expect(state.eq).toHaveBeenCalledWith('status', 'open');
    expect(result.current.identityReviewsOpen).toBe(7);
  });

  it('does not query or expose cached counts to a non-admin', () => {
    state.admin = false;
    const { result } = renderHook(() => useNavCounts());
    expect(state.options.find(x => x.queryKey[1] === 'identity-reviews')?.enabled).toBe(false);
    expect(result.current.identityReviewsOpen).toBe(0);
  });

  it('does not report a failed count request as an empty queue', async () => {
    state.eq.mockResolvedValue({ count: null, error: new Error('permission denied') });
    renderHook(() => useNavCounts());
    const query = state.options.find(x => x.queryKey[1] === 'identity-reviews');
    if (!query) throw new Error('Missing identity query');
    await expect(query.queryFn()).rejects.toThrow('permission denied');
  });
});