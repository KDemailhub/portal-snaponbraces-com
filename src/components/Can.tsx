/**
 * <Can module="invoicing" action="approve" resource="credit_note">…</Can>
 *
 * Renders children only if the current user has the given permission.
 * Pass `resource` to check a sub-module (resource-level) grant; resource deny
 * wins over module-wide grants. Pass `fallback` to show an alternative when denied.
 */
import { ReactNode } from 'react';
import { usePermissions, PermModule, PermAction } from '@/hooks/usePermissions';

interface Props {
  module: PermModule;
  action: PermAction;
  resource?: string;
  children: ReactNode;
  fallback?: ReactNode;
}

export default function Can({ module, action, resource, children, fallback = null }: Props) {
  const { can, loading } = usePermissions();
  if (loading) return null;
  return <>{can(module, action, resource) ? children : fallback}</>;
}
