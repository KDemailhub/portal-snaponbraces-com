import { useAuth } from './useAuth';
import { useImpersonation } from './useImpersonation';

/**
 * Returns the effective user ID for queries — respects impersonation.
 * Use this instead of `user.id` in any component that filters data by user.
 */
export function useEffectiveUser() {
  const { user } = useAuth();
  const { impersonatedUserId, impersonatedRole, isImpersonating } = useImpersonation();

  return {
    /** The user ID to use for data queries (impersonated or real) */
    effectiveUserId: isImpersonating ? impersonatedUserId : user?.id ?? null,
    /** The role string of the effective user */
    effectiveRole: impersonatedRole,
    /** Whether we are currently impersonating */
    isImpersonating,
    /** The real authenticated user ID (always the admin) */
    realUserId: user?.id ?? null,
    /** The real auth user object */
    user,
  };
}
