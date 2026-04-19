import { useAuth } from './useAuth';
import { useAuthBootstrap } from './useAuthBootstrap';

export type AppRole = 'admin' | 'user' | 'lab' | 'clinic' | 'doctor' | 'customer_agent' | 'coordinator' | 'accounts' | 'sales' | 'production' | 'dispatch' | 'designer' | 'receptionist' | 'patient';

/**
 * Reads role from the central AuthBootstrap snapshot.
 * No network calls happen here — every consumer shares one resolved value.
 */
export function useRole() {
  const { user } = useAuth();
  const { role, loading, expired, expiresAt } = useAuthBootstrap();

  // Maintain previous semantics: no user → role null.
  const effectiveRole = user ? role : null;

  const isStaff =
    effectiveRole === 'customer_agent' ||
    effectiveRole === 'coordinator' ||
    effectiveRole === 'accounts' ||
    effectiveRole === 'sales' ||
    effectiveRole === 'production' ||
    effectiveRole === 'dispatch' ||
    effectiveRole === 'designer' ||
    effectiveRole === 'receptionist';

  return {
    role: effectiveRole,
    loading,
    isAdmin: effectiveRole === 'admin',
    isUser: effectiveRole === 'user',
    isPatient: effectiveRole === 'patient',
    isLab: effectiveRole === 'lab',
    isClinic: effectiveRole === 'clinic',
    isDoctor: effectiveRole === 'doctor',
    isDentist: effectiveRole === 'doctor',
    isClient:
      effectiveRole === 'lab' ||
      effectiveRole === 'clinic' ||
      effectiveRole === 'doctor' ||
      effectiveRole === 'user',
    isCustomerAgent: effectiveRole === 'customer_agent',
    isCoordinator: effectiveRole === 'coordinator',
    isAccounts: effectiveRole === 'accounts',
    isSales: effectiveRole === 'sales',
    isProduction: effectiveRole === 'production',
    isDispatch: effectiveRole === 'dispatch',
    isDesigner: effectiveRole === 'designer',
    isReceptionist: effectiveRole === 'receptionist',
    isStaff,
    expired,
    expiresAt,
  };
}
