/**
 * <Can module="invoicing" action="approve">…</Can>
 *
 * Renders children only if the current user has the given permission.
 * Pass `fallback` to show an alternative when denied.
 */
import { ReactNode } from 'react';
import { usePermissions, PermModule, PermAction } from '@/hooks/usePermissions';

interface Props {
  module: PermModule;
  action: PermAction;
  children: ReactNode;
  fallback?: ReactNode;
}

export default function Can({ module, action, children, fallback = null }: Props) {
  const { can, loading } = usePermissions();
  if (loading) return null;
  return <>{can(module, action) ? children : fallback}</>;
}
