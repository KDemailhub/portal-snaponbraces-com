/**
 * useRouteAccess — the ONE answer to "can this person open this page?".
 *
 * Reads the saved permissions grid (`route.open.<page>` rows), so what an
 * administrator saves in Roles & Permissions is exactly what pages and menus
 * offer. While the grid is still loading we fall back to the mirrored role
 * table in `route-access.ts` (seeded from the same sets), so nothing flickers
 * and nobody is briefly refused a page they can open.
 */
import { useCallback } from 'react';
import { useRole } from './useRole';
import { usePermissions } from './usePermissions';
import { canOpenRoute, canOpenRouteWithGrants } from '@/lib/route-access';

export function useRouteAccess() {
  const { role } = useRole();
  const { can, loading } = usePermissions();

  const canOpen = useCallback(
    (path: string | null | undefined): boolean => {
      if (!path) return false;
      if (loading) return canOpenRoute(role, path);
      return canOpenRouteWithGrants(role, path, (key) => can('route', 'open', key));
    },
    [role, can, loading],
  );

  return { canOpen, loading };
}
