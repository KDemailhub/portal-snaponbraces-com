// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';

// A clinic (like Bekals) that has Inventory switched off.
const state = vi.hoisted(() => ({
  uid: null as string | null,
  authCallback: null as null | ((event: string, session: { user: { id: string } } | null) => void),
}));

vi.mock('@/integrations/supabase/client', () => {
  const rows = (table: string) => {
    if (table === 'entity_users') return state.uid ? [{ entity_id: null, org_id: 'org-clinic' }] : [];
    if (table === 'org_modules') return [{ module: 'inventory', enabled: false, org_id: 'org-clinic' }];
    return [];
  };
  const chain = (table: string) => {
    const result = { data: rows(table), error: null };
    const q: any = {
      select: () => q, eq: () => q, is: () => q, in: () => q,
      then: (resolve: (v: typeof result) => unknown) => Promise.resolve(result).then(resolve),
    };
    return q;
  };
  return {
    supabase: {
      auth: {
        getUser: async () => ({ data: { user: state.uid ? { id: state.uid } : null } }),
        onAuthStateChange: (cb: typeof state.authCallback) => {
          state.authCallback = cb;
          return { data: { subscription: { unsubscribe: () => {} } } };
        },
      },
      from: (table: string) => chain(table),
      channel: () => {
        const ch: any = { on: () => ch, subscribe: () => ch };
        return ch;
      },
      removeChannel: () => {},
    },
  };
});

import { OrgModulesProvider, useOrgModules } from './useOrgModules';

const wrapper = ({ children }: { children: ReactNode }) => <OrgModulesProvider>{children}</OrgModulesProvider>;

describe('organisation switches after sign-in', () => {
  it('hides a switched-off area as soon as the person signs in, without a page refresh', async () => {
    const { result } = renderHook(() => useOrgModules(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    // Signed out on the sign-in page: nothing is switched off yet.
    expect(result.current.isModuleEnabled('inventory')).toBe(true);

    act(() => { state.authCallback?.('INITIAL_SESSION', null); });
    state.uid = 'kavita';
    act(() => { state.authCallback?.('SIGNED_IN', { user: { id: 'kavita' } }); });

    await waitFor(() => expect(result.current.isModuleEnabled('inventory')).toBe(false));
    expect(result.current.isModuleEnabled('storefront')).toBe(true);
  });
});
