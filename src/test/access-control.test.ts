import { describe, it, expect } from 'vitest';
import { checkAccess, type UserAssignment } from '@/lib/access-control';

const basePatient = {
  id: 'p1',
  clinic_name: 'Clinic A',
  doctor_name: 'Dr. House',
  lab_name: 'Lab X',
  company_name: 'Co Y',
  primary_user_id: null,
  secondary_user_id: null,
  user_id: 'owner-1',
};

describe('checkAccess', () => {
  it('grants access to the owner via user_id', () => {
    expect(checkAccess(basePatient, [], 'owner-1')).toBe(true);
  });

  it('grants access to primary_user_id', () => {
    expect(checkAccess({ ...basePatient, primary_user_id: 'u2' }, [], 'u2')).toBe(true);
  });

  it('grants access to secondary_user_id', () => {
    expect(checkAccess({ ...basePatient, secondary_user_id: 'u3' }, [], 'u3')).toBe(true);
  });

  it('denies when there are no assignments and no ownership match', () => {
    expect(checkAccess(basePatient, [], 'someone-else')).toBe(false);
  });

  it('grants via clinic assignment', () => {
    const a: UserAssignment[] = [{ id: 'a1', user_id: 'u', assignment_type: 'clinic', assignment_value: 'Clinic A' }];
    expect(checkAccess(basePatient, a, 'u')).toBe(true);
  });

  it('grants via doctor assignment', () => {
    const a: UserAssignment[] = [{ id: 'a1', user_id: 'u', assignment_type: 'doctor', assignment_value: 'Dr. House' }];
    expect(checkAccess(basePatient, a, 'u')).toBe(true);
  });

  it('grants via lab assignment', () => {
    const a: UserAssignment[] = [{ id: 'a1', user_id: 'u', assignment_type: 'lab', assignment_value: 'Lab X' }];
    expect(checkAccess(basePatient, a, 'u')).toBe(true);
  });

  it('grants via patient assignment', () => {
    const a: UserAssignment[] = [{ id: 'a1', user_id: 'u', assignment_type: 'patient', assignment_value: 'p1' }];
    expect(checkAccess(basePatient, a, 'u')).toBe(true);
  });

  it('ignores expired assignments', () => {
    const a: UserAssignment[] = [{
      id: 'a1', user_id: 'u', assignment_type: 'clinic', assignment_value: 'Clinic A',
      expires_at: new Date(Date.now() - 1000).toISOString(),
    }];
    expect(checkAccess(basePatient, a, 'u')).toBe(false);
  });

  it('rejects a non-matching assignment value', () => {
    const a: UserAssignment[] = [{ id: 'a1', user_id: 'u', assignment_type: 'clinic', assignment_value: 'Other Clinic' }];
    expect(checkAccess(basePatient, a, 'u')).toBe(false);
  });

  it('returns false for unknown assignment type', () => {
    const a: UserAssignment[] = [{ id: 'a1', user_id: 'u', assignment_type: 'mystery', assignment_value: 'anything' }];
    expect(checkAccess(basePatient, a, 'u')).toBe(false);
  });
});