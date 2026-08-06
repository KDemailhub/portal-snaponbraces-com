import { useCallback, useMemo } from 'react';
import { useEffectiveUser } from './useEffectiveUser';
import { useAuthBootstrap } from './useAuthBootstrap';
import { checkAccess, UserAssignment } from '@/lib/access-control';

/**
 * Reads scope from the central AuthBootstrap snapshot.
 * Zero network requests — derived purely from the cached assignments list.
 */
export function useUserScope() {
  const { effectiveUserId } = useEffectiveUser();
  const { role, assignments, loading } = useAuthBootstrap();
  const isAdmin = role === 'admin';

  const now = Date.now();
  const activeAssignments = useMemo<UserAssignment[]>(
    () =>
      assignments.filter(
        (a) => !a.expires_at || new Date(a.expires_at).getTime() >= now
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [assignments]
  );

  const allowedClinics = isAdmin
    ? null
    : activeAssignments.filter((a) => a.assignment_type === 'clinic').map((a) => a.assignment_value);
  const allowedDoctors = isAdmin
    ? null
    : activeAssignments.filter((a) => a.assignment_type === 'doctor').map((a) => a.assignment_value);
  const allowedLabs = isAdmin
    ? null
    : activeAssignments.filter((a) => a.assignment_type === 'lab').map((a) => a.assignment_value);
  const allowedCompanies = isAdmin
    ? null
    : activeAssignments.filter((a) => a.assignment_type === 'company').map((a) => a.assignment_value);
  const allowedPatientIds = isAdmin
    ? null
    : activeAssignments.filter((a) => a.assignment_type === 'patient').map((a) => a.assignment_value);

  const filterEntities = useCallback(
    (
      entities: { entity_name: string; entity_type: string }[],
      type: string
    ): { entity_name: string; entity_type: string }[] => {
      if (isAdmin) return entities.filter((e) => e.entity_type === type);
      let allowed: string[] | null = null;
      switch (type) {
        case 'clinic':
          allowed = allowedClinics;
          break;
        case 'doctor':
          allowed = allowedDoctors;
          break;
        case 'lab':
          allowed = allowedLabs;
          break;
        case 'company':
          allowed = allowedCompanies;
          break;
      }
      if (!allowed || allowed.length === 0) return [];
      const existingNames = new Set(
        entities.filter((e) => e.entity_type === type).map((e) => e.entity_name)
      );
      const result: { entity_name: string; entity_type: string }[] = [];
      for (const name of allowed) {
        if (existingNames.has(name)) {
          result.push(entities.find((e) => e.entity_type === type && e.entity_name === name)!);
        } else {
          result.push({ entity_name: name, entity_type: type });
        }
      }
      return result;
    },
    [isAdmin, allowedClinics, allowedDoctors, allowedLabs, allowedCompanies]
  );

  const canAccessPatient = useCallback(
    (patient: {
      id: string;
      clinic_name?: string | null;
      doctor_name?: string | null;
      lab_name?: string | null;
      company_name?: string | null;
      primary_user_id?: string | null;
      secondary_user_id?: string | null;
      user_id?: string | null;
    }): boolean => {
      if (isAdmin) return true;
      return checkAccess(patient, activeAssignments, effectiveUserId ?? undefined);
    },
    [isAdmin, activeAssignments, effectiveUserId]
  );

  return {
    allowedClinics,
    allowedDoctors,
    allowedLabs,
    allowedCompanies,
    allowedPatientIds,
    assignments: activeAssignments,
    filterEntities,
    canAccessPatient,
    loading,
    isAdmin,
  };
}
